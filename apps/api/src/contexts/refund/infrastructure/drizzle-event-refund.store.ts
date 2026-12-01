import { and, asc, eq, gt, inArray, lte, ne, sql } from "drizzle-orm";
import {
  EventStatus,
  OrderStatus,
  OutboxStatus,
  PaymentProvider,
  RefundStatus,
  SeatStatus,
  TicketStatus,
  TransactionStatus,
  UserRole,
} from "@tickethub/shared";
import { db } from "../../../database/db";
import {
  auditLog,
  events,
  orders,
  organizerProfiles,
  outbox,
  refunds,
  seats,
  tickets,
  ticketTypes,
  transactions,
} from "../../../database/schema";
import {
  EVENT_REFUND_BATCH,
  EVENT_REFUND_ORDER,
} from "../../../shared-kernel/event-refund-events";
import {
  assertCanManageEvent,
  matchesEventRefundChange,
  validateEventRefundChange,
  type EventRefundBatch,
  type EventRefundChange,
  type EventRefundOrderJob,
  type EventRefundResult,
  type EventRefundStore,
} from "../domain/event-refund";
import { RefundDomainError, refundErrors } from "../domain/refund.errors";
import type { RefundActor, RefundableOrder } from "../domain/refund-rules";
import { DrizzleRefundTransaction } from "./drizzle-refund.repository";

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const STAGE_SIZE = 100;
const WAIT_FOR_PRIOR_REFUND_MS = 60_000;
// Sau khi nhận việc, worker gọi tối đa một HTTP request có timeout.
const STALE_PROCESSING_MS = 5 * 60_000;

const isEvent = (eventId: string) =>
  sql`${outbox.payload}->>'eventId' = ${eventId}`;

async function nextJob(tx: DbTx, kind: string, now: Date) {
  const [job] = await tx
    .select()
    .from(outbox)
    .where(
      and(
        eq(outbox.eventType, kind),
        eq(outbox.status, OutboxStatus.PENDING),
        lte(outbox.nextRetryAt, now),
      ),
    )
    .orderBy(asc(outbox.nextRetryAt), asc(outbox.id))
    .limit(1)
    .for("update", { skipLocked: true });
  return job;
}

