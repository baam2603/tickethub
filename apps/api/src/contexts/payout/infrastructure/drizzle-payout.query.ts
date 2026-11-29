import { and, count, desc, eq, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db } from "../../../database/db";
import {
  events,
  organizerProfiles,
  payouts,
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
        refundDeduction: money(payouts.refundDeduction),
        netPayout: money(payouts.netPayout),
        status: payouts.status,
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
