import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PromotionPlacement } from "@tickethub/shared";
import {
  computeHotScore,
  selectPlacementSlots,
} from "../src/contexts/event/domain/hot-ranking";
import {
  calculateBoostDeltaVnd,
  calculateDynamicPromotionQuote,
  computeCampaignTotalVnd,
  computePromotionMetrics,
  computeShareOfVoice,
  countWeekendDaysInWindow,
} from "../src/contexts/event/domain/promotion-pricing";

describe("Hot ranking & placement selection", () => {
  const now = new Date("2026-12-01T10:00:00.000Z");

  it("scores fast-selling, well-favorited, upcoming events higher than stale ones", () => {
    const hot = computeHotScore(
      {
        soldLast24h: 85,
        totalSold: 420,
        totalCapacity: 500,
        favoritesLast72h: 50,
        favoritesTotal: 140,
        revenueLast72hVnd: 220_000_000,
        startTime: new Date("2026-12-04T12:00:00.000Z"),
      },
      now,
    );
    const cold = computeHotScore(
      {
        soldLast24h: 0,
        totalSold: 2,
        totalCapacity: 1000,
        favoritesLast72h: 0,
        favoritesTotal: 1,
        revenueLast72hVnd: 0,
        startTime: new Date("2027-06-01T12:00:00.000Z"),
      },
      now,
    );

    assert.ok(hot > 75, `expected hot > 75, got ${hot}`);
    assert.ok(cold < 10, `expected cold < 10, got ${cold}`);
    assert.ok(hot > cold);
  });

  it("caps sponsored slots at 2/5 and fills remaining slots with top organic hot events", () => {
    const events = [
      { id: "e1" },
      { id: "e2" },
      { id: "e3" },
      { id: "e4" },
      { id: "e5" },
      { id: "e6" },
    ];
    const hotScoreById = new Map([
      ["e1", 20],
      ["e2", 95],
      ["e3", 80],
      ["e4", 70],
      ["e5", 60],
      ["e6", 30],
    ]);

    const slots = selectPlacementSlots({
      events,
      hotScoreById,
      sponsored: [
        {
          promotionId: "p-low",
          eventId: "e1",
          bidPerDayVnd: 180_000,
          isPinnedTop: false,
          createdAtMs: 1,
        },
        {
          promotionId: "p-high",
          eventId: "e6",
          bidPerDayVnd: 320_000,
          isPinnedTop: false,
          createdAtMs: 2,
        },
        {
          promotionId: "p-pin",
          eventId: "e5",
          bidPerDayVnd: 280_000,
          isPinnedTop: true,
          createdAtMs: 3,
        },
      ],
      maxTotal: 5,
      maxSponsored: 2,
      seed: 42,
    });

    assert.equal(slots.length, 5);
    assert.equal(slots.filter((s) => s.promotionId !== null).length, 2);
    // Pin #1 luon giu vi tri dau tien du bid thap hon p-high
    assert.equal(slots[0]?.event.id, "e5");
    assert.equal(slots[0]?.promotionId, "p-pin");
    // 3 vi tri con lai duoc lap bang su kien hot nhat khong trung
    const organicIds = slots.slice(2).map((s) => s.event.id);
    assert.deepEqual(organicIds, ["e2", "e3", "e4"]);
  });
});

