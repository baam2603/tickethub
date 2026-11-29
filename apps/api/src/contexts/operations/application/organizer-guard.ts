import { operationsErrors } from "../domain/operations.errors";
import type { OrganizerAccess } from "../domain/operations.ports";

/** Mọi tài nguyên của BTC được kiểm quyền sở hữu qua đây. */
export class OrganizerGuard {
  constructor(private readonly access: OrganizerAccess) {}

  async organizer(userId: string): Promise<string> {
    const organizerId = await this.access.findVerifiedOrganizerId(userId);
    if (!organizerId) throw operationsErrors.verifiedOrganizerRequired();
    return organizerId;
  }

  async event(userId: string, eventId: string): Promise<string> {
    const organizerId = await this.organizer(userId);
    if (!(await this.access.ownsEvent(organizerId, eventId)))
      throw operationsErrors.eventNotFound();
    return organizerId;
  }

  /** API báo cáo trả 403 cho sự kiện ngoài phạm vi. */
  async reportEvent(
    userId: string,
    eventId: string,
    ticketTypeId?: string,
  ): Promise<string> {
    const organizerId = await this.organizer(userId);
    if (!(await this.access.ownsEvent(organizerId, eventId)))
      throw operationsErrors.reportAccessDenied();
    if (
      ticketTypeId &&
      !(await this.access.eventHasTicketType(eventId, ticketTypeId))
    )
      throw operationsErrors.invalidTicketType();
    return organizerId;
  }
}
