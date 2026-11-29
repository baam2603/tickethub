import { VnpayQueryGateway } from "../infrastructure/vnpay-query.gateway";
import {
  flushPaymentMonitoring,
  initializePaymentMonitoring,
  paymentSignal,
} from "../../../monitoring/payment-monitoring";
/**
 * Tien trinh nen: tieu thu outbox REFUND_REQUESTED va goi API hoan tien VNPay.
 * Can ENABLE_VNPAY_REFUND_PROCESSING=true va thong tin dang nhap VNPay that.
 */
import { readVnpayMerchantIp } from "../infrastructure/vnpay-merchant-ip";
import { env } from "../../../config/env.config";
import { sqlClient } from "../../../database/db";
import { ProcessRefundRequestsUseCase } from "../application/process-refund-requests.use-case";
import { assertRefundProcessingAllowed } from "../domain/refund-processor-guard";
import { DrizzleRefundProcessingStore } from "../infrastructure/drizzle-refund-processing.store";
import { VnpayRefundGateway } from "../infrastructure/vnpay-refund.gateway";

async function main() {
  initializePaymentMonitoring();
  assertRefundProcessingAllowed({
    ENABLE_VNPAY_REFUND_PROCESSING: process.env.ENABLE_VNPAY_REFUND_PROCESSING,
    VNPAY_TMN_CODE: env.VNPAY_TMN_CODE,
    VNPAY_HASH_SECRET: env.VNPAY_HASH_SECRET,
  });

  const endpoint = new URL(env.VNPAY_API_URL);
  if (endpoint.protocol !== "https:")
    throw new Error("VNPay refund endpoint requires HTTPS");
  const refundIp = readVnpayMerchantIp();

  const useCase = new ProcessRefundRequestsUseCase(
    new DrizzleRefundProcessingStore(),
    new VnpayRefundGateway({
      apiUrl: env.VNPAY_API_URL,
      tmnCode: env.VNPAY_TMN_CODE,
      hashSecret: env.VNPAY_HASH_SECRET,
    }),
    { ipAddress: refundIp, createBy: "tickethub-system" },
    console,
    new VnpayQueryGateway(),
  );
  const result = await useCase.run();
  console.log(
    JSON.stringify({ event: "vnpay.refund.batch_completed", ...result }),
  );
  if (result.uncertain || result.failed || result.rejected)
    paymentSignal("vnpay.refund.manual_review", "warning", {
      uncertain: result.uncertain,
      failed: result.failed,
      rejected: result.rejected,
    });
}

main()
  .catch((error: unknown) => {
    paymentSignal("vnpay.refund.worker_failed", "error", {
      error: error instanceof Error ? error.message : String(error),
    });
    process.exitCode = 1;
  })
  .finally(async () => {
    await flushPaymentMonitoring();
    await sqlClient.end();
  });
