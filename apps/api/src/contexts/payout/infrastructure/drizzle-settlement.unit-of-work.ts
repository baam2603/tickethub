import { and, asc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { OrderStatus, OutboxStatus, PayoutStatus } from "@tickethub/shared";
import {
  EVENT_REFUND_BATCH,
  EVENT_REFUND_ORDER,
} from "../../../shared-kernel/event-refund-events";
import { db } from "../../../database/db";
import {
  auditLog,
  events,
  orders,
  outbox,
  payouts,
  reconciliationCases,
  reconciliationReports,
  refunds,
  transactions,
  users,
} from "../../../database/schema";
import {
  PAYOUT_APPROVAL_RETRY,
  type ApprovalIntent,
} from "../domain/approval-intent";
import type { Payout, PayoutAmounts } from "../domain/payout.models";
import type {
  ApprovalJob,
  ApprovalJobResult,
  AuditEntry,
  PayoutChange,
  ReconciliationRecord,
  SettlementEvent,
  SettlementTransaction,
  SettlementUnitOfWork,
} from "../domain/payout.ports";
import type { ReconciliationItem } from "../domain/reconciliation-items";
import { toPayout } from "./payout-row";

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const columns = (amounts: PayoutAmounts) => ({
  totalRevenue: String(amounts.grossRevenue),
  platformFee: String(amounts.platformFee),
  gatewayFee: String(amounts.gatewayFee),
  refundDeduction: String(amounts.refundDeduction),
  netPayout: String(amounts.netPayout),
});

const changeSet = ({ amounts, ...change }: PayoutChange, now: Date) => ({
  ...(amounts ? columns(amounts) : {}),
  ...change,
  updatedAt: now,
});

class DrizzleSettlementTransaction implements SettlementTransaction {
  constructor(private readonly tx: DbTx) {}

  async lockEvent(eventId: string) {
    const [event] = await this.tx
      .select({
        id: events.id,
        organizerId: events.organizerId,
        title: events.title,
        status: events.status,
        endTime: events.endTime,
      })
      .from(events)
      .where(eq(events.id, eventId))
      .for("no key update");
    return event ?? null;
  }

  async endEvent(eventId: string, now: Date) {
    await this.tx
      .update(events)
      .set({
        status: "ENDED",
        version: sql`${events.version} + 1`,
        updatedAt: now,
      })
      .where(eq(events.id, eventId));
  }

  async lockActiveAdmin(adminId: string) {
    const [admin] = await this.tx
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.id, adminId),
          eq(users.role, "ADMIN"),
          eq(users.status, "ACTIVE"),
        ),
      )
      .for("share");
    return Boolean(admin);
  }

  async findPayout(payoutId: string) {
    const [row] = await this.tx
      .select()
      .from(payouts)
      .where(eq(payouts.id, payoutId));
    return row ? toPayout(row) : null;
  }

  async lockPayout(payoutId: string) {
    const [row] = await this.tx
      .select()
      .from(payouts)
      .where(eq(payouts.id, payoutId))
      .for("update");
    return row ? toPayout(row) : null;
  }

  async lockPayoutByEvent(eventId: string) {
    const [row] = await this.tx
      .select()
      .from(payouts)
      .where(eq(payouts.eventId, eventId))
      .for("update");
    return row ? toPayout(row) : null;
  }

  async upsertPayout(
    event: SettlementEvent,
    values: PayoutChange & { amounts: PayoutAmounts },
    now: Date,
  ) {
    const set = { ...columns(values.amounts), ...changeSet(values, now) };
    const [row] = await this.tx
      .insert(payouts)
      .values({ ...set, eventId: event.id, organizerId: event.organizerId })
      .onConflictDoUpdate({ target: payouts.eventId, set })
      .returning();
    return toPayout(row!);
  }

  async updatePayout(
    payoutId: string,
    change: PayoutChange,
    now: Date,
  ): Promise<Payout> {
    const [row] = await this.tx
      .update(payouts)
      .set(changeSet(change, now))
      .where(eq(payouts.id, payoutId))
      .returning();
    return toPayout(row!);
  }

  async holdPendingPayout(eventId: string, reason: string, now: Date) {
    await this.tx
      .update(payouts)
      .set({ status: PayoutStatus.HOLD, holdReason: reason, updatedAt: now })
      .where(
        and(
          eq(payouts.eventId, eventId),
          eq(payouts.status, PayoutStatus.PENDING),
        ),
      );
  }

  async readLedger(eventId: string) {
    // Thanh toán và hoàn tiền đều khóa order trước khi cập nhật số liệu.
    const eventOrders = await this.tx
      .select({
        id: orders.id,
        code: orders.orderCode,
        status: orders.status,
        amount: orders.finalAmount,
        paidAt: orders.paidAt,
      })
      .from(orders)
      .where(eq(orders.eventId, eventId))
      .orderBy(orders.id)
      .for("update");
    const payments = await this.tx
      .select({
        orderId: transactions.orderId,
        ref: transactions.transactionRef,
        number: transactions.providerTxNumber,
        amount: transactions.amount,
        status: transactions.status,
        bankCode: transactions.bankCode,
        payDate: transactions.payDate,
        providerSuccessEvidence: sql<boolean>`coalesce(
          ${transactions.rawCallback}->>'vnp_ResponseCode' = '00' AND
          ${transactions.rawCallback}->>'vnp_TransactionStatus' = '00', false)`,
      })
      .from(transactions)
      .innerJoin(orders, eq(orders.id, transactions.orderId))
      .where(
        and(eq(orders.eventId, eventId), eq(transactions.provider, "VNPAY")),
      )
      .orderBy(transactions.id);
    const eventRefunds = await this.tx
      .select({
        id: refunds.id,
        orderId: refunds.orderId,
        number: refunds.providerRefundRef,
        amount: refunds.amount,
        status: refunds.status,
        processedAt: refunds.processedAt,
      })
      .from(refunds)
      .innerJoin(orders, eq(orders.id, refunds.orderId))
      .where(eq(orders.eventId, eventId))
      .orderBy(refunds.id);
    return { eventOrders, payments, eventRefunds };
  }

  async findReport(eventId: string) {
    const [report] = await this.tx
      .select({
        sourceHash: reconciliationReports.sourceHash,
        ledgerHash: reconciliationReports.ledgerHash,
        discrepancyCount: reconciliationReports.discrepancyCount,
        reconciledAt: reconciliationReports.reconciledAt,
      })
      .from(reconciliationReports)
      .where(eq(reconciliationReports.eventId, eventId));
    return report ?? null;
  }

  async saveReport(
    eventId: string,
    record: ReconciliationRecord & { items: ReconciliationItem[] },
  ) {
    await this.tx
      .insert(reconciliationReports)
      .values({ eventId, ...record })
      .onConflictDoUpdate({
        target: reconciliationReports.eventId,
        set: record,
      });
  }

  async findCaseId(eventId: string, sourceHash: string, openedAt: Date) {
    const [row] = await this.tx
      .select({ id: reconciliationCases.id })
      .from(reconciliationCases)
      .where(
        and(
          eq(reconciliationCases.eventId, eventId),
          eq(reconciliationCases.sourceHash, sourceHash),
          eq(reconciliationCases.openedAt, openedAt),
        ),
      );
    return row?.id ?? null;
  }

  async openCase(
    eventId: string,
    sourceHash: string,
    discrepancies: ReconciliationItem[],
    openedAt: Date,
  ) {
    const [row] = await this.tx
      .insert(reconciliationCases)
      .values({ eventId, sourceHash, discrepancies, openedAt })
      .returning({ id: reconciliationCases.id });
    return row!.id;
  }

  async hasOpenCase(eventId: string) {
    const [row] = await this.tx
      .select({ id: reconciliationCases.id })
      .from(reconciliationCases)
      .where(
        and(
          eq(reconciliationCases.eventId, eventId),
          isNull(reconciliationCases.resolvedAt),
        ),
      )
      .limit(1);
    return Boolean(row);
  }

  async hasUnresolvedEventRefunds(eventId: string) {
    const [job] = await this.tx
      .select({ id: outbox.id })
      .from(outbox)
      .where(
        and(
          sql`${outbox.payload}->>'eventId' = ${eventId}`,
          sql`${outbox.status} <> ${OutboxStatus.COMPLETED}`,
          sql`(${outbox.eventType} in (${EVENT_REFUND_BATCH}, ${EVENT_REFUND_ORDER})
          or (${outbox.eventType} = 'REFUND_REQUESTED' and ${outbox.payload} ? 'eventRefundBatchId'))`,
        ),
      )
      .limit(1);
    if (job) return true;
    const [latePayment] = await this.tx
      .select({ id: orders.id })
      .from(orders)
      .where(
        and(
          eq(orders.eventId, eventId),
          eq(orders.status, OrderStatus.PAYMENT_EXPIRED_REFUND_PENDING),
        ),
      )
      .limit(1);
    return Boolean(latePayment);
  }

  async closeOpenCases(
    eventId: string,
    adminId: string,
    resolution: string,
    now: Date,
  ) {
    const closed = await this.tx
      .update(reconciliationCases)
      .set({ resolution, resolvedBy: adminId, resolvedAt: now })
      .where(
        and(
          eq(reconciliationCases.eventId, eventId),
          isNull(reconciliationCases.resolvedAt),
        ),
      )
      .returning({ id: reconciliationCases.id });
    return closed.map(({ id }) => id);
  }

  async audit(entry: AuditEntry) {
    await this.tx.insert(auditLog).values({
      ...entry,
      ipAddress: entry.ipAddress ?? null,
      userAgent: entry.userAgent ?? null,
    });
  }

  async enqueueApproval(intent: ApprovalIntent) {
    const same = (key: keyof ApprovalIntent) =>
      sql`${outbox.payload}->>${sql.raw(`'${key}'`)} = ${intent[key]}`;
    const [queued] = await this.tx
      .select({ id: outbox.id })
      .from(outbox)
      .where(
        and(
          eq(outbox.eventType, PAYOUT_APPROVAL_RETRY),
          inArray(outbox.status, ["PENDING", "PROCESSING"]),
          same("payoutId"),
          same("payoutVersion"),
          same("ledgerHash"),
          same("sourceHash"),
          same("adminUserId"),
        ),
      )
      .limit(1);
    if (!queued)
      await this.tx.insert(outbox).values({
        eventType: PAYOUT_APPROVAL_RETRY,
        payload: intent,
        retryCount: 1,
      });
  }
}

