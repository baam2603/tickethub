import { setTimeout as delay } from "node:timers/promises";
import { EventStatus, PayoutStatus, UserRole } from "@tickethub/shared";
import {
  APPROVAL_ATTEMPTS,
  APPROVAL_RETRY_DELAY_MS,
  type ApprovalIntent,
  type ApprovalSnapshot,
} from "../domain/approval-intent";
import { payoutErrors } from "../domain/payout.errors";
import type { AuditMeta, Payout } from "../domain/payout.models";
import type {
  SettlementAlerts,
  SettlementEvent,
  SettlementTransaction,
  SettlementUnitOfWork,
} from "../domain/payout.ports";
import {
  assertEventEndable,
  assertSettlementClosed,
  generatedState,
  isReconciled,
  ledgerHash,
  sameAmounts,
  settlementAmounts,
} from "../domain/settlement-rules";

const APPROVED_MESSAGE = "Lệnh chi trả đã được phê duyệt thành công.";

async function lockClosedEvent(tx: SettlementTransaction, eventId: string) {
  const event = await tx.lockEvent(eventId);
  if (!event) throw payoutErrors.eventNotFound();
  assertSettlementClosed(event);
  return event;
}

/** Khóa sự kiện trước rồi mới khóa lệnh, cùng thứ tự ở mọi thao tác. */
async function lockPayout(tx: SettlementTransaction, payoutId: string) {
  const found = await tx.findPayout(payoutId);
  if (!found) throw payoutErrors.payoutNotFound();
  const event = await lockClosedEvent(tx, found.eventId);
  const payout = await tx.lockPayout(payoutId);
  if (!payout) throw payoutErrors.payoutNotFound();
  return { payout, event };
}

async function settlementState(
  tx: SettlementTransaction,
  event: SettlementEvent,
) {
  const ledger = await tx.readLedger(event.id);
  const hash = ledgerHash(ledger);
  const report = await tx.findReport(event.id);
  return {
    amounts: settlementAmounts(ledger, {
      platformFeeRateBps: event.platformFeeRateBps,
      gatewayFeeRateBps: event.gatewayFeeRateBps,
    }),
    verified: isReconciled(report, hash, await tx.hasOpenCase(event.id)),
    ledgerHash: hash,
    sourceHash: report?.sourceHash ?? null,
  };
}

/** Lệnh ghi của Quản trị viên trên sự kiện đã chốt và lệnh quyết toán. */
export class PayoutCommands {
  constructor(
    private readonly uow: SettlementUnitOfWork,
    private readonly alerts: SettlementAlerts,
  ) {}

  closeEvent(eventId: string, adminUserId: string) {
    return this.uow.run(async (tx) => {
      const event = await tx.lockEvent(eventId);
      if (!event) throw payoutErrors.eventNotFound();
      if (event.status === EventStatus.ENDED)
        return { eventId, status: event.status };
      const now = new Date();
      assertEventEndable(event, now);
      await tx.endEvent(eventId, now);
      await tx.audit({
        actorId: adminUserId,
        actorRole: UserRole.ADMIN,
        action: "END_EVENT_FOR_SETTLEMENT",
        targetType: "EVENT",
        targetId: eventId,
        changes: { previousStatus: event.status, newStatus: "ENDED" },
      });
      return { eventId, status: EventStatus.ENDED };
    });
  }

  /** Tính số liệu sự kiện và tạo mới hoặc cập nhật lệnh quyết toán. */
  generatePayout(eventId: string, adminUserId: string): Promise<Payout> {
    return this.uow.run(async (tx) => {
      const event = await lockClosedEvent(tx, eventId);
      const existing = await tx.lockPayoutByEvent(eventId);
      if (existing?.status === PayoutStatus.PAID_OUT)
        throw payoutErrors.eventPayoutAlreadyPaid();
      const { amounts, verified, sourceHash } = await settlementState(
        tx,
        event,
      );
      const state = generatedState(verified, existing);
      const saved = await tx.upsertPayout(
        event,
        { amounts, ...state },
        new Date(),
      );
      await tx.audit({
        actorId: adminUserId,
        actorRole: UserRole.ADMIN,
        action: existing ? "RECALCULATE_PAYOUT" : "GENERATE_PAYOUT",
        targetType: "PAYOUT",
        targetId: saved.id,
        changes: { ...amounts, status: state.status, sourceHash },
      });
      return saved;
    });
  }

  /** Tính lại số liệu cho lệnh đang PENDING hoặc HOLD. */
  async recalculatePayout(
    payoutId: string,
    adminUserId: string,
  ): Promise<Payout> {
    const payout = await this.uow.run((tx) => tx.findPayout(payoutId));
    if (!payout) throw payoutErrors.payoutNotFound();
    if (payout.status === PayoutStatus.PAID_OUT)
      throw payoutErrors.cannotRecalculatePaid();
    return this.generatePayout(payout.eventId, adminUserId);
  }

  /**
   * Duyệt chi. Lỗi rollback đã xác nhận được thử lại ngay; nếu đã qua bước kiểm
   * số liệu thì yêu cầu được đưa vào hàng đợi cho tiến trình nền.
   */
  async approvePayout(
    payoutId: string,
    adminUserId: string,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const meta = { ipAddress, userAgent };
    for (let attempt = 1; ; attempt++) {
      let validated: ApprovalSnapshot | undefined;
      try {
        return await this.uow.run((tx) =>
          this.applyApproval(tx, payoutId, adminUserId, meta, {
            onValidated: (snapshot) => {
              validated = snapshot;
            },
          }),
        );
      } catch (error) {
        if (!this.uow.isConfirmedRollback(error)) throw error;
        if (validated) {
          await this.enqueueApproval({
            payoutId,
            adminUserId,
            ...validated,
            ...meta,
          });
          throw payoutErrors.approvalQueued();
        }
        if (attempt === APPROVAL_ATTEMPTS) {
          this.alerts.approvalNeedsReview({ payoutId, attempts: attempt });
          throw payoutErrors.approvalRetryExhausted();
        }
        await delay(APPROVAL_RETRY_DELAY_MS * attempt);
      }
    }
  }

