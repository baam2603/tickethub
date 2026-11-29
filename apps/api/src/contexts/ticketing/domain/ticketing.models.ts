import type {
  GateLookupRequest,
  GateScanRequest,
  MyTicketsQuery,
} from "@tickethub/shared";

export type { GateLookupRequest, GateScanRequest, MyTicketsQuery };

export interface DynamicQrPayload {
  /** ticketId */
  sub: string;
  eventId: string;
  orderId: string;
  userId: string;
  nonce: string;
  iat: number;
  exp: number;
}

export interface QrSubject {
  sub: string;
  eventId: string;
  orderId: string;
  userId: string;
}

export interface SignedQr {
  token: string;
  expiresAt: Date;
  remainingSeconds: number;
}

export interface QrTicketRecord {
  id: string;
  userId: string;
  orderId: string;
  eventId: string;
  status: string;
  eventStatus: string;
}

export interface GateStaffRecord {
  fullName: string;
  status: string;
  role: string;
}

export interface GateEventRecord {
  id: string;
  title: string;
  status: string;
  gateOpeningTime: Date;
  endTime: Date;
}

export interface CheckInState {
  status: string;
  checkedInAt: Date | null;
  gateId: string | null;
  checkedInBy: string | null;
}

export interface TicketSeatFields {
  isSeated: boolean;
  zoneName: string | null;
  rowLabel: string | null;
  seatNumber: string | null;
}

export interface GateTicketRecord extends TicketSeatFields, CheckInState {
  id: string;
  ticketCode: string;
  orderId: string;
  userId: string;
  buyerName: string;
  buyerPhone: string | null;
  buyerEmail: string;
  ticketTypeName: string;
}

export type CheckInMethod = "QR" | "MANUAL";

export interface CheckInAttempt {
  eventId: string | null;
  ticketId: string | null;
  gateId: string | null;
  staffId: string;
  staffName: string | null;
  method: CheckInMethod;
  reason: string | null;
}

export interface MyTicketRow {
  ticketId: string;
  ticketCode: string;
  ticketStatus: string;
  checkedInAt: Date | null;
  orderId: string;
  orderCode: string;
  orderTotalAmount: string;
  orderFinalAmount: string;
  eventId: string;
  eventTitle: string;
  eventBannerUrl: string | null;
  eventStartTime: Date;
  eventEndTime: Date;
  eventVenueName: string;
  eventCity: string;
  eventStatus: string;
  ticketTypeId: string;
  ticketTypeName: string;
  ticketTypePrice: string;
  isSeated: boolean;
  seatId: string | null;
  seatZoneName: string | null;
  seatRowLabel: string | null;
  seatNumber: string | null;
}

export interface MyTicketsPage {
  total: number;
  rows: MyTicketRow[];
}
