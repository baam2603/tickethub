import { paymentSignal } from "../../../monitoring/payment-monitoring";
import type { SettlementAlerts } from "../domain/payout.ports";

export class MonitoringAlerts implements SettlementAlerts {
  approvalNeedsReview(fields: Record<string, string | number>) {
    paymentSignal("payout.approval.manual_review", "error", fields);
  }
}
