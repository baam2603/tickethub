import {
  RefundPolicyType,
  type RefundExecuteRequest,
  type RefundExecuteResponse,
} from "@tickethub/shared";
import { computeRefundPercentage } from "../domain/refund-policy";
import {
  calculateTicketRefundBreakdown,
  type TicketToRefund,
} from "../domain/refund-calculator";
import {
  assertCanAccessOrder,
  assertOrderPaid,
  assertPercentageEligible,
  assertTicketsRefundable,
  isPartialRefund,
  resolveOrderStatusAfterRefund,
  type RefundActor,
} from "../domain/refund-rules";
import { RefundDomainError, refundErrors } from "../domain/refund.errors";
import type {
  RefundNotifier,
  RefundQueryPort,
  RefundUnitOfWork,
  StoredIdempotentRefund,
} from "../domain/refund.ports";

/**
 * Thu hoi ve nguyen tu trong mot Database Transaction, ghi outbox
 * REFUND_REQUESTED va audit log. Khong goi HTTP ben thu ba trong transaction.
 */
function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "23505" || e?.cause?.code === "23505";
}

function normalizeTicketIds(ids: readonly string[]): string[] {
  return [...new Set(ids)].sort();
}

function sameTicketSet(a: readonly string[], b: readonly string[]): boolean {
  const left = normalizeTicketIds(a);
  const right = normalizeTicketIds(b);
  return (
    left.length === right.length && left.every((id, idx) => id === right[idx])
  );
}

function resolveIdempotentReplay(
  stored: StoredIdempotentRefund,
  dto: RefundExecuteRequest,
): RefundExecuteResponse {
  if (
    stored.response.orderId !== dto.orderId ||
    (stored.ticketIds && !sameTicketSet(stored.ticketIds, dto.ticketIds))
  ) {
    throw refundErrors.idempotencyConflict();
  }
  return stored.response;
}

export class RequestRefundUseCase {
  constructor(
    private readonly query: RefundQueryPort,
    private readonly unitOfWork: RefundUnitOfWork,
    private readonly notifier?: RefundNotifier,
  ) {}

  async execute(
    actor: RefundActor,
    dto: RefundExecuteRequest,
    idempotencyKey: string,
  ): Promise<RefundExecuteResponse> {
    const scopedKey = `${actor.userId}:${idempotencyKey}`;
    const replay = await this.query.findIdempotentResponse(
      scopedKey,
      actor.userId,
    );
    if (replay) return resolveIdempotentReplay(replay, dto);

    let outcome: {
      response: RefundExecuteResponse;
      eventId: string;
      seatIdsByEvent: Map<string, string[]>;
    };
    try {
      outcome = await this.unitOfWork.run(async (tx) => {
        const order = await tx.lockOrder(dto.orderId);
        if (!order) throw refundErrors.orderNotFound();
        assertCanAccessOrder(order, actor);
        assertOrderPaid(order);

        const requestedTickets = await tx.lockTickets(order.id, dto.ticketIds);
        assertTicketsRefundable(requestedTickets, dto.ticketIds);

        const event = await tx.findEvent(order.eventId);
        if (!event) throw refundErrors.eventNotFound();

        const policyType =
          (event.refundPolicyType as RefundPolicyType) ||
          RefundPolicyType.FLEXIBLE;
        const now = new Date();
        const refundPercentage = computeRefundPercentage(
          policyType,
          event.startTime,
          now,
        );
        assertPercentageEligible(refundPercentage);

        const totalPreviouslyRefunded = await tx.sumRefundedAmount(order.id);

        const ticketsToRefund: TicketToRefund[] = requestedTickets.map((t) => ({
          ticketId: t.id,
          ticketCode: t.ticketCode,
          unitPrice: t.unitPrice,
        }));
        const breakdown = calculateTicketRefundBreakdown({
          tickets: ticketsToRefund,
          totalAmount: order.totalAmount,
          finalAmount: order.finalAmount,
          refundPercentage,
          totalPreviouslyRefunded,
        });

        if (breakdown.totalRefundAmount <= 0)
          throw refundErrors.noRefundAmount();

        await tx.cancelTickets(dto.ticketIds, now);

        const seatIds = requestedTickets
          .map((t) => t.seatId)
          .filter((id): id is string => id !== null);
        if (seatIds.length > 0) await tx.releaseSeats(seatIds, now);

        const gaCounts = new Map<string, number>();
        for (const t of requestedTickets) {
          if (t.seatId === null) {
            gaCounts.set(
              t.ticketTypeId,
              (gaCounts.get(t.ticketTypeId) || 0) + 1,
            );
          }
        }
        if (gaCounts.size > 0) await tx.decrementSoldCount(gaCounts, now);

        const refundIds = await tx.insertRefunds(
          order.id,
          dto.reason,
          breakdown.items.map((item) => ({
            ticketId: item.ticketId,
            amount: item.refundAmount,
            idempotencyKey: `${idempotencyKey}:${item.ticketId}`,
          })),
        );

        const uncancelled = await tx.countUncancelledTickets(order.id);
        const orderStatus = resolveOrderStatusAfterRefund(uncancelled);
        if (uncancelled === 0) await tx.markOrderRefunded(order.id, now);

        const isPartial = isPartialRefund(
          totalPreviouslyRefunded,
          breakdown.totalRefundAmount,
          order.finalAmount,
        );

        await tx.enqueueRefundRequested({
          orderId: order.id,
          orderCode: order.orderCode,
          refundIds,
          ticketIds: dto.ticketIds,
          userId: order.userId,
          eventId: order.eventId,
          amount: breakdown.totalRefundAmount,
          reason: dto.reason,
          isPartial,
          requestedAt: now.toISOString(),
        });

        await tx.writeAuditLog({
          actorId: actor.userId,
          actorRole: actor.role,
          orderId: order.id,
          changes: {
            orderId: order.id,
            ticketIds: dto.ticketIds,
            refundAmount: breakdown.totalRefundAmount,
            reason: dto.reason,
            isPartial,
            newOrderStatus: orderStatus,
            timestamp: now.toISOString(),
          },
        });

        const response: RefundExecuteResponse = {
          refundId: refundIds[0] || "",
          refundIds,
          orderId: order.id,
          status: "PROCESSING",
          refundAmount: breakdown.totalRefundAmount,
          cancelledTicketCount: dto.ticketIds.length,
          orderStatus,
        };
        await tx.saveIdempotentResponse(
          scopedKey,
          actor.userId,
          response,
          normalizeTicketIds(dto.ticketIds),
        );

        const seatIdsByEvent = new Map<string, string[]>();
        for (const t of requestedTickets) {
          if (t.seatId && t.eventId) {
            const list = seatIdsByEvent.get(t.eventId) || [];
            list.push(t.seatId);
            seatIdsByEvent.set(t.eventId, list);
          }
        }
        return { response, eventId: order.eventId, seatIdsByEvent };
      });
    } catch (error) {
      if (isUniqueViolation(error) || error instanceof RefundDomainError) {
        const concurrentReplay = await this.query.findIdempotentResponse(
          scopedKey,
          actor.userId,
        );
        if (concurrentReplay)
          return resolveIdempotentReplay(concurrentReplay, dto);
      }
      throw error;
    }

    await this.notifier?.ticketsReleased({
      eventId: outcome.eventId,
      seatIdsByEvent: outcome.seatIdsByEvent,
    });
    return outcome.response;
  }
}
