import {
  APPROVAL_ATTEMPTS,
  ApprovalIntentSchema,
} from "../domain/approval-intent";
import type {
  SettlementAlerts,
  SettlementUnitOfWork,
} from "../domain/payout.ports";
import type { PayoutCommands } from "./payout-commands.service";

/** Duyệt lại các yêu cầu đã qua kiểm tra nhưng bị cơ sở dữ liệu rollback. */
export class ApprovalRetryProcessor {
  constructor(
    private readonly uow: SettlementUnitOfWork,
    private readonly commands: PayoutCommands,
    private readonly alerts: SettlementAlerts,
  ) {}

  /** false khi không có tác vụ đến hạn. */
  async process(): Promise<boolean> {
    const result = await this.uow.runApprovalJob(async (job, savepoint) => {
      const attempts = job.retryCount + 1;
      const parsed = ApprovalIntentSchema.safeParse(job.payload);
      const payoutId = parsed.data?.payoutId;
      try {
        if (!parsed.success) throw parsed.error;
        const intent = parsed.data;
        await savepoint((tx) =>
          this.commands.applyApproval(
            tx,
            intent.payoutId,
            intent.adminUserId,
            intent,
            { expected: intent },
          ),
        );
        return {
          status: "COMPLETED" as const,
          attempts,
          errorCode: null,
          payoutId,
        };
      } catch (error) {
        const retryable = this.uow.isConfirmedRollback(error);
        return {
          status:
            retryable && attempts < APPROVAL_ATTEMPTS
              ? ("PENDING" as const)
              : ("FAILED" as const),
          attempts,
          errorCode: retryable
            ? "PAYOUT_APPROVAL_ROLLBACK"
            : "PAYOUT_APPROVAL_REQUIRES_REVIEW",
          payoutId,
        };
      }
    });
    if (result?.status === "FAILED")
      this.alerts.approvalNeedsReview({
        jobId: result.jobId,
        ...(result.payoutId ? { payoutId: result.payoutId } : {}),
        attempts: result.attempts,
      });
    return result !== null;
  }
}
