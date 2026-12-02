import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { formatBpsPercent } from "../src/shared/lib/format-vi.ts";
import {
  bpsToPercentInput,
  percentInputToBps,
  validateDefaultFeeForm,
  validateEventFeeForm,
  validateOrganizerFeeForm,
} from "../src/features/settlement/domain/fee-config.ts";

describe("Fee Configuration helpers & form validation", () => {
  test("formatBpsPercent formats Vietnamese percentage cleanly including 0%", () => {
    assert.equal(formatBpsPercent(500), "5,00%");
    assert.equal(formatBpsPercent(150), "1,50%");
    assert.equal(formatBpsPercent(350), "3,50%");
    assert.equal(formatBpsPercent(0), "0,00%");
  });

  test("bpsToPercentInput and percentInputToBps handle dot and comma decimals", () => {
    assert.equal(bpsToPercentInput(500), "5");
    assert.equal(bpsToPercentInput(150), "1.5");
    assert.equal(bpsToPercentInput(0), "0");
    assert.equal(percentInputToBps("3,5"), 350);
    assert.equal(percentInputToBps("1.25"), 125);
    assert.equal(percentInputToBps("0"), 0);
    assert.equal(percentInputToBps("   "), null);
    assert.equal(percentInputToBps("abc"), null);
  });

  test("validateDefaultFeeForm validates bounds and reason length", () => {
    const ok = validateDefaultFeeForm({
      platformPercent: "4,5",
      gatewayPercent: "1.2",
      reason: "Dieu chinh bieu phi quy 4",
    });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.deepEqual(ok.data, {
        defaultPlatformFeeRateBps: 450,
        defaultGatewayFeeRateBps: 120,
        reason: "Dieu chinh bieu phi quy 4",
      });
    }

    const overCap = validateDefaultFeeForm({
      platformPercent: "31",
      gatewayPercent: "1.5",
      reason: "Vuot gioi han 30%",
    });
    assert.equal(overCap.ok, false);

    const shortReason = validateDefaultFeeForm({
      platformPercent: "5",
      gatewayPercent: "1.5",
      reason: "abc",
    });
    assert.equal(shortReason.ok, false);
  });

  test("validateOrganizerFeeForm allows empty fields to reset to default and preserves 0%", () => {
    const resetBoth = validateOrganizerFeeForm({
      platformPercent: "",
      gatewayPercent: "",
      reason: "Dua ban to chuc ve muc mac dinh",
    });
    assert.equal(resetBoth.ok, true);
    if (resetBoth.ok) {
      assert.deepEqual(resetBoth.data, {
        customPlatformFeeRateBps: null,
        customGatewayFeeRateBps: null,
        reason: "Dua ban to chuc ve muc mac dinh",
      });
    }

    const zeroFee = validateOrganizerFeeForm({
      platformPercent: "0",
      gatewayPercent: "1,2",
      reason: "Tai tro phi nen tang 0%",
    });
    assert.equal(zeroFee.ok, true);
    if (zeroFee.ok) {
      assert.deepEqual(zeroFee.data, {
        customPlatformFeeRateBps: 0,
        customGatewayFeeRateBps: 120,
        reason: "Tai tro phi nen tang 0%",
      });
    }
  });

  test("validateEventFeeForm requires numeric values and reason", () => {
    const bad = validateEventFeeForm({
      platformPercent: "",
      gatewayPercent: "1.5",
      reason: "Thieu phi nen tang",
    });
    assert.equal(bad.ok, false);

    const good = validateEventFeeForm({
      platformPercent: "2,5",
      gatewayPercent: "0",
      reason: "Giam phi su kien thien nguyen",
    });
    assert.equal(good.ok, true);
    if (good.ok) {
      assert.deepEqual(good.data, {
        platformFeeRateBps: 250,
        gatewayFeeRateBps: 0,
        reason: "Giam phi su kien thien nguyen",
      });
    }
  });
});