describe("Dynamic promotion pricing & priority bid auction", () => {
  it("computes baseline floor without surge on weekdays and free slots", () => {
    // Thu Hai 2026-12-07 10:00 VN -> Mon/Tue/Wed -> 0 ngay cuoi tuan
    const mondayStart = new Date("2026-12-07T03:00:00.000Z");
    assert.equal(countWeekendDaysInWindow(mondayStart, 3), 0);

    const quote = calculateDynamicPromotionQuote({
      placement: PromotionPlacement.SPOTLIGHT_HERO,
      durationDays: 3,
      startsAt: mondayStart,
      activeCompetitorBids: [],
      hasExistingPinnedTop: false,
      cityCompetingEventsCount: 2,
    });

    assert.equal(quote.basePricePerDayVnd, 180_000);
    assert.equal(quote.surgeMultiplier, 1);
    assert.equal(quote.dynamicFloorPerDayVnd, 180_000);
    assert.equal(quote.pinTopPricePerDayVnd, 290_000);
    assert.equal(quote.canPinTop, true);
  });

  it("raises floor with scarcity, weekend peak, city competition and competitive pool while capping surge at 2.2x", () => {
    // Thu Sau 2026-12-04 10:00 VN -> Fri/Sat/Sun -> 3/3 ngay cuoi tuan
    const fridayStart = new Date("2026-12-04T03:00:00.000Z");
    assert.equal(countWeekendDaysInWindow(fridayStart, 3), 3);

    const quote = calculateDynamicPromotionQuote({
      placement: PromotionPlacement.SPOTLIGHT_HERO,
      durationDays: 3,
      startsAt: fridayStart,
      activeCompetitorBids: [260_000, 340_000],
      hasExistingPinnedTop: true,
      cityCompetingEventsCount: 12,
    });

    // 1.3 * 1.2 * 1.15 = 1.794 <= 2.2
    assert.equal(quote.scarcityFactor, 1.3);
    assert.equal(quote.weekendFactor, 1.2);
    assert.equal(quote.cityCompetitionFactor, 1.15);
    assert.equal(quote.surgeMultiplier, 1.79);
    // Floor phai >= max(demandFloor ~330k, lowestActive * 1.15 ~300k) -> 330k
    assert.ok(quote.dynamicFloorPerDayVnd >= 300_000);
    assert.equal(quote.canPinTop, false);
    assert.equal(quote.highestActiveBidPerDayVnd, 340_000);
  });

  it("caps extreme surge multiplier at 2.20x max", () => {
    const fridayStart = new Date("2026-12-04T03:00:00.000Z");
    const quote = calculateDynamicPromotionQuote({
      placement: PromotionPlacement.HOMEPAGE_FEATURED,
      durationDays: 3,
      startsAt: fridayStart,
      activeCompetitorBids: [50_000],
      hasExistingPinnedTop: false,
      cityCompetingEventsCount: 99,
    });
    assert.ok(quote.surgeMultiplier <= 2.2);
  });

  it("calculates total, boost delta, Share-of-Voice, CTR and effective CPC accurately", () => {
    assert.equal(computeCampaignTotalVnd(220_000, 7), 1_540_000);

    const boost = calculateBoostDeltaVnd({
      currentBidPerDayVnd: 200_000,
      newBidPerDayVnd: 260_000,
      startsAt: new Date("2026-12-01T00:00:00.000Z"),
      endsAt: new Date("2026-12-05T00:00:00.000Z"),
      now: new Date("2026-12-02T00:00:00.000Z"),
    });
    assert.equal(boost.remainingDays, 3);
    assert.equal(boost.deltaAmountVnd, 180_000);

    const metrics = computePromotionMetrics(2000, 50, 1_000_000);
    assert.equal(metrics.ctrPercent, 2.5);
    assert.equal(metrics.effectiveCpcVnd, 20_000);

    const share = computeShareOfVoice({
      campaignId: "c1",
      placement: PromotionPlacement.SPOTLIGHT_HERO,
      activePeers: [
        { id: "c1", bidPerDayVnd: 400_000, isPinnedTop: false, createdAtMs: 1 },
        { id: "c2", bidPerDayVnd: 200_000, isPinnedTop: false, createdAtMs: 2 },
        { id: "c3", bidPerDayVnd: 200_000, isPinnedTop: false, createdAtMs: 3 },
      ],
    });
    assert.equal(share.currentRank, 1);
    assert.ok(share.estimatedSharePercent > 80);
  });
});
