import { and, asc, count, eq, inArray } from "drizzle-orm";
import { TicketStatus } from "@tickethub/shared";
import { db } from "../../../database/db";
import {
  auditLog,
  gateCheckinLogs,
  eventStaff,
  events,
  gates,
  orders,
  seats,
  ticketTypes,
  tickets,
  users,
} from "../../../database/schema";
import type {
  CheckInAttempt,
  MyTicketsPage,
  MyTicketsQuery,
  QrTicketRecord,
} from "../domain/ticketing.models";
import type {
  GateRepository,
  GateTransaction,
  MyTicketsReader,
  TicketQrReader,
} from "../domain/ticketing.ports";

export class DrizzleTicketQrReader implements TicketQrReader {
  async findForQr(ticketId: string): Promise<QrTicketRecord | null> {
    const [ticket] = await db
      .select({
        id: tickets.id,
        userId: tickets.userId,
        orderId: tickets.orderId,
        eventId: tickets.eventId,
        status: tickets.status,
        eventStatus: events.status,
      })
      .from(tickets)
      .innerJoin(events, eq(tickets.eventId, events.id))
      .where(eq(tickets.id, ticketId))
      .limit(1);
    return ticket ?? null;
  }
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const checkInState = {
  status: tickets.status,
  checkedInAt: tickets.checkedInAt,
  gateId: tickets.gateId,
  checkedInBy: tickets.checkedInBy,
};

class DrizzleGateTransaction implements GateTransaction {
  constructor(private readonly tx: Transaction) {}

  async lockStaff(staffId: string) {
    const [row] = await this.tx
      .select({
        fullName: users.fullName,
        status: users.status,
        role: users.role,
      })
      .from(users)
      .where(eq(users.id, staffId))
      .for("share");
    return row ?? null;
  }

  async lockAssignment(eventId: string, staffId: string) {
    const [row] = await this.tx
      .select({ gateId: eventStaff.gateId })
      .from(eventStaff)
      .where(
        and(eq(eventStaff.eventId, eventId), eq(eventStaff.userId, staffId)),
      )
      .for("share");
    return row ?? null;
  }

  async lockEvent(eventId: string) {
    const [row] = await this.tx
      .select({
        id: events.id,
        title: events.title,
        status: events.status,
        gateOpeningTime: events.gateOpeningTime,
        endTime: events.endTime,
      })
      .from(events)
      .where(eq(events.id, eventId))
      .for("share");
    return row ?? null;
  }

  async gateBelongsToEvent(gateId: string, eventId: string) {
    const [row] = await this.tx
      .select({ id: gates.id })
      .from(gates)
      .where(and(eq(gates.id, gateId), eq(gates.eventId, eventId)))
      .limit(1);
    return Boolean(row);
  }

