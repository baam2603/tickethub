import { and, desc, eq, gt, inArray, lte, ne, sql } from "drizzle-orm";
import {
  EventStatus,
  PromotionPlacement,
  PromotionStatus,
} from "@tickethub/shared";
import { db } from "../../../database/db";
import { eventPromotions, events } from "../../../database/schema";
import type {
  EventPromotionRecord,
  PromotionIpnOutcome,
  PromotionRepository,
} from "../domain/promotion.ports";

type JoinedRow = {
  promo: typeof eventPromotions.$inferSelect;
  eventTitle: string;
  eventSlug: string;
};

function mapRow(row: JoinedRow): EventPromotionRecord {
  return {
    id: row.promo.id,
    eventId: row.promo.eventId,
    eventTitle: row.eventTitle,
    eventSlug: row.eventSlug,
    organizerId: row.promo.organizerId,
    placement: row.promo.placement as PromotionPlacement,
    durationDays: row.promo.durationDays,
    basePriceVnd: row.promo.basePriceVnd,
    surgeMultiplierBps: row.promo.surgeMultiplierBps,
    dynamicFloorPerDayVnd: row.promo.dynamicFloorPerDayVnd,
    bidPerDayVnd: row.promo.bidPerDayVnd,
    totalAmountVnd: row.promo.totalAmountVnd,
    pendingBoostBidPerDayVnd: row.promo.pendingBoostBidPerDayVnd ?? null,
    pendingBoostAmountVnd: row.promo.pendingBoostAmountVnd ?? null,
    isPinnedTop: row.promo.isPinnedTop,
    status: row.promo.status as PromotionStatus,
    startsAt: row.promo.startsAt,
    endsAt: row.promo.endsAt,
    vnpayTxnRef: row.promo.vnpayTxnRef,
    vnpayTransactionNo: row.promo.vnpayTransactionNo ?? null,
    quoteExpiresAt: row.promo.quoteExpiresAt,
    impressions: row.promo.impressions,
    clicks: row.promo.clicks,
    paidAt: row.promo.paidAt ?? null,
    createdAt: row.promo.createdAt,
    updatedAt: row.promo.updatedAt,
  };
}

export class DrizzleEventPromotionRepository implements PromotionRepository {
  async syncLifecycleStates(now: Date): Promise<void> {
    await Promise.all([
      db
        .update(eventPromotions)
        .set({ status: PromotionStatus.EXPIRED, updatedAt: now })
        .where(
          and(
            inArray(eventPromotions.status, [
              PromotionStatus.ACTIVE,
              PromotionStatus.SCHEDULED,
            ]),
            lte(eventPromotions.endsAt, now),
          ),
        ),
      db
        .update(eventPromotions)
        .set({ status: PromotionStatus.ACTIVE, updatedAt: now })
        .where(
          and(
            eq(eventPromotions.status, PromotionStatus.SCHEDULED),
            lte(eventPromotions.startsAt, now),
            gt(eventPromotions.endsAt, now),
          ),
        ),
      db
        .update(eventPromotions)
        .set({ status: PromotionStatus.CANCELLED, updatedAt: now })
        .where(
          and(
            eq(eventPromotions.status, PromotionStatus.PENDING_PAYMENT),
            lte(eventPromotions.quoteExpiresAt, now),
          ),
        ),
    ]);
  }

  async findOverlappingActiveOrScheduled(
    placement: PromotionPlacement,
    startsAt: Date,
    endsAt: Date,
  ): Promise<EventPromotionRecord[]> {
    const rows = await db
      .select({
        promo: eventPromotions,
        eventTitle: events.title,
        eventSlug: events.slug,
      })
      .from(eventPromotions)
      .innerJoin(events, eq(eventPromotions.eventId, events.id))
      .where(
        and(
          eq(eventPromotions.placement, placement),
          inArray(eventPromotions.status, [
            PromotionStatus.ACTIVE,
            PromotionStatus.SCHEDULED,
          ]),
          eq(events.status, EventStatus.PUBLISHED),
          lte(eventPromotions.startsAt, endsAt),
          gt(eventPromotions.endsAt, startsAt),
        ),
      );
    return rows.map(mapRow);
  }

  async countCityCompetingPublishedEvents(
    city: string,
    excludeEventId: string,
    now: Date,
  ): Promise<number> {
    const in14Days = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(events)
      .where(
        and(
          eq(events.status, EventStatus.PUBLISHED),
          eq(events.city, city),
          ne(events.id, excludeEventId),
          gt(events.endTime, now),
          lte(events.startTime, in14Days),
        ),
      );
    return row?.count ?? 0;
  }

