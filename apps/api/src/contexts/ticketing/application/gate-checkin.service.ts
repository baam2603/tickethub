import {
  TicketStatus,
  type GateLookupResponse,
  type GateScanResponse,
} from "@tickethub/shared";
import {
  assertAdmissible,
  assertCheckInWindow,
  assertEventActive,
  assertQrMatchesTicket,
  assertStaffActive,
  assignedGate,
  matchesBuyerContact,
  requiresStaffAssignment,
  seatLabelFor,
} from "../domain/checkin-rules";
import {
  TicketingDomainError,
  ticketingErrors,
} from "../domain/ticketing.errors";
import type {
  CheckInAttempt,
  DynamicQrPayload,
  GateLookupRequest,
  GateScanRequest,
} from "../domain/ticketing.models";
import type {
  GateRepository,
  GateTransaction,
  QrTokenService,
} from "../domain/ticketing.ports";

type CheckInInput = { eventId: string; gateId: string | undefined } & (
  | { manual: GateLookupRequest; qr?: undefined }
  | { manual?: undefined; qr: DynamicQrPayload }
);

/**
 * Soát vé tại cổng: quét QR động và tra cứu thủ công dự phòng. Mọi lần thử đều
 * được ghi lại; lần thành công ghi cùng giao dịch với việc đổi trạng thái vé.
 */
export class GateCheckInService {
  constructor(
    private readonly gate: GateRepository,
    private readonly qrTokens: QrTokenService,
  ) {}

  async scanTicket(
    staffUserId: string,
    staffRole: string,
    dto: GateScanRequest,
  ): Promise<GateScanResponse> {
    let qr: DynamicQrPayload;
    try {
      qr = this.qrTokens.verify(dto.qrToken);
    } catch (error) {
      await this.gate.recordRejection(
        {
          eventId: null,
          ticketId: null,
          gateId: null,
          staffId: staffUserId,
          staffName: await this.gate.findStaffName(staffUserId),
          method: "QR",
          reason: null,
        },
        "INVALID_QR",
      );
      throw error;
    }
    return this.checkIn(staffUserId, staffRole, {
      eventId: qr.eventId,
      gateId: dto.gateId,
      qr,
    });
  }

  async lookupTicket(
    staffUserId: string,
    staffRole: string,
    dto: GateLookupRequest,
  ): Promise<GateLookupResponse> {
    const result = await this.checkIn(staffUserId, staffRole, {
      eventId: dto.eventId,
      gateId: dto.gateId,
      manual: dto,
    });
    return { ...result, method: "MANUAL_LOOKUP" };
  }

  private async checkIn(
    staffId: string,
    staffRole: string,
    input: CheckInInput,
  ): Promise<GateScanResponse> {
    // Điền dần trong lúc kiểm tra để lần bị từ chối vẫn ghi được ngữ cảnh.
    const attempt: CheckInAttempt = {
      eventId: null,
      ticketId: null,
      gateId: null,
      staffId,
      staffName: null,
      method: input.manual ? "MANUAL" : "QR",
      reason: input.manual?.reason ?? null,
    };
    try {
      return await this.gate.transaction((tx) =>
        this.admit(tx, staffRole, input, attempt),
      );
    } catch (error) {
      await this.gate.recordRejection(
        attempt,
        error instanceof TicketingDomainError ? error.code : "CHECKIN_FAILED",
      );
      throw error;
    }
  }

  private async admit(
    tx: GateTransaction,
    staffRole: string,
    input: CheckInInput,
    attempt: CheckInAttempt,
  ): Promise<GateScanResponse> {
    const staff = await tx.lockStaff(attempt.staffId);
    attempt.staffName = staff?.fullName ?? null;
    assertStaffActive(staff, staffRole);
    const ownGate = requiresStaffAssignment(staffRole)
      ? assignedGate(
          await tx.lockAssignment(input.eventId, attempt.staffId),
          input.gateId,
        )
      : null;
    const found = await tx.lockEvent(input.eventId);
    attempt.eventId = found?.id ?? null;
    const event = assertEventActive(found);
    const gateId = input.gateId ?? ownGate;
    if (gateId && !(await tx.gateBelongsToEvent(gateId, input.eventId)))
      throw ticketingErrors.invalidGate();
    attempt.gateId = gateId;
    const now = new Date();
    assertCheckInWindow(event, now);

    const ticket = await tx.findTicket(
      input.eventId,
      input.manual
        ? { ticketCode: input.manual.ticketCode }
        : { ticketId: input.qr.sub },
    );
    if (!ticket) throw ticketingErrors.checkInTicketNotFound();
    attempt.ticketId = ticket.id;
    if (input.qr) assertQrMatchesTicket(input.qr, ticket);
    if (
      input.manual &&
      !matchesBuyerContact(
        { phone: ticket.buyerPhone, email: ticket.buyerEmail },
        input.manual,
      )
    )
      throw ticketingErrors.verificationFailed();
    assertAdmissible(ticket, Boolean(input.manual));
    if (!gateId) throw ticketingErrors.gateRequired();

    const marked = await tx.markCheckedIn({
      ticketId: ticket.id,
      eventId: input.eventId,
      staffId: attempt.staffId,
      gateId,
      now,
    });
    if (!marked) {
      // Yêu cầu khác vừa đổi trạng thái vé: báo đúng lý do hiện tại.
      const latest = await tx.findCheckInState(ticket.id);
      if (latest) assertAdmissible(latest, Boolean(input.manual));
      throw ticketingErrors.notEligible(latest?.status ?? "UNKNOWN");
    }
    await tx.recordCheckIn(attempt, staffRole, now);
    return {
      ticketId: ticket.id,
      ticketCode: ticket.ticketCode,
      status: TicketStatus.CHECKED_IN,
      eventTitle: event.title,
      ticketTypeName: ticket.ticketTypeName,
      zoneName: ticket.zoneName ?? undefined,
      seatLabel: seatLabelFor(ticket),
      isSeated: ticket.isSeated,
      buyerName: ticket.buyerName,
      checkedInAt: now.toISOString(),
      gateId,
      staffId: attempt.staffId,
    };
  }
}