export class DrizzleEventRefundStore implements EventRefundStore {
  request(
    eventId: string,
    actor: RefundActor,
    change: EventRefundChange,
    now: Date,
  ) {
    return db.transaction(async (tx) => {
      const [row] = await tx
        .select({ event: events, owner: organizerProfiles })
        .from(events)
        .innerJoin(
          organizerProfiles,
          eq(organizerProfiles.id, events.organizerId),
        )
        .where(eq(events.id, eventId))
        .for("no key update", { of: events });
      if (!row) throw refundErrors.eventNotFound();
      assertCanManageEvent(actor, row.owner);

      // Version nhận diện thao tác gốc, kể cả khi client mất phản hồi HTTP.
      const [replay] = await tx
        .select({ id: outbox.id, payload: outbox.payload })
        .from(outbox)
        .where(
          and(
            eq(outbox.eventType, EVENT_REFUND_BATCH),
            isEvent(eventId),
            sql`${outbox.payload}->>'version' = ${String(change.version + 1)}`,
          ),
        );
      const eventStatus =
        change.action === "CANCEL"
          ? EventStatus.CANCELLED
          : EventStatus.SUSPENDED;
      if (replay) {
        const previous = (replay.payload as EventRefundBatch).change;
        if (!matchesEventRefundChange(previous, change))
          throw new RefundDomainError("CONFLICT", "EVENT_VERSION_CONFLICT");
        return {
          eventId,
          eventStatus,
          version: change.version + 1,
          batchId: replay.id,
        };
      }

      const schedule = validateEventRefundChange(row.event, change, now);
      const [active] = await tx
        .select({ id: outbox.id })
        .from(outbox)
        .where(
          and(
            inArray(outbox.eventType, [EVENT_REFUND_BATCH, EVENT_REFUND_ORDER]),
            isEvent(eventId),
            ne(outbox.status, OutboxStatus.COMPLETED),
          ),
        )
        .limit(1);
      if (active)
        throw new RefundDomainError("CONFLICT", "EVENT_REFUND_BATCH_OPEN");

      const version = change.version + 1;
      await tx
        .update(events)
        .set({
          ...schedule,
          status: eventStatus,
          version,
          updatedAt: now,
          rejectionReason: change.reason,
        })
        .where(eq(events.id, eventId));

      // Hủy cả đơn hết hạn để IPN cũ không cấp vé sau khi mở bán lịch mới.
      await tx
        .update(orders)
        .set({ status: OrderStatus.CANCELLED, updatedAt: now })
        .where(
          and(
            eq(orders.eventId, eventId),
            inArray(orders.status, [OrderStatus.PENDING, OrderStatus.EXPIRED]),
          ),
        );
      await tx
        .update(seats)
        .set({
          status: SeatStatus.AVAILABLE,
          holdOrderId: null,
          holdExpiresAt: null,
          version: sql`${seats.version} + 1`,
          updatedAt: now,
        })
        .where(
          and(eq(seats.eventId, eventId), eq(seats.status, SeatStatus.HELD)),
        );
      await tx
        .update(ticketTypes)
        .set({ heldCount: 0, updatedAt: now })
        .where(
          and(eq(ticketTypes.eventId, eventId), gt(ticketTypes.heldCount, 0)),
        );
      if (schedule.startTime) {
        const offsetMs =
          schedule.startTime.getTime() - row.event.startTime.getTime();
        const offset = sql`(${offsetMs}::double precision * interval '1 millisecond')`;
        await tx
          .update(ticketTypes)
          .set({
            saleStartTime: sql`${ticketTypes.saleStartTime} + ${offset}`,
            saleEndTime: sql`${ticketTypes.saleEndTime} + ${offset}`,
            updatedAt: now,
          })
          .where(eq(ticketTypes.eventId, eventId));
      }

      const payload: EventRefundBatch = {
        eventId,
        version,
        change,
        cursor: null,
      };
      const [batch] = await tx
        .insert(outbox)
        .values({ eventType: EVENT_REFUND_BATCH, payload })
        .returning({ id: outbox.id });
      await tx.insert(auditLog).values({
        actorId: actor.userId,
        actorRole: actor.role,
        targetType: "EVENT",
        targetId: eventId,
        action:
          change.action === "CANCEL"
            ? "EVENT_CANCELLED_FOR_REFUND"
            : "EVENT_RESCHEDULED_FOR_REFUND",
        changes: {
          batchId: batch!.id,
          oldStatus: row.event.status,
          newStatus: eventStatus,
          previousSchedule: {
            startTime: row.event.startTime,
            endTime: row.event.endTime,
            gateOpeningTime: row.event.gateOpeningTime,
          },
          ...change,
        },
      });
      return {
        eventId,
        eventStatus,
        version,
        batchId: batch!.id,
      } satisfies EventRefundResult;
    });
  }

  async status(eventId: string, actor: RefundActor, batchId: string) {
    const [owner] = await db
      .select({
        userId: organizerProfiles.userId,
        status: organizerProfiles.status,
      })
      .from(events)
      .innerJoin(
        organizerProfiles,
        eq(organizerProfiles.id, events.organizerId),
      )
      .where(eq(events.id, eventId));
    if (!owner) throw refundErrors.eventNotFound();
    assertCanManageEvent(actor, owner);
    const [batch] = await db
      .select({ status: outbox.status })
      .from(outbox)
      .where(
        and(
          eq(outbox.id, batchId),
          eq(outbox.eventType, EVENT_REFUND_BATCH),
          isEvent(eventId),
        ),
      );
    if (!batch)
      throw new RefundDomainError("NOT_FOUND", "EVENT_REFUND_BATCH_NOT_FOUND");
    const countJobs = async (type: string, key: string) => {
      const counts = await db
        .select({
          status: outbox.status,
          count: sql<number>`count(*)`.mapWith(Number),
        })
        .from(outbox)
        .where(
          and(
            eq(outbox.eventType, type),
            sql`${outbox.payload}->>${key} = ${batchId}`,
          ),
        )
        .groupBy(outbox.status);
      return Object.fromEntries(
        counts.map(({ status, count }) => [status, count]),
      );
    };
    const [orderJobs, paymentJobs] = await Promise.all([
      countJobs(EVENT_REFUND_ORDER, "batchId"),
      countJobs("REFUND_REQUESTED", "eventRefundBatchId"),
    ]);
    return { batchStatus: batch.status, orderJobs, paymentJobs };
  }

