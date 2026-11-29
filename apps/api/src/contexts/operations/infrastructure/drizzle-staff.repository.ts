import { and, desc, eq } from "drizzle-orm";
import { db } from "../../../database/db";
import {
  auditLog,
  eventStaff,
  gates,
  organizerStaff,
  users,
} from "../../../database/schema";
import type { StaffRepository } from "../domain/operations.ports";
import type { Page, StaffUpdate } from "../domain/operations.schemas";

const publicStaff = {
  id: users.id,
  email: users.email,
  fullName: users.fullName,
  phone: users.phone,
  status: users.status,
  createdAt: users.createdAt,
};
const offset = (page: Page) => (page.page - 1) * page.limit;

function isUniqueViolation(error: unknown): boolean {
  const cause =
    error && typeof error === "object" && "cause" in error
      ? error.cause
      : error;
  return Boolean(
    cause &&
    typeof cause === "object" &&
    "code" in cause &&
    cause.code === "23505",
  );
}

/** Mỗi thao tác ghi lưu audit log trong cùng giao dịch. */
export class DrizzleStaffRepository implements StaffRepository {
  async create(
    actorId: string,
    organizerId: string,
    input: {
      email: string;
      fullName: string;
      phone?: string | undefined;
      passwordHash: string;
    },
  ) {
    try {
      return await db.transaction(async (tx) => {
        const [staff] = await tx
          .insert(users)
          .values({
            email: input.email,
            fullName: input.fullName,
            phone: input.phone ?? null,
            passwordHash: input.passwordHash,
            role: "GATE_STAFF",
            status: "ACTIVE",
            emailVerifiedAt: new Date(),
          })
          .returning(publicStaff);
        await tx
          .insert(organizerStaff)
          .values({ userId: staff!.id, organizerId });
        await tx.insert(auditLog).values({
          actorId,
          actorRole: "ORGANIZER",
          action: "GATE_STAFF_CREATED",
          targetType: "USER",
          targetId: staff!.id,
          changes: { organizerId },
        });
        return staff!;
      });
    } catch (error) {
      if (isUniqueViolation(error)) return null;
      throw error;
    }
  }

  list(organizerId: string, page: Page) {
    return db
      .select(publicStaff)
      .from(users)
      .innerJoin(organizerStaff, eq(organizerStaff.userId, users.id))
      .where(eq(organizerStaff.organizerId, organizerId))
      .orderBy(desc(users.createdAt), desc(users.id))
      .limit(page.limit + 1)
      .offset(offset(page));
  }

  update(
    actorId: string,
    organizerId: string,
    staffId: string,
    input: StaffUpdate,
  ) {
    return db.transaction(async (tx) => {
      const [staff] = await tx
        .select({ id: users.id })
        .from(users)
        .innerJoin(organizerStaff, eq(organizerStaff.userId, users.id))
        .where(
          and(
            eq(users.id, staffId),
            eq(organizerStaff.organizerId, organizerId),
            eq(users.role, "GATE_STAFF"),
          ),
        )
        .for("update", { of: users });
      if (!staff) return null;
      const [updated] = await tx
        .update(users)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(users.id, staffId))
        .returning(publicStaff);
      await tx.insert(auditLog).values({
        actorId,
        actorRole: "ORGANIZER",
        action: "GATE_STAFF_UPDATED",
        targetType: "USER",
        targetId: staffId,
        changes: input,
      });
      return updated!;
    });
  }

  createGate(
    actorId: string,
    eventId: string,
    input: { name: string; locationDesc?: string | undefined },
  ) {
    return db.transaction(async (tx) => {
      const [gate] = await tx
        .insert(gates)
        .values({ eventId, ...input })
        .returning();
      await tx.insert(auditLog).values({
        actorId,
        actorRole: "ORGANIZER",
        action: "GATE_CREATED",
        targetType: "GATE",
        targetId: gate!.id,
        changes: { eventId },
      });
      return gate!;
    });
  }

  listGates(eventId: string, page: Page) {
    return db
      .select()
      .from(gates)
      .where(eq(gates.eventId, eventId))
      .orderBy(gates.name, gates.id)
      .limit(page.limit + 1)
      .offset(offset(page));
  }

  assign(
    actorId: string,
    organizerId: string,
    eventId: string,
    input: { userId: string; gateId: string },
  ) {
    return db.transaction(async (tx) => {
      const [staff] = await tx
        .select({ id: users.id })
        .from(users)
        .innerJoin(organizerStaff, eq(organizerStaff.userId, users.id))
        .where(
          and(
            eq(users.id, input.userId),
            eq(users.role, "GATE_STAFF"),
            eq(users.status, "ACTIVE"),
            eq(organizerStaff.organizerId, organizerId),
          ),
        )
        .for("update", { of: users });
      if (!staff) return "STAFF_NOT_FOUND" as const;
      const [gate] = await tx
        .select({ id: gates.id })
        .from(gates)
        .where(and(eq(gates.id, input.gateId), eq(gates.eventId, eventId)));
      if (!gate) return "GATE_NOT_FOUND" as const;
      const [assignment] = await tx
        .insert(eventStaff)
        .values({
          eventId,
          userId: input.userId,
          gateId: input.gateId,
          staffRole: "GATE_SCANNER",
        })
        .onConflictDoUpdate({
          target: [eventStaff.eventId, eventStaff.userId],
          set: { gateId: input.gateId, staffRole: "GATE_SCANNER" },
        })
        .returning();
      await tx.insert(auditLog).values({
        actorId,
        actorRole: "ORGANIZER",
        action: "GATE_STAFF_ASSIGNED",
        targetType: "EVENT",
        targetId: eventId,
        changes: input,
      });
      return assignment!;
    });
  }

  assignments(eventId: string, page: Page) {
    return db
      .select({
        id: eventStaff.id,
        userId: users.id,
        fullName: users.fullName,
        email: users.email,
        status: users.status,
        gateId: eventStaff.gateId,
      })
      .from(eventStaff)
      .innerJoin(users, eq(users.id, eventStaff.userId))
      .where(eq(eventStaff.eventId, eventId))
      .orderBy(users.fullName, users.id)
      .limit(page.limit + 1)
      .offset(offset(page));
  }

  unassign(actorId: string, eventId: string, staffId: string) {
    return db.transaction(async (tx) => {
      const removed = await tx
        .delete(eventStaff)
        .where(
          and(eq(eventStaff.eventId, eventId), eq(eventStaff.userId, staffId)),
        )
        .returning();
      if (!removed.length) return false;
      await tx.insert(auditLog).values({
        actorId,
        actorRole: "ORGANIZER",
        action: "GATE_STAFF_UNASSIGNED",
        targetType: "EVENT",
        targetId: eventId,
        changes: { staffId },
      });
      return true;
    });
  }
}
