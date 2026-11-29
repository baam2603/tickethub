import { setTimeout as delay } from "node:timers/promises";
import { sqlClient } from "../../database/db";
import {
  flushPaymentMonitoring,
  initializePaymentMonitoring,
  paymentSignal,
} from "../../monitoring/payment-monitoring";
import { createPayoutServices } from "./payout.composition";

let stopping = false;
process.once("SIGTERM", () => {
  stopping = true;
});
process.once("SIGINT", () => {
  stopping = true;
});

async function main() {
  initializePaymentMonitoring();
  const jobs = createPayoutServices();
  let refreshed = 0;
  do {
    const once = process.argv.includes("--once");
    try {
      if (Date.now() - refreshed >= 300_000) {
        await jobs.refreshReports();
        await jobs.exportJobs.cleanup();
        refreshed = Date.now();
      }
      const approval = await jobs.approvalRetries.process();
      const exported = await jobs.exportJobs.process();
      if (once) break;
      if (!approval && !exported) await delay(1000);
    } catch (error) {
      if (once) throw error;
      paymentSignal("payout.worker.iteration_failed", "error");
      await delay(5000);
    }
  } while (!stopping);
}

main()
  .catch(() => {
    paymentSignal("payout.worker.failed", "error");
    process.exitCode = 1;
  })
  .finally(async () => {
    await flushPaymentMonitoring();
    await sqlClient.end();
  });
