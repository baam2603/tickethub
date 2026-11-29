import { and, eq } from "drizzle-orm";
import { db } from "../../../database/db";
import {
  events,
  organizerProfiles,
  ticketTypes,
  users,
} from "../../../database/schema";
import type { OrganizerAccess } from "../domain/operations.ports";

export class DrizzleOrganizerAccess implements OrganizerAccess {
  async findVerifiedOrganizerId(userId: string) {
    const [row] = await db
      .select({ id: organizerProfiles.id })
      .from(organizerProfiles)
      .innerJoin(users, eq(users.id, organizerProfiles.userId))
      .where(
        and(
          eq(users.id, userId),
          eq(users.role, "ORGANIZER"),
          eq(users.status, "ACTIVE"),
          eq(organizerProfiles.status, "VERIFIED"),
        ),
      );
    return row?.id ?? null;
  }

  async ownsEvent(organizerId: string, eventId: string) {
    const [row] = await db
      .select({ id: events.id })
      .from(events)
      .where(and(eq(events.id, eventId), eq(events.organizerId, organizerId)));
    return Boolean(row);
  }

  async eventHasTicketType(eventId: string, ticketTypeId: string) {
    const [row] = await db
      .select({ id: ticketTypes.id })
      .from(ticketTypes)
      .where(
        and(eq(ticketTypes.id, ticketTypeId), eq(ticketTypes.eventId, eventId)),
      );
    return Boolean(row);
  }
}