  recheckFailedOrders(eventId: string, batchId: string, actor: RefundActor) {
    if (actor.role !== UserRole.ADMIN) throw refundErrors.accessDenied();
    return db.transaction(async (tx) => {
      const [batch] = await tx
        .select({ id: outbox.id })
        .from(outbox)
        .where(
          and(
            eq(outbox.id, batchId),
            eq(outbox.eventType, EVENT_REFUND_BATCH),
            isEvent(eventId),
          ),
        );
      if (!batch)
        throw new RefundDomainError(
          "NOT_FOUND",
          "EVENT_REFUND_BATCH_NOT_FOUND",
        );

      const now = new Date();
      // Chỉ kiểm lại dữ liệu đơn. Không gửi lại lệnh thanh toán đang đối soát.
      const rows = await tx
        .update(outbox)
        .set({
          status: OutboxStatus.PENDING,
          nextRetryAt: now,
          updatedAt: now,
          errorMessage: null,
        })
        .where(
          and(
            eq(outbox.eventType, EVENT_REFUND_ORDER),
            eq(outbox.status, OutboxStatus.FAILED),
            isEvent(eventId),
            sql`${outbox.payload}->>'batchId' = ${batchId}`,
          ),
        )
        .returning({ id: outbox.id });
      if (rows.length)
        await tx.insert(auditLog).values({
          actorId: actor.userId,
          actorRole: actor.role,
          targetType: "EVENT",
          targetId: eventId,
          action: "EVENT_REFUND_BATCH_RECHECK",
          changes: { batchId, requeued: rows.length },
        });
      return { requeued: rows.length };
    });
  }

  stageBatch() {
    return db.transaction(async (tx) => {
      const now = new Date();
      const job = await nextJob(tx, EVENT_REFUND_BATCH, now);
      if (!job) return false;
      const batch = job.payload as EventRefundBatch;
      const page = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(
          and(
            eq(orders.eventId, batch.eventId),
            inArray(orders.status, [OrderStatus.PAID, OrderStatus.REFUNDED]),
            batch.cursor ? gt(orders.id, batch.cursor) : undefined,
          ),
        )
        .orderBy(asc(orders.id))
        .limit(STAGE_SIZE);
      if (page.length) {
        await tx.insert(outbox).values(
          page.map(({ id }) => ({
            eventType: EVENT_REFUND_ORDER,
            payload: {
              batchId: job.id,
              eventId: batch.eventId,
              orderId: id,
              reason: batch.change.reason,
            } satisfies EventRefundOrderJob,
          })),
        );
      }
      await tx
        .update(outbox)
        .set({
          status:
            page.length < STAGE_SIZE
              ? OutboxStatus.COMPLETED
              : OutboxStatus.PENDING,
          payload: { ...batch, cursor: page.at(-1)?.id ?? batch.cursor },
          updatedAt: now,
          nextRetryAt: now,
        })
        .where(eq(outbox.id, job.id));
      return true;
    });
  }

  processOrder() {
    return db.transaction(async (tx) => {
      const now = new Date();
      const job = await nextJob(tx, EVENT_REFUND_ORDER, now);
      if (!job) return false;
      const payload = job.payload as EventRefundOrderJob;
      const refundTx = new DrizzleRefundTransaction(tx);
      const order = await refundTx.lockOrder(payload.orderId);
      let error: string | null = "EVENT_REFUND_ORDER_INVALID";
      if (
        order?.eventId === payload.eventId &&
        (order.status === OrderStatus.PAID ||
          order.status === OrderStatus.REFUNDED)
      ) {
        await this.revokeTickets(tx, refundTx, order.id, now);
        error = await this.prepareRefund(
          tx,
          refundTx,
          order,
          job.id,
          payload,
          now,
        );
        if (error === "WAITING") {
          await tx
            .update(outbox)
            .set({
              nextRetryAt: new Date(now.getTime() + WAIT_FOR_PRIOR_REFUND_MS),
              updatedAt: now,
            })
            .where(eq(outbox.id, job.id));
          return true;
        }
      }

      if (error)
        await tx.insert(auditLog).values({
          actorRole: "SYSTEM",
          action: "EVENT_REFUND_MANUAL_REVIEW",
          targetType: "ORDER",
          targetId: payload.orderId,
          changes: { ...payload, error },
        });
      await tx
        .update(outbox)
        .set({
          status: error ? OutboxStatus.FAILED : OutboxStatus.COMPLETED,
          errorMessage: error,
          updatedAt: now,
        })
        .where(eq(outbox.id, job.id));
      return true;
    });
  }

