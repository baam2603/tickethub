export type OperationsErrorKind =
  | "BAD_REQUEST"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "GONE"
  | "UNPROCESSABLE";

/** `message` có giá trị thì phản hồi là `{ code, message }`, không thì là mã lỗi. */
export class OperationsDomainError extends Error {
  constructor(
    readonly kind: OperationsErrorKind,
    readonly code: string,
    readonly detail?: string,
  ) {
    super(code);
    this.name = "OperationsDomainError";
  }
}

const error = (kind: OperationsErrorKind, code: string, detail?: string) =>
  new OperationsDomainError(kind, code, detail);

export const operationsErrors = {
  verifiedOrganizerRequired: () =>
    error("FORBIDDEN", "VERIFIED_ORGANIZER_REQUIRED"),
  eventNotFound: () => error("NOT_FOUND", "EVENT_NOT_FOUND"),
  reportAccessDenied: () => error("FORBIDDEN", "REPORT_ACCESS_DENIED"),
  invalidTicketType: () =>
    error("BAD_REQUEST", "INVALID_TICKET_TYPE", "Hang ve khong thuoc su kien."),
  reportTooLarge: (maxRows: number) =>
    error(
      "UNPROCESSABLE",
      "REPORT_TOO_LARGE",
      `Thu hep khoang ngay hoac xuat nen (gioi han ${maxRows} dong hang ve/ngay).`,
    ),
  emailExists: () => error("CONFLICT", "EMAIL_ALREADY_EXISTS"),
  staffNotFound: () => error("NOT_FOUND", "STAFF_NOT_FOUND"),
  gateNotFound: () => error("NOT_FOUND", "GATE_NOT_FOUND"),
  assignmentNotFound: () => error("NOT_FOUND", "ASSIGNMENT_NOT_FOUND"),
  exportQueueLimit: () => error("CONFLICT", "EXPORT_QUEUE_LIMIT"),
  exportNotFound: () => error("NOT_FOUND", "EXPORT_NOT_FOUND"),
  exportExpired: () => error("GONE", "EXPORT_EXPIRED"),
  exportNotReady: () => error("CONFLICT", "EXPORT_NOT_READY"),
};
