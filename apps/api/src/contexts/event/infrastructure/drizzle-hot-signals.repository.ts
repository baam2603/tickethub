import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { OrderStatus, TicketStatus } from "@tickethub/shared";
import { db } from "../../../database/db";
import {
  eventFavorites,
  events,
  orders,
  ticketTypes,
  tickets,
} from "../../../database/schema";
import type { HotEventSignals } from "../domain/hot-ranking";
import type { EventHotSignalsRepository } from "../domain/promotion.ports";

export class DrizzleHotSignalsRepository implements EventHotSignalsRepository {
  async getSignalsForEvents(
    eventIds: string[],
    now: Date,
  ): Promise<Record<string, HotEventSignals>> {
    if (eventIds.length === 0) return {};

    const since24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const since72h = new Date(now.getTime() - 72 * 60 * 60 * 1000);

    const [eventRows, capRows, sold24Rows, rev72Rows, favRows] =
      await Promise.all([
        db
          .select({ id: events.id, startTime: events.startTime })
          .from(events)
          .where(inArray(events.id, eventIds)),
        db
          .select({
            eventId: ticketTypes.eventId,
            totalCapacity: sql<number>`coalesce(sum(${ticketTypes.capacity}), 0)::int`,
            totalSold: sql<number>`coalesce(sum(${ticketTypes.soldCount}), 0)::int`,
          })
          .from(ticketTypes)
          .where(inArray(ticketTypes.eventId, eventIds))
          .groupBy(ticketTypes.eventId),
        db
          .select({
            eventId: tickets.eventId,
            sold24h: sql<number>`count(*)::int`,
          })
          .from(tickets)
          .where(
            and(
              inArray(tickets.eventId, eventIds),
              inArray(tickets.status, [
                TicketStatus.SOLD,
                TicketStatus.CHECKED_IN,
              ]),
              gte(tickets.createdAt, since24h),
            ),
          )
          .groupBy(tickets.eventId),
        db
          .select({
            eventId: orders.eventId,
            revenue72h: sql<number>`coalesce(sum(${orders.finalAmount}::numeric), 0)::bigint`,
          })
          .from(orders)
          .where(
            and(
              inArray(orders.eventId, eventIds),
              eq(orders.status, OrderStatus.PAID),
              gte(orders.paidAt, since72h),
            ),
          )
          .groupBy(orders.eventId),
        db
          .select({
            eventId: eventFavorites.eventId,
            favTotal: sql<number>`count(*)::int`,
            fav72h: sql<number>`count(*) filter (where ${eventFavorites.createdAt} >= ${since72h.toISOString()}::timestamptz)::int`,
          })
          .from(eventFavorites)
          .where(inArray(eventFavorites.eventId, eventIds))
          .groupBy(eventFavorites.eventId),
      ]);

    const capByEvent = new Map(capRows.map((r) => [r.eventId, r]));
    const sold24ByEvent = new Map(
      sold24Rows.map((r) => [r.eventId, r.sold24h]),
    );
    const rev72ByEvent = new Map(
      rev72Rows.map((r) => [r.eventId, Number(r.revenue72h ?? 0)]),
    );
    const favByEvent = new Map(favRows.map((r) => [r.eventId, r]));

    const result: Record<string, HotEventSignals> = {};
    for (const ev of eventRows) {
      const cap = capByEvent.get(ev.id);
      const fav = favByEvent.get(ev.id);
      result[ev.id] = {
        soldLast24h: sold24ByEvent.get(ev.id) ?? 0,
        totalSold: cap?.totalSold ?? 0,
        totalCapacity: cap?.totalCapacity ?? 0,
        favoritesLast72h: fav?.fav72h ?? 0,
        favoritesTotal: fav?.favTotal ?? 0,
        revenueLast72hVnd: rev72ByEvent.get(ev.id) ?? 0,
        startTime: ev.startTime,
      };
    }
    return result;
  }
}