  async findTicket(
    eventId: string,
    by: { ticketCode: string } | { ticketId: string },
  ) {
    const [row] = await this.tx
      .select({
        ...checkInState,
        id: tickets.id,
        ticketCode: tickets.ticketCode,
        orderId: tickets.orderId,
        userId: tickets.userId,
        buyerName: users.fullName,
        buyerPhone: users.phone,
        buyerEmail: users.email,
        ticketTypeName: ticketTypes.name,
        isSeated: ticketTypes.isSeated,
        zoneName: seats.zoneName,
        rowLabel: seats.rowLabel,
        seatNumber: seats.seatNumber,
      })
      .from(tickets)
      .innerJoin(users, eq(users.id, tickets.userId))
      .innerJoin(ticketTypes, eq(ticketTypes.id, tickets.ticketTypeId))
      .leftJoin(seats, eq(seats.id, tickets.seatId))
      .where(
        and(
          eq(tickets.eventId, eventId),
          "ticketCode" in by
            ? eq(tickets.ticketCode, by.ticketCode)
            : eq(tickets.id, by.ticketId),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async markCheckedIn(input: {
    ticketId: string;
    eventId: string;
    staffId: string;
    gateId: string;
    now: Date;
  }) {
    const updated = await this.tx
      .update(tickets)
      .set({
        status: TicketStatus.CHECKED_IN,
        checkedInAt: input.now,
        checkedInBy: input.staffId,
        gateId: input.gateId,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(tickets.id, input.ticketId),
          eq(tickets.eventId, input.eventId),
          eq(tickets.status, TicketStatus.SOLD),
        ),
      )
      .returning({ id: tickets.id });
    return updated.length === 1;
  }

  async findCheckInState(ticketId: string) {
    const [row] = await this.tx
      .select(checkInState)
      .from(tickets)
      .where(eq(tickets.id, ticketId))
      .limit(1);
    return row ?? null;
  }

  async recordCheckIn(attempt: CheckInAttempt, actorRole: string, now: Date) {
    await this.tx
      .insert(gateCheckinLogs)
      .values({ ...attempt, outcome: "SUCCESS", checkedInAt: now });
    await this.tx.insert(auditLog).values({
      actorId: attempt.staffId,
      actorRole,
      action:
        attempt.method === "MANUAL"
          ? "MANUAL_TICKET_CHECK_IN"
          : "QR_TICKET_CHECK_IN",
      targetType: "TICKET",
      targetId: attempt.ticketId!,
      changes: {
        eventId: attempt.eventId,
        gateId: attempt.gateId,
        staffId: attempt.staffId,
        staffName: attempt.staffName,
        reason: attempt.reason,
        checkedInAt: now.toISOString(),
        method: attempt.method,
      },
    });
  }
}

export class DrizzleGateRepository implements GateRepository {
  transaction<T>(work: (tx: GateTransaction) => Promise<T>) {
    return db.transaction((tx) => work(new DrizzleGateTransaction(tx)));
  }

  async findStaffName(staffId: string) {
    const [row] = await db
      .select({ fullName: users.fullName })
      .from(users)
      .where(eq(users.id, staffId))
      .limit(1);
    return row?.fullName ?? null;
  }

  async recordRejection(attempt: CheckInAttempt, errorCode: string) {
    await db
      .insert(gateCheckinLogs)
      .values({ ...attempt, outcome: "REJECTED", errorCode });
  }
}

export class DrizzleMyTicketsReader implements MyTicketsReader {
  async list(userId: string, query: MyTicketsQuery): Promise<MyTicketsPage> {
    const page = query.page || 1;
    const limit = query.limit || 20;

    const conditions = [eq(tickets.userId, userId)];
    if (query.eventId) conditions.push(eq(tickets.eventId, query.eventId));
    if (query.status) {
      conditions.push(eq(tickets.status, query.status));
    } else {
      conditions.push(
        inArray(tickets.status, [TicketStatus.SOLD, TicketStatus.CHECKED_IN]),
      );
    }
    const where = and(...conditions);

    const countResult = await db
      .select({ value: count() })
      .from(tickets)
      .where(where);
    const total = countResult[0]?.value ? Number(countResult[0].value) : 0;

    const rows = await db
      .select({
        ticketId: tickets.id,
        ticketCode: tickets.ticketCode,
        ticketStatus: tickets.status,
        checkedInAt: tickets.checkedInAt,
        orderId: orders.id,
        orderCode: orders.orderCode,
        orderTotalAmount: orders.totalAmount,
        orderFinalAmount: orders.finalAmount,
        eventId: events.id,
        eventTitle: events.title,
        eventBannerUrl: events.bannerUrl,
        eventStartTime: events.startTime,
        eventEndTime: events.endTime,
        eventVenueName: events.venueName,
        eventCity: events.city,
        eventStatus: events.status,
        ticketTypeId: ticketTypes.id,
        ticketTypeName: ticketTypes.name,
        ticketTypePrice: ticketTypes.price,
        isSeated: ticketTypes.isSeated,
        seatId: seats.id,
        seatZoneName: seats.zoneName,
        seatRowLabel: seats.rowLabel,
        seatNumber: seats.seatNumber,
      })
      .from(tickets)
      .innerJoin(events, eq(tickets.eventId, events.id))
      .innerJoin(orders, eq(tickets.orderId, orders.id))
      .innerJoin(ticketTypes, eq(tickets.ticketTypeId, ticketTypes.id))
      .leftJoin(seats, eq(tickets.seatId, seats.id))
      .where(where)
      .orderBy(asc(events.startTime), asc(tickets.id))
      .limit(limit)
      .offset((page - 1) * limit);

    return { total, rows };
  }
}
