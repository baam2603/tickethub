import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  GateLookupRequestSchema,
  GateScanRequestSchema,
} from "@tickethub/shared";
import {
  buildLookupPayload,
  buildScanPayload,
  describeGateError,
  extractQrToken,
  isValidEmail,
  isValidLast4,
  isValidUuid,
  parseGateErrorCode,
} from "../src/features/gate/domain/gate-rules.ts";

describe("Gate scanner domain rules (UC08)", () => {
  test("extracts token and optional ticketCode from JSON or raw QR input", () => {
    const jsonInput = JSON.stringify({
      ticketCode: "TH-1001",
      token: "eyJ.live.sig",
    });
    assert.deepEqual(extractQrToken(jsonInput), {
      qrToken: "eyJ.live.sig",
      ticketCode: "TH-1001",
    });
    assert.deepEqual(extractQrToken("  raw-qr-token  "), {
      qrToken: "raw-qr-token",
    });
    assert.deepEqual(extractQrToken("   "), { qrToken: "" });
  });

  test("extracts error code from direct code or NestJS message prefix", () => {
    assert.equal(
      parseGateErrorCode("UNKNOWN_ERROR", "QR_TOKEN_EXPIRED: expired 5s ago"),
      "QR_TOKEN_EXPIRED",
    );
    assert.equal(
      parseGateErrorCode("TICKET_ALREADY_USED", "already checked in"),
      "TICKET_ALREADY_USED",
    );
    assert.equal(
      parseGateErrorCode("UNKNOWN_ERROR", "GATE_REQUIRED"),
      "GATE_REQUIRED",
    );
  });

  test("classifies backend errors into accurate verdicts and prompts gateId when needed", () => {
    assert.equal(
      describeGateError("UNKNOWN_ERROR", "QR_TOKEN_EXPIRED: old").verdict,
      "EXPIRED",
    );
    assert.equal(
      describeGateError("TICKET_ALREADY_USED", "used").verdict,
      "DUPLICATE",
    );
    assert.equal(
      describeGateError("UNKNOWN_ERROR", "INVALID_QR_SIGNATURE: bad").verdict,
      "INVALID",
    );
    assert.equal(
      describeGateError("UNKNOWN_ERROR", "GATE_REQUIRED").needsGateId,
      true,
    );
    assert.match(
      describeGateError("UNKNOWN_ERROR", "Unauthorized", 401).headline,
      /hết hạn/i,
    );
  });

  test("validates UUID, contact info, and omits invalid optional gateId", () => {
    const validUuid = "a0000000-0000-4000-8000-000000000001";
    assert.equal(isValidUuid(validUuid), true);
    assert.equal(isValidUuid("gate-1"), false);
    assert.equal(isValidLast4("6868"), true);
    assert.equal(isValidLast4("123"), false);
    assert.equal(isValidEmail("buyer@tickethub.vn"), true);
    assert.equal(isValidEmail("invalid"), false);

    const scanWithoutGate = buildScanPayload("eyJ.tok.sig", "not-uuid");
    assert.equal("gateId" in scanWithoutGate, false);
    assert.equal(
      GateScanRequestSchema.safeParse(scanWithoutGate).success,
      true,
    );

    const scanWithGate = buildScanPayload("eyJ.tok.sig", validUuid);
    assert.equal(scanWithGate.gateId, validUuid);
    assert.equal(GateScanRequestSchema.safeParse(scanWithGate).success, true);

    const lookupLast4 = buildLookupPayload({
      eventId: validUuid,
      ticketCode: "th-abc-01",
      contact: "6868",
      reason: "Khach het pin dien thoai",
    });
    assert.equal(lookupLast4.ticketCode, "TH-ABC-01");
    assert.equal(lookupLast4.phoneOrEmailLast4, "6868");
    assert.equal(GateLookupRequestSchema.safeParse(lookupLast4).success, true);

    const lookupEmail = buildLookupPayload({
      eventId: validUuid,
      ticketCode: "TH-ABC-01",
      contact: "buyer@tickethub.vn",
      reason: "Khach vo man hinh",
      optionalGateId: validUuid,
    });
    assert.equal(lookupEmail.email, "buyer@tickethub.vn");
    assert.equal(lookupEmail.gateId, validUuid);
    assert.equal(GateLookupRequestSchema.safeParse(lookupEmail).success, true);
  });
});
