export type TicketingErrorKind =
  "NOT_FOUND" | "FORBIDDEN" | "CONFLICT" | "BAD_REQUEST";

export interface PreviousCheckIn {
  checkedInAt: string | null;
  gateId: string | null;
  staffId: string | null;
}

/**
 * Loi nghiep vu cua context Ticketing. `message` la than phan hoi dang chuoi
 * "CODE: mo ta" nhu hop dong cu; `code` la phan ma on dinh.
 */
export class TicketingDomainError extends Error {
  constructor(
    readonly kind: TicketingErrorKind,
    readonly code: string,
    message: string,
    readonly details?: PreviousCheckIn,
  ) {
    super(message);
    this.name = "TicketingDomainError";
  }
}

const withText = (kind: TicketingErrorKind, code: string, text: string) =>
  new TicketingDomainError(kind, code, `${code}: ${text}`);

const plain = (kind: TicketingErrorKind, code: string) =>
  new TicketingDomainError(kind, code, code);

export const ticketingErrors = {
  ticketNotFound: () =>
    new TicketingDomainError(
      "NOT_FOUND",
      "TICKET_NOT_FOUND",
      "TICKET_NOT_FOUND",
    ),
  accessDenied: () =>
    withText(
      "FORBIDDEN",
      "ACCESS_DENIED",
      "You do not have permission to access this ticket",
    ),
  alreadyUsed: () =>
    withText("CONFLICT", "TICKET_ALREADY_USED", "Ticket has already been used"),
  alreadyCheckedIn: (previous: PreviousCheckIn) =>
    new TicketingDomainError(
      "CONFLICT",
      "TICKET_ALREADY_USED",
      "TICKET_ALREADY_USED: Vé đã được soát",
      previous,
    ),
  notActive: (status: string) =>
    withText(
      "BAD_REQUEST",
      "TICKET_NOT_ACTIVE",
      `Ticket is not active (status: ${status})`,
    ),
  notEligible: (status: string) =>
    withText(
      "BAD_REQUEST",
      "TICKET_NOT_ELIGIBLE",
      `Ticket status is ${status}`,
    ),
  eventNotActiveWithStatus: (status: string) =>
    withText(
      "BAD_REQUEST",
      "EVENT_NOT_ACTIVE",
      `Event is not published or is suspended (status: ${status})`,
    ),
  eventNotActive: () => plain("BAD_REQUEST", "EVENT_NOT_ACTIVE"),
  staffInactive: () => plain("FORBIDDEN", "STAFF_INACTIVE"),
  staffNotAssigned: () => plain("FORBIDDEN", "STAFF_NOT_ASSIGNED_TO_EVENT"),
  staffNotAssignedToGate: () =>
    plain("FORBIDDEN", "STAFF_NOT_ASSIGNED_TO_GATE"),
  invalidGate: () => plain("BAD_REQUEST", "INVALID_GATE_ID"),
  gateRequired: () => plain("BAD_REQUEST", "GATE_REQUIRED"),
  outsideCheckInWindow: () =>
    plain("BAD_REQUEST", "CHECKIN_OUTSIDE_EVENT_WINDOW"),
  checkInTicketNotFound: () => plain("NOT_FOUND", "TICKET_NOT_FOUND"),
  qrTicketMismatch: () => plain("BAD_REQUEST", "QR_TICKET_MISMATCH"),
  verificationFailed: () => plain("BAD_REQUEST", "VERIFICATION_FAILED"),
  malformedQr: (text: string) =>
    withText("BAD_REQUEST", "MALFORMED_QR_TOKEN", text),
  invalidQrSignature: (text: string) =>
    withText("BAD_REQUEST", "INVALID_QR_SIGNATURE", text),
  qrExpired: (secondsAgo: number) =>
    withText(
      "BAD_REQUEST",
      "QR_TOKEN_EXPIRED",
      `Token expired ${secondsAgo} seconds ago`,
    ),
};
