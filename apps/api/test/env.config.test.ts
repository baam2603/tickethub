import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";

import { EnvSchema } from "../src/config/env.config";

test("Development allows default JWT secret", () => {
  const result = EnvSchema.safeParse({
    NODE_ENV: "development",
  });

  assert.equal(result.success, true);
});

test("Production rejects default JWT secret", () => {
  const result = EnvSchema.safeParse({
    NODE_ENV: "production",
  });

  assert.equal(result.success, false);
});

test("Production rejects short JWT secret", () => {
  const result = EnvSchema.safeParse({
    NODE_ENV: "production",
    JWT_SECRET: "short-secret",
  });

  assert.equal(result.success, false);
});

test("Production accepts configured secrets", () => {
  const result = EnvSchema.safeParse({
    NODE_ENV: "production",
    JWT_SECRET: randomBytes(32).toString("hex"),
    VNPAY_TMN_CODE: "PRODTMN01",
    VNPAY_HASH_SECRET: randomBytes(16).toString("hex"),
    VNPAY_URL: "https://pay.vnpayment.vn/paymentv2/vpcpay.html",
    VNPAY_API_URL: "https://pay.vnpayment.vn/merchant_webapi/api/transaction",
    VNPAY_RETURN_URL: "https://tickethub.vn/checkout/vnpay-return",
    ED25519_PRIVATE_KEY: randomBytes(32).toString("base64"),
    DATABASE_URL: "postgresql://prod:strong_pass@db.internal:5432/tickethub",
  });

  assert.equal(result.success, true);
});

test("Production rejects default VNPAY_HASH_SECRET, ED25519_PRIVATE_KEY, and DATABASE_URL", () => {
  const base = {
    NODE_ENV: "production",
    JWT_SECRET: randomBytes(32).toString("hex"),
  };
  assert.equal(EnvSchema.safeParse(base).success, false);
});