  async createPending(input: {
    eventId: string;
    organizerId: string;
    placement: PromotionPlacement;
    durationDays: number;
    basePriceVnd: number;
    surgeMultiplierBps: number;
    dynamicFloorPerDayVnd: number;
    bidPerDayVnd: number;
    totalAmountVnd: number;
    isPinnedTop: boolean;
    startsAt: Date;
    endsAt: Date;
    vnpayTxnRef: string;
    quoteExpiresAt: Date;
  }): Promise<EventPromotionRecord> {
    const [inserted] = await db
      .insert(eventPromotions)
      .values({
        eventId: input.eventId,
        organizerId: input.organizerId,
        placement: input.placement,
        durationDays: input.durationDays,
        basePriceVnd: input.basePriceVnd,
        surgeMultiplierBps: input.surgeMultiplierBps,
        dynamicFloorPerDayVnd: input.dynamicFloorPerDayVnd,
        bidPerDayVnd: input.bidPerDayVnd,
        totalAmountVnd: input.totalAmountVnd,
        isPinnedTop: input.isPinnedTop,
        status: PromotionStatus.PENDING_PAYMENT,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        vnpayTxnRef: input.vnpayTxnRef,
        quoteExpiresAt: input.quoteExpiresAt,
      })
      .returning();

    const [ev] = await db
      .select({ title: events.title, slug: events.slug })
      .from(events)
      .where(eq(events.id, input.eventId))
      .limit(1);

    return mapRow({
      promo: inserted!,
      eventTitle: ev?.title ?? "",
      eventSlug: ev?.slug ?? "",
    });
  }

  async findOwnedById(
    organizerId: string,
    promotionId: string,
  ): Promise<EventPromotionRecord | null> {
    const [row] = await db
      .select({
        promo: eventPromotions,
        eventTitle: events.title,
        eventSlug: events.slug,
      })
      .from(eventPromotions)
      .innerJoin(events, eq(eventPromotions.eventId, events.id))
      .where(
        and(
          eq(eventPromotions.id, promotionId),
          eq(eventPromotions.organizerId, organizerId),
        ),
      )
      .limit(1);
    return row ? mapRow(row) : null;
  }

  async findOwnedByTxnRef(
    organizerId: string,
    transactionRef: string,
  ): Promise<EventPromotionRecord | null> {
    const [row] = await db
      .select({
        promo: eventPromotions,
        eventTitle: events.title,
        eventSlug: events.slug,
      })
      .from(eventPromotions)
      .innerJoin(events, eq(eventPromotions.eventId, events.id))
      .where(
        and(
          eq(eventPromotions.vnpayTxnRef, transactionRef),
          eq(eventPromotions.organizerId, organizerId),
        ),
      )
      .limit(1);
    return row ? mapRow(row) : null;
  }

  async findById(promotionId: string): Promise<EventPromotionRecord | null> {
    const [row] = await db
      .select({
        promo: eventPromotions,
        eventTitle: events.title,
        eventSlug: events.slug,
      })
      .from(eventPromotions)
      .innerJoin(events, eq(eventPromotions.eventId, events.id))
      .where(eq(eventPromotions.id, promotionId))
      .limit(1);
    return row ? mapRow(row) : null;
  }

  async listByOrganizer(
    organizerId: string,
    eventId?: string,
  ): Promise<EventPromotionRecord[]> {
    const whereClause = eventId
      ? and(
          eq(eventPromotions.organizerId, organizerId),
          eq(eventPromotions.eventId, eventId),
        )
      : eq(eventPromotions.organizerId, organizerId);

    const rows = await db
      .select({
        promo: eventPromotions,
        eventTitle: events.title,
        eventSlug: events.slug,
      })
      .from(eventPromotions)
      .innerJoin(events, eq(eventPromotions.eventId, events.id))
      .where(whereClause)
      .orderBy(desc(eventPromotions.createdAt));

    return rows.map(mapRow);
  }

