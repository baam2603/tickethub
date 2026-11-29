import { paymentSignal } from "../../../monitoring/payment-monitoring";
import {
  Controller,
  Get,
  Inject,
  Ip,
  Optional,
  NotFoundException,
  Query,
} from "@nestjs/common";

import { ProcessVnpayIpnUseCase } from "../application/process-vnpay-ipn.use-case";
import type { IpnDecision } from "../domain/ipn-decision";

export const IPN_SOURCE_POLICY = Symbol("IPN_SOURCE_POLICY");

export function toVnpayResponse(decision: IpnDecision) {
  switch (decision) {
    case "APPLY_SUCCESS":
    case "RECORD_FAILURE":
    case "LATE_RESTORED":
    case "LATE_REFUND_PENDING":
      return { RspCode: "00", Message: "Confirm Success" };

    case "ALREADY_PROCESSED":
      return { RspCode: "02", Message: "Order already confirmed" };

    case "ORDER_NOT_FOUND":
      return { RspCode: "01", Message: "Order not found" };

    case "AMOUNT_MISMATCH":
      return { RspCode: "04", Message: "Invalid amount" };

    case "INVALID_SIGNATURE":
      return { RspCode: "97", Message: "Invalid signature" };

    case "MANUAL_REVIEW":
      return { RspCode: "99", Message: "Manual review required" };
  }
}

@Controller("api/v1/payments/vnpay")
export class VnpayIpnController {
  constructor(
    @Inject(ProcessVnpayIpnUseCase)
    private readonly ipnService: ProcessVnpayIpnUseCase,
    @Optional()
    @Inject(IPN_SOURCE_POLICY)
    private readonly sourceAllowed?: (ip: string) => boolean,
  ) {}

  @Get("ipn")
  async receive(@Query() query: Record<string, unknown>, @Ip() ip: string) {
    // VNPay IPN chi duoc xu ly khi feature flag duoc bat.
    // Mac dinh tat tren tat ca moi truong.
    if (
      process.env.ENABLE_VNPAY_IPN_PROCESSING !== "true" ||
      (this.sourceAllowed && !this.sourceAllowed(ip))
    ) {
      throw new NotFoundException();
    }
    const params: Record<string, string> = {};
    for (const [key, value] of Object.entries(query)) {
      if (!key.startsWith("vnp_")) continue;

      if (typeof value !== "string") {
        return { RspCode: "99", Message: "Invalid parameters" };
      }
      params[key] = value;
    }

    // Đủ để lần ra giao dịch; chữ ký không bao giờ vào log.
    const transactionRef = params.vnp_TxnRef ?? "unknown";
    try {
      const decision = await this.ipnService.process(params);

      if (
        ["MANUAL_REVIEW", "INVALID_SIGNATURE", "AMOUNT_MISMATCH"].includes(
          decision,
        )
      )
        paymentSignal("vnpay.ipn.review_required", "warning", {
          decision,
          transactionRef,
        });
      return toVnpayResponse(decision);
    } catch (error) {
      const detail =
        error instanceof Error ? (error.stack ?? error.message) : String(error);
      paymentSignal("vnpay.ipn.processing_failed", "error", {
        transactionRef,
        error: params.vnp_SecureHash
          ? detail.replaceAll(params.vnp_SecureHash, "[redacted]")
          : detail,
      });
      return {
        RspCode: "99",
        Message: "Unknown error",
      };
    }
  }
}