  /** Dùng chung cho API và tiến trình duyệt lại (`expected` là ảnh đã kiểm). */
  async applyApproval(
    tx: SettlementTransaction,
    payoutId: string,
    adminUserId: string,
    meta: AuditMeta,
    options: {
      expected?: ApprovalSnapshot;
      onValidated?: (snapshot: ApprovalSnapshot) => void;
    } = {},
  ) {
    const { expected, onValidated } = options;
    if (!(await tx.lockActiveAdmin(adminUserId)))
      throw payoutErrors.activeAdminRequired();
    const { payout, event } = await lockPayout(tx, payoutId);
    if (expected && payout.status === PayoutStatus.PAID_OUT) return payout;
    if (payout.status !== PayoutStatus.PENDING)
      throw payoutErrors.onlyPendingApprovable();
    const state = await settlementState(tx, event);
    if (!state.verified || !state.sourceHash)
      throw payoutErrors.cleanReconciliationRequired();
    const stored = {
      grossRevenue: payout.totalRevenue,
      refundDeduction: payout.refundDeduction,
      platformFee: payout.platformFee,
      gatewayFee: payout.gatewayFee,
      platformFeeRateBps: payout.platformFeeRateBps,
      gatewayFeeRateBps: payout.gatewayFeeRateBps,
      netPayout: payout.netPayout,
    };
    if (!sameAmounts(state.amounts, stored))
      throw payoutErrors.amountsChanged();
    const snapshot = {
      payoutVersion: payout.updatedAt.toISOString(),
      ledgerHash: state.ledgerHash,
      sourceHash: state.sourceHash,
    };
    if (
      expected &&
      (expected.payoutVersion !== snapshot.payoutVersion ||
        expected.ledgerHash !== snapshot.ledgerHash ||
        expected.sourceHash !== snapshot.sourceHash)
    )
      throw payoutErrors.approvalIntentStale();
    onValidated?.(snapshot);
    const now = new Date();
    const updated = await tx.updatePayout(
      payoutId,
      {
        status: PayoutStatus.PAID_OUT,
        approvedBy: adminUserId,
        paidOutAt: now,
      },
      now,
    );
    await tx.audit({
      actorId: adminUserId,
      actorRole: UserRole.ADMIN,
      action: "APPROVE_PAYOUT",
      targetType: "PAYOUT",
      targetId: payoutId,
      changes: {
        ...state.amounts,
        newStatus: PayoutStatus.PAID_OUT,
        paidOutAt: now.toISOString(),
        sourceHash: state.sourceHash,
      },
      ...meta,
    });
    return { ...updated, message: APPROVED_MESSAGE };
  }

  releasePayout(payoutId: string, reason: string, adminUserId: string) {
    return this.uow.run(async (tx) => {
      const { payout, event } = await lockPayout(tx, payoutId);
      if (payout.status !== PayoutStatus.HOLD)
        throw payoutErrors.onlyHeldReleasable();
      const state = await settlementState(tx, event);
      if (!state.verified) throw payoutErrors.cleanReconciliationRequired();
      const updated = await tx.updatePayout(
        payoutId,
        {
          amounts: state.amounts,
          status: PayoutStatus.PENDING,
          holdReason: null,
        },
        new Date(),
      );
      await tx.audit({
        actorId: adminUserId,
        actorRole: UserRole.ADMIN,
        action: "RELEASE_PAYOUT",
        targetType: "PAYOUT",
        targetId: payoutId,
        changes: {
          reason,
          previousHoldReason: payout.holdReason,
          sourceHash: state.sourceHash,
          newStatus: PayoutStatus.PENDING,
        },
      });
      return updated;
    });
  }

  /** Tạm giữ lệnh chi trả khi có khiếu nại hoặc tranh chấp. */
  holdPayout(
    payoutId: string,
    reason: string,
    adminUserId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<Payout> {
    return this.uow.run(async (tx) => {
      const { payout } = await lockPayout(tx, payoutId);
      if (payout.status === PayoutStatus.PAID_OUT)
        throw payoutErrors.cannotHoldPaid();
      const updated = await tx.updatePayout(
        payoutId,
        { status: PayoutStatus.HOLD, holdReason: reason },
        new Date(),
      );
      await tx.audit({
        actorId: adminUserId,
        actorRole: UserRole.ADMIN,
        action: "HOLD_PAYOUT",
        targetType: "PAYOUT",
        targetId: payoutId,
        changes: { newStatus: PayoutStatus.HOLD, holdReason: reason },
        ipAddress,
        userAgent,
      });
      return updated;
    });
  }

  private enqueueApproval(intent: ApprovalIntent) {
    return this.uow.run(async (tx) => {
      const { payout } = await lockPayout(tx, intent.payoutId);
      if (
        payout.status !== PayoutStatus.PENDING ||
        payout.updatedAt.toISOString() !== intent.payoutVersion
      )
        throw payoutErrors.approvalIntentStale();
      await tx.enqueueApproval(intent);
    });
  }
}
