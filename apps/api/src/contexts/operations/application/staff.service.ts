import { operationsErrors } from "../domain/operations.errors";
import type {
  PasswordHasher,
  StaffRepository,
} from "../domain/operations.ports";
import type {
  Page,
  StaffCreate,
  StaffUpdate,
} from "../domain/operations.schemas";
import type { OrganizerGuard } from "./organizer-guard";

export class StaffService {
  constructor(
    private readonly guard: OrganizerGuard,
    private readonly staff: StaffRepository,
    private readonly passwords: PasswordHasher,
  ) {}

  async create(userId: string, { password, ...input }: StaffCreate) {
    const organizerId = await this.guard.organizer(userId);
    const created = await this.staff.create(userId, organizerId, {
      ...input,
      passwordHash: await this.passwords.hash(password),
    });
    if (!created) throw operationsErrors.emailExists();
    return created;
  }

  async list(userId: string, page: Page) {
    return this.staff.list(await this.guard.organizer(userId), page);
  }

  async update(userId: string, staffId: string, input: StaffUpdate) {
    const organizerId = await this.guard.organizer(userId);
    const updated = await this.staff.update(
      userId,
      organizerId,
      staffId,
      input,
    );
    if (!updated) throw operationsErrors.staffNotFound();
    return updated;
  }

  async createGate(
    userId: string,
    eventId: string,
    input: { name: string; locationDesc?: string | undefined },
  ) {
    await this.guard.event(userId, eventId);
    return this.staff.createGate(userId, eventId, input);
  }

  async listGates(userId: string, eventId: string, page: Page) {
    await this.guard.event(userId, eventId);
    return this.staff.listGates(eventId, page);
  }

  async assign(
    userId: string,
    eventId: string,
    input: { userId: string; gateId: string },
  ) {
    const organizerId = await this.guard.event(userId, eventId);
    const result = await this.staff.assign(userId, organizerId, eventId, input);
    if (result === "STAFF_NOT_FOUND") throw operationsErrors.staffNotFound();
    if (result === "GATE_NOT_FOUND") throw operationsErrors.gateNotFound();
    return result;
  }

  async assignments(userId: string, eventId: string, page: Page) {
    await this.guard.event(userId, eventId);
    return this.staff.assignments(eventId, page);
  }

  async unassign(userId: string, eventId: string, staffId: string) {
    await this.guard.event(userId, eventId);
    if (!(await this.staff.unassign(userId, eventId, staffId)))
      throw operationsErrors.assignmentNotFound();
    return { removed: true };
  }
}
