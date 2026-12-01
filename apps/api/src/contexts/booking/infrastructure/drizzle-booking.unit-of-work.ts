import {
  and,
  asc,
  eq,
  gt,
  inArray,
  lt,
  notExists,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import { OrderStatus, OutboxStatus, SeatStatus } from "@tickethub/shared";
import { db } from "../../../database/db";
import {
  events,
  orderItems,
  orders,
  outbox,
  refunds,
  seats,
  tickets,
  ticketTypes,
  transactions,
} from "../../../database/schema";
import type {
  CandidateSeat,
  ExpirySweepResult,
  LockedExplicitSeat,
  NewPendingOrder,
  OrderItemDraft,
  StandingInventory,
} from "../domain/booking.models";
import type {
  BookingTransaction,
  BookingUnitOfWork,
} from "../domain/booking.ports";

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Ghe con trong, hoac dang giu nhung da qua han giu. */
const isTakeable = (now: Date) =>
  or(
    eq(seats.status, SeatStatus.AVAILABLE),
    and(eq(seats.status, SeatStatus.HELD), lt(seats.holdExpiresAt, now)),
  );

const releasedSeatValues = (now: Date) => ({
  status: SeatStatus.AVAILABLE,
  holdOrderId: null,
  holdExpiresAt: null,
  version: sql`${seats.version} + 1`,
  updatedAt: now,
});

const candidateColumns = {
  id: seats.id,
  zoneName: seats.zoneName,
  rowLabel: seats.rowLabel,
  seatNumber: seats.seatNumber,
  ticketTypeId: seats.ticketTypeId,
};

class DrizzleBookingTransaction implements BookingTransaction {
  constructor(private readonly tx: DbTx) {}

  async lockEventForBooking(eventId: string) {
    const [event] = await this.tx
      .select({ status: events.status })
      .from(events)
      .where(eq(events.id, eventId))
      .for("share");
    return event ?? null;
  }

  async findActivePendingOrderForUser(userId: string, now: Date) {
    // Khoa theo userId trong pham vi transaction de chan 2 request giu cho dong thoi tu cung 1 tai khoan.
    await this.tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${userId}))`,
    );
    const [existing] = await this.tx
      .select({ id: orders.id, orderCode: orders.orderCode })
      .from(orders)
      .where(
        and(
          eq(orders.userId, userId),
          eq(orders.status, OrderStatus.PENDING),
          gt(orders.expiresAt, now),
        ),
      )
      .limit(1);
    return existing ?? null;
  }

  lockSeatsById(
    eventId: string,
    sortedIds: string[],
  ): Promise<LockedExplicitSeat[]> {
    return this.tx
      .select({ ...candidateColumns, status: seats.status })
      .from(seats)
      .where(and(inArray(seats.id, sortedIds), eq(seats.eventId, eventId)))
      .orderBy(asc(seats.id))
      .for("update");
  }

  async holdAvailableSeats(
    eventId: string,
    ids: string[],
    now: Date,
    expiresAt: Date,
  ) {
    const updated = await this.tx
      .update(seats)
      .set({
        status: SeatStatus.HELD,
        holdExpiresAt: expiresAt,
        version: sql`${seats.version} + 1`,
        updatedAt: now,
      })
      .where(
        and(
          inArray(seats.id, ids),
          eq(seats.eventId, eventId),
          isTakeable(now),
        ),
      )
      .returning({ id: seats.id });
    return updated.map((s) => s.id);
  }

  listAvailableSeats(
    eventId: string,
    ticketTypeId: string,
    now: Date,
    excludeIds?: string[],
  ): Promise<CandidateSeat[]> {
    const conditions = [
      eq(seats.eventId, eventId),
      eq(seats.ticketTypeId, ticketTypeId),
      isTakeable(now),
    ];
    if (excludeIds && excludeIds.length > 0) {
      conditions.push(notInArray(seats.id, excludeIds));
    }
    return this.tx
      .select(candidateColumns)
      .from(seats)
      .where(and(...conditions))
      .orderBy(asc(seats.rowLabel), asc(seats.seatNumber))
      .limit(128);
  }

  async lockAvailableSeatsSkipLocked(
    eventId: string,
    ids: string[],
    now: Date,
  ): Promise<CandidateSeat[]> {
    await this.tx.execute(sql`SAVEPOINT sp_seat_lock`);
    const locked = await this.tx
      .select(candidateColumns)
      .from(seats)
      .where(
        and(
          inArray(seats.id, ids),
          eq(seats.eventId, eventId),
          isTakeable(now),
        ),
      )
      .orderBy(asc(seats.id))
      .for("update", { skipLocked: true });

    if (locked.length < ids.length) {
      await this.tx.execute(sql`ROLLBACK TO SAVEPOINT sp_seat_lock`);
    }
    await this.tx.execute(sql`RELEASE SAVEPOINT sp_seat_lock`);
    return locked;
  }

  async markSeatsHeld(ids: string[], now: Date, expiresAt: Date) {
    await this.tx
      .update(seats)
      .set({
        status: SeatStatus.HELD,
        holdExpiresAt: expiresAt,
        version: sql`${seats.version} + 1`,
        updatedAt: now,
      })
      .where(inArray(seats.id, ids));
  }

  async lockStandingTicketType(
    eventId: string,
    ticketTypeId: string,
  ): Promise<StandingInventory | null> {
    const [row] = await this.tx
      .select({
        id: ticketTypes.id,
        capacity: ticketTypes.capacity,
        heldCount: ticketTypes.heldCount,
        soldCount: ticketTypes.soldCount,
        isSeated: ticketTypes.isSeated,
      })
      .from(ticketTypes)
      .where(
        and(eq(ticketTypes.id, ticketTypeId), eq(ticketTypes.eventId, eventId)),
      )
      .for("update");
    return row ?? null;
  }

  async incrementHeldCount(ticketTypeId: string, qty: number, now: Date) {
    await this.tx
      .update(ticketTypes)
      .set({
        heldCount: sql`${ticketTypes.heldCount} + ${qty}`,
        updatedAt: now,
      })
      .where(eq(ticketTypes.id, ticketTypeId));
  }

  async insertPendingOrder(order: NewPendingOrder) {
    const [created] = await this.tx
      .insert(orders)
      .values({
        orderCode: order.orderCode,
        userId: order.userId,
        eventId: order.eventId,
        totalAmount: order.totalAmount,
        discountAmount: "0.00",
        finalAmount: order.totalAmount,
        status: OrderStatus.PENDING,
        expiresAt: order.expiresAt,
      })
      .returning();
    if (!created) throw new Error("Không thể tạo bản ghi đơn hàng");
    return { id: created.id, orderCode: created.orderCode };
  }

  async assignHoldOrder(seatIds: string[], orderId: string) {
    await this.tx
      .update(seats)
      .set({ holdOrderId: orderId })
      .where(inArray(seats.id, seatIds));
  }

  async insertOrderItems(orderId: string, items: OrderItemDraft[]) {
    await this.tx.insert(orderItems).values(
      items.map((i) => ({
        orderId,
        ticketTypeId: i.ticketTypeId,
        seatId: i.seatId,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        subtotal: i.subtotal,
      })),
    );
  }

  async enqueueOutbox(eventType: string, payload: Record<string, unknown>) {
    await this.tx
      .insert(outbox)
      .values({ eventType, payload, status: OutboxStatus.PENDING });
  }

  async cancelPendingOrder(orderId: string, userId: string) {
    const updated = await this.tx
      .update(orders)
      .set({ status: OrderStatus.CANCELLED, updatedAt: new Date() })
      .where(
        and(
          eq(orders.id, orderId),
          eq(orders.userId, userId),
          eq(orders.status, OrderStatus.PENDING),
        ),
      )
      .returning({ id: orders.id });
    return updated.length === 1;
  }

  async releaseSeatsOfOrder(orderId: string, now: Date) {
    await this.tx
      .update(seats)
      .set(releasedSeatValues(now))
      .where(eq(seats.holdOrderId, orderId));
  }

  async decrementHeldCount(ticketTypeId: string, qty: number, now: Date) {
    await this.tx
      .update(ticketTypes)
      .set({
        heldCount: sql`GREATEST(0, ${ticketTypes.heldCount} - ${qty})`,
        updatedAt: now,
      })
      .where(eq(ticketTypes.id, ticketTypeId));
  }

  async sweepExpired(now: Date): Promise<ExpirySweepResult> {
    const expiredOrders = await this.tx
      .select({ id: orders.id, eventId: orders.eventId })
      .from(orders)
      .where(
        and(eq(orders.status, OrderStatus.PENDING), lt(orders.expiresAt, now)),
      )
      .orderBy(asc(orders.id))
      .limit(100)
      .for("update", { skipLocked: true });

    const staleHeld = and(
      eq(seats.status, SeatStatus.HELD),
      lt(seats.holdExpiresAt, now),
    );

    const expiredOrderIds = expiredOrders.map((o) => o.id);
    const seatWhere =
      expiredOrderIds.length > 0
        ? or(inArray(seats.holdOrderId, expiredOrderIds), staleHeld)
        : staleHeld;

    const lockedSeats = await this.tx
      .select({ id: seats.id, eventId: seats.eventId })
      .from(seats)
      .where(seatWhere)
      .orderBy(asc(seats.id))
      .limit(500)
      .for("update", { skipLocked: true });

    const affectedEventIds = Array.from(
      new Set([
        ...expiredOrders.map((o) => o.eventId),
        ...lockedSeats.map((s) => s.eventId),
      ]),
    );

    const lockedSeatIds = lockedSeats.map((s) => s.id);

    if (expiredOrderIds.length === 0) {
      if (lockedSeatIds.length === 0) {
        return {
          expiredOrdersCount: 0,
          affectedEventIds,
          releasedSeatRecords: [],
        };
      }
      const releasedSeatRecords = await this.tx
        .update(seats)
        .set(releasedSeatValues(now))
        .where(inArray(seats.id, lockedSeatIds))
        .returning({ id: seats.id, eventId: seats.eventId });
      return { expiredOrdersCount: 0, affectedEventIds, releasedSeatRecords };
    }

    await this.tx
      .update(orders)
      .set({ status: OrderStatus.EXPIRED, updatedAt: now })
      .where(inArray(orders.id, expiredOrderIds));

    const releasedSeatRecords =
      lockedSeatIds.length > 0
        ? await this.tx
            .update(seats)
            .set(releasedSeatValues(now))
            .where(inArray(seats.id, lockedSeatIds))
            .returning({ id: seats.id, eventId: seats.eventId })
        : [];

    const standingItems = await this.tx
      .select({
        ticketTypeId: orderItems.ticketTypeId,
        quantity: orderItems.quantity,
      })
      .from(orderItems)
      .where(
        and(
          inArray(orderItems.orderId, expiredOrderIds),
          sql`${orderItems.seatId} IS NULL`,
        ),
      );
    for (const item of standingItems) {
      await this.decrementHeldCount(item.ticketTypeId, item.quantity, now);
    }

    return {
      expiredOrdersCount: expiredOrderIds.length,
      affectedEventIds,
      releasedSeatRecords,
    };
  }

  async pruneStaleUnpaidHolds(olderThan: Date): Promise<number> {
    // Chi xoa don giu cho tam (CANCELLED / EXPIRED) khong he co thanh toan, ve, hay hoan tien.
    const candidates = await this.tx
      .select({ id: orders.id })
      .from(orders)
      .where(
        and(
          inArray(orders.status, [OrderStatus.CANCELLED, OrderStatus.EXPIRED]),
          lt(orders.updatedAt, olderThan),
          notExists(
            this.tx
              .select({ id: transactions.id })
              .from(transactions)
              .where(eq(transactions.orderId, orders.id)),
          ),
          notExists(
            this.tx
              .select({ id: tickets.id })
              .from(tickets)
              .where(eq(tickets.orderId, orders.id)),
          ),
          notExists(
            this.tx
              .select({ id: refunds.id })
              .from(refunds)
              .where(eq(refunds.orderId, orders.id)),
          ),
        ),
      )
      .orderBy(asc(orders.updatedAt))
      .limit(100)
      .for("update", { skipLocked: true });

    const ids = candidates.map((row) => row.id);
    if (ids.length === 0) return 0;

    await this.tx.delete(orderItems).where(inArray(orderItems.orderId, ids));
    const deleted = await this.tx
      .delete(orders)
      .where(inArray(orders.id, ids))
      .returning({ id: orders.id });
    return deleted.length;
  }
}

export class DrizzleBookingUnitOfWork implements BookingUnitOfWork {
  run<T>(work: (tx: BookingTransaction) => Promise<T>): Promise<T> {
    return db.transaction((tx) => work(new DrizzleBookingTransaction(tx)));
  }
}
