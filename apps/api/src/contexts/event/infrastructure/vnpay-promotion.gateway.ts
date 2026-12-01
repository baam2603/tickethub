import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { env } from "../../../config/env.config";
import type { PromotionPaymentGateway } from "../domain/promotion.ports";

const VNPAY_VERSION = "2.1.0";
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

function formatVnpayDate(date: Date): string {
  const vn = new Date(date.getTime() + VN_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    String(vn.getUTCFullYear()) +
    pad(vn.getUTCMonth() + 1) +
    pad(vn.getUTCDate()) +
    pad(vn.getUTCHours()) +
    pad(vn.getUTCMinutes()) +
    pad(vn.getUTCSeconds())
  );
}

function hasValidConfig(): boolean {
  return (
    env.VNPAY_TMN_CODE.trim().length > 0 &&
    env.VNPAY_HASH_SECRET.trim().length > 0 &&
    env.VNPAY_TMN_CODE !== "TEST_TMN_CODE" &&
    env.VNPAY_HASH_SECRET !== "TEST_HASH_SECRET"
  );
}

export class VnpayPromotionGateway implements PromotionPaymentGateway {
  async createPaymentUrl(request: {
    amountVnd: number;
    transactionRef: string;
    orderInfo: string;
    ipAddress: string;
    createDate: Date;
    expireDate: Date;
  }): Promise<string> {
    if (!hasValidConfig()) {
      throw new Error("VNPay credentials not configured");
    }
    if (
      !Number.isSafeInteger(request.amountVnd) ||
      request.amountVnd <= 0 ||
      request.amountVnd * 100 >= 1_000_000_000_000
    ) {
      throw new Error("Invalid promotion payment amount");
    }
    if (!/^[A-Za-z0-9]{1,100}$/.test(request.transactionRef)) {
      throw new Error("Invalid transaction reference");
    }

    const orderInfo = request.orderInfo.trim().replace(/[^\x20-\x7E]/g, " ");
    const safeIp =
      isIP(request.ipAddress) !== 0 ? request.ipAddress : "127.0.0.1";

    const params = new URLSearchParams({
      vnp_Version: VNPAY_VERSION,
      vnp_Command: "pay",
      vnp_TmnCode: env.VNPAY_TMN_CODE,
      vnp_Locale: "vn",
      vnp_CurrCode: "VND",
      vnp_TxnRef: request.transactionRef,
      vnp_OrderInfo: orderInfo || "Thanh toan quang ba su kien",
      vnp_OrderType: "other",
      vnp_Amount: String(request.amountVnd * 100),
      vnp_ReturnUrl: env.VNPAY_RETURN_URL,
      vnp_IpAddr: safeIp,
      vnp_CreateDate: formatVnpayDate(request.createDate),
      vnp_ExpireDate: formatVnpayDate(request.expireDate),
    });

    params.sort();
    const secureHash = createHmac("sha512", env.VNPAY_HASH_SECRET)
      .update(params.toString(), "utf8")
      .digest("hex");
    params.append("vnp_SecureHash", secureHash);

    return `${env.VNPAY_URL}?${params.toString()}`;
  }
}
