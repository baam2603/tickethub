import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calculatePayout,
  calculatePayoutFromBps,
  resolveEffectiveFeeRates,
} from "../src/contexts/payout/domain/payout-calculator";

describe("PayoutCalculator", () => {
  it("calculates standard payout with 5% platform fee and 1.5% gateway fee", () => {
    // grossRevenue: 100.000.000, refundDeduction: 2.000.000
    // retainedRevenue: 98.000.000
    // platformFee: 98.000.000 * 0.05 = 4.900.000
    // gatewayFee: 100.000.000 * 0.015 = 1.500.000
    // netPayout: 98.000.000 - 4.900.000 - 1.500.000 = 91.600.000
    const result = calculatePayout(100000000, 2000000);

    assert.equal(result.grossRevenue, 100000000);
    assert.equal(result.refundDeduction, 2000000);
    assert.equal(result.retainedRevenue, 98000000);
    assert.equal(result.platformFee, 4900000);
    assert.equal(result.gatewayFee, 1500000);
    assert.equal(result.netPayout, 91600000);
  });

  it("handles zero revenue properly", () => {
    const result = calculatePayout(0, 0);

    assert.equal(result.grossRevenue, 0);
    assert.equal(result.refundDeduction, 0);
    assert.equal(result.retainedRevenue, 0);
    assert.equal(result.platformFee, 0);
    assert.equal(result.gatewayFee, 0);
    assert.equal(result.netPayout, 0);
  });

  it("handles 100% refunded revenue safely without negative net payout", () => {
    const result = calculatePayout(50000000, 50000000);

    assert.equal(result.grossRevenue, 50000000);
    assert.equal(result.refundDeduction, 50000000);
    assert.equal(result.retainedRevenue, 0);
    assert.equal(result.platformFee, 0);
    assert.equal(result.gatewayFee, 750000);
    assert.equal(result.netPayout, 0);
  });

  it("rounds money figures correctly to whole VND integers", () => {
    // 33.333.333 revenue, 1.111.111 refund
    const result = calculatePayout(33333333, 1111111);

    assert.equal(Number.isInteger(result.platformFee), true);
    assert.equal(Number.isInteger(result.gatewayFee), true);
    assert.equal(Number.isInteger(result.netPayout), true);
  });

  it("calculates dynamic payout from integer basis points", () => {
    const def = calculatePayoutFromBps(100_000_000, 2_000_000);
    assert.equal(def.platformFeeRateBps, 500);
    assert.equal(def.gatewayFeeRateBps, 150);
    assert.equal(def.platformFee, 4_900_000);
    assert.equal(def.gatewayFee, 1_500_000);
    assert.equal(def.netPayout, 91_600_000);

    const custom = calculatePayoutFromBps(100_000_000, 0, 300, 100);
    assert.equal(custom.platformFee, 3_000_000);
    assert.equal(custom.gatewayFee, 1_000_000);
    assert.equal(custom.netPayout, 96_000_000);

    const freeTier = calculatePayoutFromBps(50_000_000, 0, 0, 0);
    assert.equal(freeTier.platformFee, 0);
    assert.equal(freeTier.gatewayFee, 0);
    assert.equal(freeTier.netPayout, 50_000_000);
  });

  it("resolves effective fee rates with precedence organizer custom > platform default > fallback", () => {
    const fallback = resolveEffectiveFeeRates(null, null);
    assert.deepEqual(fallback, {
      platformFeeRateBps: 500,
      gatewayFeeRateBps: 150,
      source: "PLATFORM_DEFAULT",
      defaultPlatformFeeRateBps: 500,
      defaultGatewayFeeRateBps: 150,
    });

    const platformDefault = resolveEffectiveFeeRates(
      { defaultPlatformFeeRateBps: 450, defaultGatewayFeeRateBps: 125 },
      { customPlatformFeeRateBps: null, customGatewayFeeRateBps: null },
    );
    assert.deepEqual(platformDefault, {
      platformFeeRateBps: 450,
      gatewayFeeRateBps: 125,
      source: "PLATFORM_DEFAULT",
      defaultPlatformFeeRateBps: 450,
      defaultGatewayFeeRateBps: 125,
    });

    const partialCustom = resolveEffectiveFeeRates(
      { defaultPlatformFeeRateBps: 450, defaultGatewayFeeRateBps: 125 },
      { customPlatformFeeRateBps: 300, customGatewayFeeRateBps: null },
    );
    assert.deepEqual(partialCustom, {
      platformFeeRateBps: 300,
      gatewayFeeRateBps: 125,
      source: "ORGANIZER_CUSTOM",
      defaultPlatformFeeRateBps: 450,
      defaultGatewayFeeRateBps: 125,
    });
  });
});
