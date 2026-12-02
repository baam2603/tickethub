import { and, count, desc, eq, or, sql } from "drizzle-orm";
import {
  RefundStatus,
  type OrderStatus,
  type AdminTransactionPage,
  type AdminTransactionQuery,
} from "@tickethub/shared";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db } from "../../../database/db";
import {
  events,
  organizerProfiles,
  orders,
  payouts,
  refunds,
  transactions,
  users,
} from "../../../database/schema";
import type {
  Paged,
  PayoutFilterQueryDto,
  PayoutListRow,
} from "../domain/payout.models";
import type { PayoutQueryPort } from "../domain/payout.ports";

const money = (col: AnyPgColumn) => sql<number>`CAST(${col} AS FLOAT)`;

export class DrizzlePayoutQuery implements PayoutQueryPort {
  async isActiveAdmin(userId: string) {
    const [admin] = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.id, userId),
          eq(users.status, "ACTIVE"),
          eq(users.role, "ADMIN"),
        ),
      );
    return Boolean(admin);
  }

  async findOrganizerProfileId(userId: string) {
    const profile = await db.query.organizerProfiles.findFirst({
      where: eq(organizerProfiles.userId, userId),
    });
    return profile?.id ?? null;
  }

  async listTransactions({
    q,
    status,
    page,
    limit,
  }: AdminTransactionQuery): Promise<AdminTransactionPage> {
    const code = q?.toUpperCase();
    const pageRows = db.$with("transaction_page").as(
      db
        .select({
          id: transactions.id,
          orderId: transactions.orderId,
          orderCode: orders.orderCode,
          orderStatus: sql<OrderStatus>`${orders.status}`.as("order_status"),
          eventTitle: events.title,
          transactionRef: transactions.transactionRef,
          providerTxNumber: transactions.providerTxNumber,
          amount: transactions.amount,
          status: transactions.status,
          createdAt: transactions.createdAt,
          payDate: transactions.payDate,
        })
        .from(transactions)
        .innerJoin(orders, eq(orders.id, transactions.orderId))
        .innerJoin(events, eq(events.id, orders.eventId))
        .where(
          and(
            status ? eq(transactions.status, status) : undefined,
            // shortcut: upper() tim khong phan biet hoa thuong; them functional index upper() neu tra cuu ma tang manh.
            code
              ? or(
                  sql`upper(${orders.orderCode}) = ${code}`,
                  sql`upper(${transactions.transactionRef}) = ${code}`,
                  sql`upper(${transactions.providerTxNumber}) = ${code}`,
                )
              : undefined,
          ),
        )
        .orderBy(desc(transactions.createdAt), desc(transactions.id))
        .limit(limit + 1)
        .offset((page - 1) * limit),
    );
    const refundTotal = (status: RefundStatus) =>
      sql<
        number | null
      >`sum(${refunds.amount}) filter (where ${refunds.status} = ${status})`
        .mapWith(Number)
        .as(status);
    const totals = db
      .select({
        pending: refundTotal(RefundStatus.PENDING),
        processing: refundTotal(RefundStatus.PROCESSING),
        completed: refundTotal(RefundStatus.COMPLETED),
        failed: refundTotal(RefundStatus.FAILED),
      })
      .from(refunds)
      .where(eq(refunds.orderId, pageRows.orderId))
      .as("refund_totals");

    const rows = await db
      .with(pageRows)
      .select({
        id: pageRows.id,
        orderCode: pageRows.orderCode,
        orderStatus: pageRows.orderStatus,
        eventTitle: pageRows.eventTitle,
        transactionRef: pageRows.transactionRef,
        providerTxNumber: pageRows.providerTxNumber,
        amount: pageRows.amount,
        status: pageRows.status,
        createdAt: pageRows.createdAt,
        payDate: pageRows.payDate,
        pending: totals.pending,
        processing: totals.processing,
        completed: totals.completed,
        failed: totals.failed,
      })
      .from(pageRows)
      .leftJoinLateral(totals, sql`true`)
      .orderBy(desc(pageRows.createdAt), desc(pageRows.id));

    return {
      items: rows
        .slice(0, limit)
        .map(({ pending, processing, completed, failed, ...row }) => ({
          ...row,
          amount: Number(row.amount),
          createdAt: row.createdAt.toISOString(),
          payDate: row.payDate?.toISOString() ?? null,
          refundAmounts: {
            PENDING: pending,
            PROCESSING: processing,
            COMPLETED: completed,
            FAILED: failed,
          },
        })),
      meta: { page, limit, hasMore: rows.length > limit },
    };
  }

  async listForAdmin(
    query: PayoutFilterQueryDto,
    page: number,
    limit: number,
  ): Promise<Paged<PayoutListRow>> {
    const conditions = [];
    if (query.status) conditions.push(eq(payouts.status, query.status));
    if (query.organizerId) {
      conditions.push(eq(payouts.organizerId, query.organizerId));
    }
    if (query.eventId) conditions.push(eq(payouts.eventId, query.eventId));
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalRow] = await db
      .select({ count: count() })
      .from(payouts)
      .where(where);
    const total = totalRow?.count ?? 0;

    const rows = await db
      .select({
        id: payouts.id,
        organizerId: payouts.organizerId,
        eventId: payouts.eventId,
        eventTitle: events.title,
        organizationName: organizerProfiles.organizationName,
        totalRevenue: money(payouts.totalRevenue),
        platformFee: money(payouts.platformFee),
        gatewayFee: money(payouts.gatewayFee),
        platformFeeRateBps: payouts.platformFeeRateBps,
        gatewayFeeRateBps: payouts.gatewayFeeRateBps,
        refundDeduction: money(payouts.refundDeduction),
        netPayout: money(payouts.netPayout),
        status: payouts.status,
        holdReason: payouts.holdReason,
        paidOutAt: payouts.paidOutAt,
        approvedBy: payouts.approvedBy,
        createdAt: payouts.createdAt,
        updatedAt: payouts.updatedAt,
      })
      .from(payouts)
      .innerJoin(events, eq(payouts.eventId, events.id))
      .innerJoin(
        organizerProfiles,
        eq(payouts.organizerId, organizerProfiles.id),
      )
      .where(where)
      .orderBy(desc(payouts.createdAt))
      .limit(limit)
      .offset((page - 1) * limit);

    return {
      items: rows,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 },
    };
  }

  async listForOrganizer(
    profileId: string,
    page: number,
    limit: number,
  ): Promise<Paged<PayoutListRow>> {
    const where = eq(payouts.organizerId, profileId);

    const [totalRow] = await db
      .select({ count: count() })
      .from(payouts)
      .where(where);
    const total = totalRow?.count ?? 0;

    const rows = await db
      .select({
        id: payouts.id,
        eventId: payouts.eventId,
        eventTitle: events.title,
        totalRevenue: money(payouts.totalRevenue),
        platformFee: money(payouts.platformFee),
        gatewayFee: money(payouts.gatewayFee),
        platformFeeRateBps: payouts.platformFeeRateBps,
        gatewayFeeRateBps: payouts.gatewayFeeRateBps,
        refundDeduction: money(payouts.refundDeduction),
        netPayout: money(payouts.netPayout),
        status: payouts.status,
        holdReason: payouts.holdReason,
        paidOutAt: payouts.paidOutAt,
        createdAt: payouts.createdAt,
      })
      .from(payouts)
      .innerJoin(events, eq(payouts.eventId, events.id))
      .where(where)
      .orderBy(desc(payouts.createdAt))
      .limit(limit)
      .offset((page - 1) * limit);

    return {
      items: rows,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 },
    };
  }
}