  private async prepareRefund(
    tx: DbTx,
    refundTx: DrizzleRefundTransaction,
    order: RefundableOrder,
    jobId: string,
    payload: EventRefundOrderJob,
    now: Date,
  ): Promise<string | null> {
    const previous = await tx
      .select({
        id: refunds.id,
        status: refunds.status,
        amount: refunds.amount,
      })
      .from(refunds)
      .where(eq(refunds.orderId, order.id))
      .for("update");
    const openIds = previous
      .filter(
        ({ status }) =>
          status === RefundStatus.PENDING || status === RefundStatus.PROCESSING,
      )
      .map(({ id }) => id);
    if (openIds.length)
      return this.checkPreviousRefundJobs(tx, order.id, openIds, now);

    const completed = previous
      .filter(({ status }) => status === RefundStatus.COMPLETED)
      .reduce((sum, { amount }) => sum + Number(amount), 0);
    const remaining = order.finalAmount - completed;
    if (!Number.isSafeInteger(remaining) || remaining < 0)
      return "EVENT_REFUND_AMOUNT_INVALID";
    if (remaining === 0) return null;

    const [captured, duplicate] = await tx
      .select({
        amount: transactions.amount,
        reference: transactions.providerTxNumber,
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.orderId, order.id),
          eq(transactions.provider, PaymentProvider.VNPAY),
          eq(transactions.status, TransactionStatus.SUCCESS),
        ),
      )
      .limit(2);
    if (
      !captured ||
      duplicate ||
      Number(captured.amount) !== order.finalAmount ||
      !/^\d{1,15}$/.test(captured.reference ?? "")
    )
      return "EVENT_REFUND_CAPTURE_REQUIRES_REVIEW";

    const [refund] = await tx
      .insert(refunds)
      .values({
        orderId: order.id,
        amount: String(remaining),
        reason: payload.reason,
        idempotencyKey: `event-refund:${jobId}`,
      })
      .returning({ id: refunds.id });
    await refundTx.enqueueRefundRequested({
      orderId: order.id,
      orderCode: order.orderCode,
      userId: order.userId,
      eventId: order.eventId,
      refundIds: [refund!.id],
      ticketIds: [],
      reason: payload.reason,
      requestedAt: now.toISOString(),
      amount: remaining,
      isPartial: completed > 0,
      eventRefundBatchId: payload.batchId,
    });
    await tx.insert(auditLog).values({
      actorRole: "SYSTEM",
      action: "EVENT_REFUND_ORDER_QUEUED",
      targetType: "ORDER",
      targetId: order.id,
      changes: { ...payload, refundId: refund!.id, amount: remaining },
    });
    return null;
  }

  private async checkPreviousRefundJobs(
    tx: DbTx,
    orderId: string,
    refundIds: string[],
    now: Date,
  ) {
    const pending = await tx
      .select({ payload: outbox.payload })
      .from(outbox)
      .where(
        and(
          eq(outbox.eventType, "REFUND_REQUESTED"),
          sql`${outbox.payload}->>'orderId' = ${orderId}`,
          sql`(${outbox.status} = ${OutboxStatus.PENDING} or
          (${outbox.status} = ${OutboxStatus.PROCESSING} and
            ${outbox.updatedAt} > ${new Date(now.getTime() - STALE_PROCESSING_MS).toISOString()}::timestamptz))`,
          sql`(${outbox.payload}->'refundIds') ?| array[${sql.join(
            refundIds.map((id) => sql`${id}::text`),
            sql`, `,
          )}]`,
        ),
      );
    const queued = new Set(
      pending.flatMap(
        ({ payload }) => (payload as { refundIds: string[] }).refundIds,
      ),
    );
    return refundIds.every((id) => queued.has(id))
      ? "WAITING"
      : "EVENT_REFUND_PRIOR_REFUND_REQUIRES_REVIEW";
  }

  private async revokeTickets(
    tx: DbTx,
    refundTx: DrizzleRefundTransaction,
    orderId: string,
    now: Date,
  ) {
    // Khóa đơn đã được lấy trước. Chỉ hoàn tồn kho cho vé còn hiệu lực.
    const revoked = await tx
      .update(tickets)
      .set({ status: TicketStatus.CANCELLED, updatedAt: now })
      .where(
        and(
          eq(tickets.orderId, orderId),
          ne(tickets.status, TicketStatus.CANCELLED),
        ),
      )
      .returning({ seatId: tickets.seatId, typeId: tickets.ticketTypeId });
    const seatIds = revoked.flatMap(({ seatId }) => (seatId ? [seatId] : []));
    if (seatIds.length) await refundTx.releaseSeats(seatIds, now);
    const gaCounts = new Map<string, number>();
    for (const ticket of revoked) {
      if (!ticket.seatId)
        gaCounts.set(ticket.typeId, (gaCounts.get(ticket.typeId) ?? 0) + 1);
    }
    await refundTx.decrementSoldCount(gaCounts, now);
    await refundTx.markOrderRefunded(orderId, now);
  }
}
