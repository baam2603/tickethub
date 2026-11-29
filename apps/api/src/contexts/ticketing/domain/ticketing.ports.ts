import type {
  CheckInAttempt,
  CheckInState,
  DynamicQrPayload,
  GateEventRecord,
  GateStaffRecord,
  GateTicketRecord,
  MyTicketsPage,
  MyTicketsQuery,
  QrSubject,
  QrTicketRecord,
  SignedQr,
} from "./ticketing.models";

export interface QrTokenService {
  sign(subject: QrSubject): SignedQr;
  /** Nem TicketingDomainError neu token sai dinh dang, chu ky hoac het han. */
  verify(token: string, maxSkewSeconds?: number): DynamicQrPayload;
}

export interface TicketQrReader {
  findForQr(ticketId: string): Promise<QrTicketRecord | null>;
}

export interface MyTicketsReader {
  list(userId: string, query: MyTicketsQuery): Promise<MyTicketsPage>;
}

export interface GateTransaction {
  /** Các hàm `lock...` giữ khóa chia sẻ tới hết giao dịch. */
  lockStaff(staffId: string): Promise<GateStaffRecord | null>;
  lockAssignment(
    eventId: string,
    staffId: string,
  ): Promise<{ gateId: string | null } | null>;
  lockEvent(eventId: string): Promise<GateEventRecord | null>;
  gateBelongsToEvent(gateId: string, eventId: string): Promise<boolean>;
  findTicket(
    eventId: string,
    by: { ticketCode: string } | { ticketId: string },
  ): Promise<GateTicketRecord | null>;
  /** UPDATE nguyên tử ... WHERE status = 'SOLD'; false nếu không dòng nào đổi. */
  markCheckedIn(input: {
    ticketId: string;
    eventId: string;
    staffId: string;
    gateId: string;
    now: Date;
  }): Promise<boolean>;
  findCheckInState(ticketId: string): Promise<CheckInState | null>;
  /** Ghi lịch sử soát vé và audit log trong cùng giao dịch. */
  recordCheckIn(
    attempt: CheckInAttempt,
    actorRole: string,
    now: Date,
  ): Promise<void>;
}

export interface GateRepository {
  transaction<T>(work: (tx: GateTransaction) => Promise<T>): Promise<T>;
  findStaffName(staffId: string): Promise<string | null>;
  /** Ghi lần soát bị từ chối, ngoài giao dịch đã hủy. */
  recordRejection(attempt: CheckInAttempt, errorCode: string): Promise<void>;
}
