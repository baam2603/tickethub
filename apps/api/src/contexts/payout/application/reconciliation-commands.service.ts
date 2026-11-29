import { payoutErrors } from "../domain/payout.errors";
import type { SettlementUnitOfWork } from "../domain/payout.ports";
import { matchReconciliation } from "../domain/reconciliation-match";
import {
  assertSettlementClosed,
  DISCREPANCY_HOLD_REASON,
  ledgerHash,
  sha256,
} from "../domain/settlement-rules";
import { parseVnpayReport } from "../domain/vnpay-report";

export class ReconciliationCommands {
  constructor(private readonly uow: SettlementUnitOfWork) {}

  /** Đối soát một báo cáo VNPay; sai lệch thì mở phiếu và giữ lệnh chờ duyệt. */
  async importReport(eventId: string, csv: string) {
    const report = parseVnpayReport(csv);
    const sourceHash = sha256(csv);
    return this.uow.run(async (tx) => {
      const event = await tx.lockEvent(eventId);
      if (!event) throw payoutErrors.eventNotFound();
      assertSettlementClosed(event);
      const ledger = await tx.readLedger(eventId);
      const hash = ledgerHash(ledger);
      const previous = await tx.findReport(eventId);
      if (previous?.sourceHash === sourceHash && previous.ledgerHash === hash) {
        return {
          eventId,
          sourceHash,
          discrepancyCount: previous.discrepancyCount,
          reconciledAt: previous.reconciledAt,
          investigationId:
            previous.discrepancyCount > 0
              ? await tx.findCaseId(eventId, sourceHash, previous.reconciledAt)
              : null,
          reused: true,
        };
      }
      const items = matchReconciliation(event, ledger, report);
      const discrepancies = items.filter((item) => item.issue);
      const discrepancyCount = discrepancies.length;
      const reconciledAt = new Date();
      await tx.saveReport(eventId, {
        sourceHash,
        ledgerHash: hash,
        discrepancyCount,
        reconciledAt,
        items,
      });
      let investigationId: string | null = null;
      if (discrepancyCount) {
        investigationId = await tx.openCase(
          eventId,
          sourceHash,
          discrepancies,
          reconciledAt,
        );
        await tx.holdPendingPayout(
          eventId,
          DISCREPANCY_HOLD_REASON,
          reconciledAt,
        );
      }
      await tx.audit({
        actorRole: "SYSTEM",
        action: "IMPORT_VNPAY_RECONCILIATION",
        targetType: "EVENT",
        targetId: eventId,
        changes: {
          sourceHash,
          discrepancyCount,
          investigationId,
          previousSourceHash: previous?.sourceHash ?? null,
        },
      });
      return {
        eventId,
        sourceHash,
        discrepancyCount,
        reconciledAt,
        investigationId,
        reused: false,
      };
    });
  }

  /** Đóng mọi phiếu đang mở khi đã có báo cáo sạch đúng với sổ hiện tại. */
  resolveInvestigations(eventId: string, adminId: string, resolution: string) {
    return this.uow.run(async (tx) => {
      const event = await tx.lockEvent(eventId);
      if (!event) throw payoutErrors.eventNotFound();
      assertSettlementClosed(event);
      const hash = ledgerHash(await tx.readLedger(eventId));
      const report = await tx.findReport(eventId);
      if (report?.ledgerHash !== hash || report.discrepancyCount !== 0)
        throw payoutErrors.cleanReconciliationRequired();
      const caseIds = await tx.closeOpenCases(
        eventId,
        adminId,
        resolution,
        new Date(),
      );
      if (caseIds.length)
        await tx.audit({
          actorId: adminId,
          actorRole: "ADMIN",
          action: "RESOLVE_VNPAY_INVESTIGATIONS",
          targetType: "EVENT",
          targetId: eventId,
          changes: { caseIds, resolution, sourceHash: report.sourceHash },
        });
      return { resolvedCount: caseIds.length };
    });
  }
}
