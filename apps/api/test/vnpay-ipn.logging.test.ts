import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { Logger } from "@nestjs/common";
import { VnpayIpnController } from "../src/contexts/payment/interface/vnpay-ipn.controller";
import type { ProcessVnpayIpnUseCase } from "../src/contexts/payment/application/process-vnpay-ipn.use-case";

const query = { vnp_TxnRef: "REF123", vnp_SecureHash: "secret-signature" };

async function logged(
  level: "warn" | "error",
  process_: () => Promise<string>,
) {
  const spy = mock.method(Logger.prototype, level, () => {});
  const before = process.env.ENABLE_VNPAY_IPN_PROCESSING;
  process.env.ENABLE_VNPAY_IPN_PROCESSING = "true";
  try {
    await new VnpayIpnController({
      process: process_,
    } as unknown as ProcessVnpayIpnUseCase).receive(query);
    return spy.mock.calls.map((call) => String(call.arguments[0])).join("\n");
  } finally {
    process.env.ENABLE_VNPAY_IPN_PROCESSING = before;
    spy.mock.restore();
  }
}

test("a failed IPN is logged with its reference and cause, without the signature", async () => {
  const text = await logged("error", async () => {
    throw new Error("deadlock detected near secret-signature");
  });
  assert.match(text, /REF123/);
  assert.match(text, /deadlock detected/);
  assert.doesNotMatch(text, /secret-signature/);
});

test("an IPN that needs review is logged with its reference", async () => {
  const text = await logged("warn", async () => "MANUAL_REVIEW");
  assert.match(text, /REF123/);
  assert.doesNotMatch(text, /secret-signature/);
});