// Các mã PostgreSQL này xác nhận đã rollback; mất kết nối lúc COMMIT thì không.
const ROLLBACK_CODES = new Set(["40001", "40P01", "55P03"]);

export class DrizzleSettlementUnitOfWork implements SettlementUnitOfWork {
  run<T>(work: (tx: SettlementTransaction) => Promise<T>) {
    return db.transaction((tx) => work(new DrizzleSettlementTransaction(tx)));
  }

  isConfirmedRollback(error: unknown) {
    const cause = error instanceof Error ? error.cause : undefined;
    return [error, cause].some(
      (value) =>
        typeof value === "object" &&
        value !== null &&
        "code" in value &&
        typeof value.code === "string" &&
        ROLLBACK_CODES.has(value.code),
    );
  }

  runApprovalJob<R>(
    handle: (
      job: ApprovalJob,
      savepoint: <T>(
        work: (tx: SettlementTransaction) => Promise<T>,
      ) => Promise<T>,
    ) => Promise<ApprovalJobResult & R>,
  ) {
    return db.transaction(async (tx) => {
      const [job] = await tx
        .select()
        .from(outbox)
        .where(
          and(
            eq(outbox.eventType, PAYOUT_APPROVAL_RETRY),
            eq(outbox.status, "PENDING"),
            lte(outbox.nextRetryAt, sql`clock_timestamp()`),
          ),
        )
        .orderBy(asc(outbox.createdAt))
        .limit(1)
        .for("update", { skipLocked: true });
      if (!job) return null;
      const result = await handle(job, (work) =>
        tx.transaction((savepoint) =>
          work(new DrizzleSettlementTransaction(savepoint)),
        ),
      );
      await tx
        .update(outbox)
        .set({
          status: result.status,
          retryCount: result.attempts,
          errorMessage: result.errorCode,
          nextRetryAt: sql`clock_timestamp() + interval '5 seconds'`,
          updatedAt: sql`clock_timestamp()`,
        })
        .where(eq(outbox.id, job.id));
      return { ...result, jobId: job.id };
    });
  }
}
