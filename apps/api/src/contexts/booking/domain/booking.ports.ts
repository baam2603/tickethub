import type {
  BookingEventRef,
  BookingOrderView,
  BookingTicketType,
  CandidateSeat,
  ExpirySweepResult,
  LockedExplicitSeat,
  NewPendingOrder,
  OrderItemDraft,
  PendingOrderForRelease,
  StandingInventory,
} from "./booking.models";

/** Thao tac ghi trong mot Database Transaction duy nhat cua luong giu cho / huy / quet het han. */
export interface BookingTransaction {
  lockEventForBooking(eventId: string): Promise<{ status: string } | null>;
  /** Khoa theo userId va kiem tra xem nguoi mua da co phien giu cho PENDING con han hay chua. */
  findActivePendingOrderForUser(
    userId: string,
    now: Date,
  ): Promise<{ id: string; orderCode: string } | null>;
  // --- Giu cho ---
  /** Khoa ghe chi dinh theo id tang dan (FOR UPDATE). */
  lockSeatsById(
    eventId: string,
    sortedIds: string[],
  ): Promise<LockedExplicitSeat[]>;
  /** Chuyen sang HELD cac ghe con trong/het han giu; tra ve id da cap nhat. */
  holdAvailableSeats(
    eventId: string,
    ids: string[],
    now: Date,
    expiresAt: Date,
  ): Promise<string[]>;
  listAvailableSeats(
    eventId: string,
    ticketTypeId: string,
    now: Date,
    excludeIds?: string[],
  ): Promise<CandidateSeat[]>;
  /** Khoa ghe duoc chon bang FOR UPDATE SKIP LOCKED, theo id tang dan. */
  lockAvailableSeatsSkipLocked(
    eventId: string,
    ids: string[],
    now: Date,
  ): Promise<CandidateSeat[]>;
  markSeatsHeld(ids: string[], now: Date, expiresAt: Date): Promise<void>;
  lockStandingTicketType(
    eventId: string,
    ticketTypeId: string,
  ): Promise<StandingInventory | null>;
  incrementHeldCount(
    ticketTypeId: string,
    qty: number,
    now: Date,
  ): Promise<void>;
  insertPendingOrder(
    order: NewPendingOrder,
  ): Promise<{ id: string; orderCode: string }>;
  assignHoldOrder(seatIds: string[], orderId: string): Promise<void>;
  insertOrderItems(orderId: string, items: OrderItemDraft[]): Promise<void>;
  enqueueOutbox(
    eventType: string,
    payload: Record<string, unknown>,
  ): Promise<void>;

  // --- Huy giu cho ---
  cancelPendingOrder(orderId: string, userId: string): Promise<boolean>;
  releaseSeatsOfOrder(orderId: string, now: Date): Promise<void>;
  decrementHeldCount(
    ticketTypeId: string,
    qty: number,
    now: Date,
  ): Promise<void>;

  // --- Quet het han ---
  sweepExpired(now: Date): Promise<ExpirySweepResult>;
  /** Xoa cung cac don giu cho tam (CANCELLED/EXPIRED) qua han va khong co giao dich thanh toan. */
  pruneStaleUnpaidHolds(olderThan: Date): Promise<number>;
}

export interface BookingUnitOfWork {
  run<T>(work: (tx: BookingTransaction) => Promise<T>): Promise<T>;
}

export interface BookingReader {
  findEvent(eventId: string): Promise<BookingEventRef | null>;
  findTicketTypes(
    eventId: string,
    ticketTypeIds: string[],
  ): Promise<BookingTicketType[]>;
  findPendingOrderForRelease(
    orderId: string,
    userId: string,
  ): Promise<PendingOrderForRelease | null>;
  findOwnedOrderDetail(
    orderId: string,
    userId: string,
  ): Promise<BookingOrderView | null>;
}

/** Thong bao sau commit cho context Event (xoa cache, phat SSE trang thai ghe). */
export interface InventoryNotifier {
  invalidateEvent(eventId: string): Promise<void>;
  seatsChanged(
    eventId: string,
    seatIds: string[],
    status: "HELD" | "AVAILABLE",
    expiresAt: string | null,
  ): Promise<void>;
}

export const BOOKING_HOLD_RATE_LIMITER = Symbol("BOOKING_HOLD_RATE_LIMITER");

export interface BookingHoldRateLimiter {
  consume(userId: string): Promise<{ allowed: boolean; retryAfterMs: number }>;
}
