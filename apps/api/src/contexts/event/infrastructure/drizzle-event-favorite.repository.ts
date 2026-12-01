import { and, desc, eq } from "drizzle-orm";
import { EventStatus } from "@tickethub/shared";
import { db } from "../../../database/db";
import { eventFavorites, events } from "../../../database/schema";
import type { EventFavoriteRepository } from "../domain/event.ports";

export class DrizzleEventFavoriteRepository implements EventFavoriteRepository {
  async listEventIdsByUser(userId: string): Promise<string[]> {
    const rows = await db
      .select({ eventId: eventFavorites.eventId })
      .from(eventFavorites)
      .innerJoin(events, eq(events.id, eventFavorites.eventId))
      .where(
        and(
          eq(eventFavorites.userId, userId),
          eq(events.status, EventStatus.PUBLISHED),
        ),
      )
      .orderBy(desc(eventFavorites.createdAt));
    return rows.map((row) => row.eventId);
  }

  async add(userId: string, eventId: string): Promise<void> {
    await db
      .insert(eventFavorites)
      .values({ userId, eventId })
      .onConflictDoNothing();
  }

  async remove(userId: string, eventId: string): Promise<void> {
    await db
      .delete(eventFavorites)
      .where(
        and(
          eq(eventFavorites.userId, userId),
          eq(eventFavorites.eventId, eventId),
        ),
      );
  }
}