  async stageBoostPayment(input: {
    promotionId: string;
    newBidPerDayVnd: number;
    deltaAmountVnd: number;
    vnpayTxnRef: string;
  }): Promise<EventPromotionRecord | null> {
    const [updated] = await db
      .update(eventPromotions)
      .set({
        pendingBoostBidPerDayVnd: input.newBidPerDayVnd,
        pendingBoostAmountVnd: input.deltaAmountVnd,
        vnpayTxnRef: input.vnpayTxnRef,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(eventPromotions.id, input.promotionId),
          inArray(eventPromotions.status, [
            PromotionStatus.ACTIVE,
            PromotionStatus.SCHEDULED,
          ]),
        ),
      )
      .returning();
    if (!updated) return null;
    return this.findById(updated.id);
  }

  async settleByTxnRef(input: {
    transactionRef: string;
    amountVnd: number;
    success: boolean;
    providerTransactionId: string | null;
    now: Date;
  }): Promise<PromotionIpnOutcome> {
    return db.transaction(async (tx) => {
      const [locked] = await tx
        .select()
        .from(eventPromotions)
        .where(eq(eventPromotions.vnpayTxnRef, input.transactionRef))
        .for("update")
        .limit(1);

      if (!locked) return "ORDER_NOT_FOUND";

      // Truong hop 1: thanh toan nang gia thau (Bid Boost)
      if (
        locked.pendingBoostBidPerDayVnd !== null &&
        locked.pendingBoostAmountVnd !== null
      ) {
        if (input.amountVnd !== locked.pendingBoostAmountVnd) {
          return "AMOUNT_MISMATCH";
        }
        if (!input.success) {
          await tx
            .update(eventPromotions)
            .set({
              pendingBoostBidPerDayVnd: null,
              pendingBoostAmountVnd: null,
              updatedAt: input.now,
            })
            .where(eq(eventPromotions.id, locked.id));
          return "RECORD_FAILURE";
        }

        await tx
          .update(eventPromotions)
          .set({
            bidPerDayVnd: locked.pendingBoostBidPerDayVnd,
            totalAmountVnd:
              locked.totalAmountVnd + locked.pendingBoostAmountVnd,
            pendingBoostBidPerDayVnd: null,
            pendingBoostAmountVnd: null,
            vnpayTransactionNo:
              input.providerTransactionId ?? locked.vnpayTransactionNo,
            updatedAt: input.now,
          })
          .where(eq(eventPromotions.id, locked.id));
        return "APPLY_SUCCESS";
      }

      // Truong hop 2: giao dich tao chien dich moi da xu ly roi
      if (
        locked.status === PromotionStatus.ACTIVE ||
        locked.status === PromotionStatus.SCHEDULED ||
        locked.status === PromotionStatus.EXPIRED ||
        locked.status === PromotionStatus.SUSPENDED
      ) {
        return "ALREADY_PROCESSED";
      }

      if (input.amountVnd !== locked.totalAmountVnd) {
        return "AMOUNT_MISMATCH";
      }

      if (!input.success) {
        if (locked.status === PromotionStatus.CANCELLED) {
          return "ALREADY_PROCESSED";
        }
        await tx
          .update(eventPromotions)
          .set({
            status: PromotionStatus.CANCELLED,
            vnpayTransactionNo:
              input.providerTransactionId ?? locked.vnpayTransactionNo,
            updatedAt: input.now,
          })
          .where(eq(eventPromotions.id, locked.id));
        return "RECORD_FAILURE";
      }

      const [ev] = await tx
        .select({ status: events.status })
        .from(events)
        .where(eq(events.id, locked.eventId))
        .limit(1);

      const nextStatus =
        ev?.status === EventStatus.SUSPENDED
          ? PromotionStatus.SUSPENDED
          : locked.startsAt <= input.now
            ? PromotionStatus.ACTIVE
            : PromotionStatus.SCHEDULED;

      await tx
        .update(eventPromotions)
        .set({
          status: nextStatus,
          paidAt: input.now,
          vnpayTransactionNo:
            input.providerTransactionId ?? locked.vnpayTransactionNo,
          updatedAt: input.now,
        })
        .where(eq(eventPromotions.id, locked.id));

      return "APPLY_SUCCESS";
    });
  }

  async flushMetricsDeltas(
    deltas: readonly {
      promotionId: string;
      impressions: number;
      clicks: number;
    }[],
    now: Date,
  ): Promise<void> {
    for (const d of deltas) {
      if (d.impressions === 0 && d.clicks === 0) continue;
      await db
        .update(eventPromotions)
        .set({
          impressions: sql`${eventPromotions.impressions} + ${d.impressions}`,
          clicks: sql`${eventPromotions.clicks} + ${d.clicks}`,
          updatedAt: now,
        })
        .where(eq(eventPromotions.id, d.promotionId));
    }
  }
}
