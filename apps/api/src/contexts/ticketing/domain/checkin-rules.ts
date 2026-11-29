import {
  EventStatus,
  TicketStatus,
  UserRole,
  UserStatus,
} from "@tickethub/shared";
import { ticketingErrors } from "./ticketing.errors";
import type {
  CheckInState,
  GateEventRecord,
  GateStaffRecord,
  QrTicketRecord,
  TicketSeatFields,
} from "./ticketing.models";

/** Chu ve hoac ADMIN moi duoc lay ma QR (chong IDOR). */
export function assertQrIssuable(
  ticket: QrTicketRecord | null,
  userId: string,
  role: string,
): QrTicketRecord {
  if (!ticket) throw ticketingErrors.ticketNotFound();
  if (ticket.userId !== userId && role !== UserRole.ADMIN) {
    throw ticketingErrors.accessDenied();
  }
  if (ticket.status === TicketStatus.CHECKED_IN) {
    throw ticketingErrors.alreadyUsed();
  }
  if (ticket.status !== TicketStatus.SOLD) {
    throw ticketingErrors.notActive(ticket.status);
  }
  if (ticket.eventStatus !== EventStatus.PUBLISHED) {
    throw ticketingErrors.eventNotActiveWithStatus(ticket.eventStatus);
  }
  return ticket;
}

/** Nhan vien soat ve phai duoc phan cong vao su kien (ADMIN duoc bo qua). */
export function requiresStaffAssignment(staffRole: string): boolean {
  return staffRole !== UserRole.ADMIN;
}

/** Tài khoản phải còn hoạt động, đúng vai trò trong phiên và được phép soát vé. */
export function assertStaffActive(
  actor: GateStaffRecord | null,
  claimedRole: string,
): GateStaffRecord {
  if (
    !actor ||
    actor.status !== UserStatus.ACTIVE ||
    actor.role !== claimedRole ||
    (actor.role !== UserRole.GATE_STAFF && actor.role !== UserRole.ADMIN)
  )
    throw ticketingErrors.staffInactive();
  return actor;
}

/** Nhân viên được gán cổng thì chỉ được soát tại cổng đó. */
export function assignedGate(
  assignment: { gateId: string | null } | null,
  requestedGateId: string | undefined,
): string | null {
  if (!assignment) throw ticketingErrors.staffNotAssigned();
  if (
    assignment.gateId &&
    requestedGateId &&
    requestedGateId !== assignment.gateId
  )
    throw ticketingErrors.staffNotAssignedToGate();
  return assignment.gateId;
}

/** Kill Switch: su kien khong con PUBLISHED thi khong soat ve duoc. */
export function assertEventActive(
  event: GateEventRecord | null,
): GateEventRecord {
  if (!event || event.status !== EventStatus.PUBLISHED) {
    throw ticketingErrors.eventNotActive();
  }
  return event;
}

/** Chỉ soát vé từ giờ mở cổng tới giờ kết thúc sự kiện. */
export function assertCheckInWindow(
  event: Pick<GateEventRecord, "gateOpeningTime" | "endTime">,
  now: Date,
): void {
  if (now < event.gateOpeningTime || now > event.endTime)
    throw ticketingErrors.outsideCheckInWindow();
}

/** Nội dung QR đã ký phải khớp đơn và chủ vé thật. */
export function assertQrMatchesTicket(
  qr: { orderId: string; userId: string },
  ticket: { orderId: string; userId: string },
): void {
  if (ticket.orderId !== qr.orderId || ticket.userId !== qr.userId)
    throw ticketingErrors.qrTicketMismatch();
}

/**
 * Tra cứu thủ công: 4 số cuối SĐT, email đầy đủ, hoặc 4 chữ số/chữ cái cuối
 * của phần tên hộp thư (client cũ). Đuôi tên miền không được dùng.
 */
export function matchesBuyerContact(
  buyer: { phone: string | null; email: string },
  input: {
    phoneOrEmailLast4?: string | undefined;
    email?: string | undefined;
  },
): boolean {
  const email = buyer.email.toLowerCase();
  if (input.email && email === input.email.trim().toLowerCase()) return true;
  const last4 = input.phoneOrEmailLast4?.trim().toLowerCase();
  if (!last4) return false;
  if (
    /^\d{4}$/.test(last4) &&
    buyer.phone?.replace(/\D/g, "").slice(-4) === last4
  )
    return true;
  return (
    /^[a-z0-9]{4}$/.test(last4) && email.split("@")[0]!.slice(-4) === last4
  );
}

/** Vé phải còn SOLD; vé đã soát trả kèm thời điểm, cổng và nhân viên trước đó. */
export function assertAdmissible(ticket: CheckInState, manual: boolean): void {
  if (ticket.status === TicketStatus.CHECKED_IN)
    throw ticketingErrors.alreadyCheckedIn({
      checkedInAt: ticket.checkedInAt?.toISOString() ?? null,
      gateId: ticket.gateId,
      staffId: ticket.checkedInBy,
    });
  if (ticket.status !== TicketStatus.SOLD)
    throw manual
      ? ticketingErrors.notEligible(ticket.status)
      : ticketingErrors.notActive(ticket.status);
}

/** Nhan vi tri; ve dung hien "GA - Fanzone (Ve dung)", khong bao gio "N/A". */
export function seatLabelFor(
  ticket: TicketSeatFields | null | undefined,
): string {
  return ticket?.isSeated && ticket?.seatNumber
    ? `Hàng ${ticket.rowLabel || ""} - Ghế ${ticket.seatNumber}`.trim()
    : "GA - Fanzone (Vé đứng)";
}
