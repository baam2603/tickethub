import { PromotionPlacement, PromotionStatus } from "@tickethub/shared";
import {
  computeHotScore,
  selectPlacementSlots,
  type HotEventSignals,
  type SponsoredSlotCandidate,
} from "../domain/hot-ranking";
import { withSeatAvailability } from "../domain/event-rules";
import type { EventWithTicketTypes } from "../domain/event.models";
import type {
  EventReadRepository,
  EventRepository,
  ReadCache,
} from "../domain/event.ports";
import type {
  EventHotSignalsRepository,
  EventPromotionRecord,
  PromotionRepository,
} from "../domain/promotion.ports";

export const HOT_SIGNALS_CACHE_KEY = "events:hot-signals:v1";
const HOT_SIGNALS_TTL_SECONDS = 300;
const HOT_BADGE_MIN_SCORE = 35;
const MAX_SPOTLIGHT_TOTAL = 5;
const MAX_SPOTLIGHT_SPONSORED = 2;
const MAX_FEATURED_TOTAL = 4;
const MAX_FEATURED_SPONSORED = 2;

export interface DiscoveryEventItem extends EventWithTicketTypes {
  hotScore: number;
  isHot: boolean;
  spotlightPromotionId: string | null;
  featuredPromotionId: string | null;
}

export interface HomepageDiscoveryData {
  spotlight: DiscoveryEventItem[];
  featured: DiscoveryEventItem[];
  items: DiscoveryEventItem[];
}

function toSponsoredCandidates(
  records: readonly EventPromotionRecord[],
): SponsoredSlotCandidate[] {
  return records
    .filter((r) => r.status === PromotionStatus.ACTIVE)
    .map((r) => ({
      promotionId: r.id,
      eventId: r.eventId,
      bidPerDayVnd: r.bidPerDayVnd,
      isPinnedTop: r.isPinnedTop,
      createdAtMs: r.createdAt.getTime(),
    }));
}

export class EventDiscoveryService {
  constructor(
    private readonly events: EventRepository,
    private readonly reader: EventReadRepository,
    private readonly hotSignals: EventHotSignalsRepository,
    private readonly promotions: PromotionRepository,
    private readonly cache: ReadCache,
  ) {}

  async invalidateHotCache(): Promise<void> {
    await this.cache.del(HOT_SIGNALS_CACHE_KEY);
  }

  async getDiscovery(options?: {
    now?: Date;
    seed?: number;
  }): Promise<HomepageDiscoveryData> {
    const now = options?.now ?? new Date();
    const seed = options?.seed ?? Math.floor(now.getTime() / 10_000);

    await this.promotions.syncLifecycleStates(now);

    const rawEvents = await this.events.listPublished(50);
    if (rawEvents.length === 0) {
      return { spotlight: [], featured: [], items: [] };
    }

    const eventIds = rawEvents.map((e) => e.id);
    const [seatCounts, spotlightPromos, featuredPromos, signalsById] =
      await Promise.all([
        this.reader.countSeatsByStatus(eventIds),
        this.promotions.findOverlappingActiveOrScheduled(
          PromotionPlacement.SPOTLIGHT_HERO,
          now,
          now,
        ),
        this.promotions.findOverlappingActiveOrScheduled(
          PromotionPlacement.HOMEPAGE_FEATURED,
          now,
          now,
        ),
        this.loadSignals(rawEvents, now),
      ]);

    const normalizedEvents = rawEvents.map((ev) =>
      withSeatAvailability(ev, seatCounts),
    );

    const hotScoreById = new Map<string, number>();
    for (const ev of normalizedEvents) {
      const startTime =
        ev.startTime instanceof Date
          ? ev.startTime
          : new Date(String(ev.startTime));
      const sig = signalsById[ev.id] ?? {
        soldLast24h: 0,
        totalSold: ev.ticketTypes.reduce(
          (s, t) => s + Number(t.soldCount ?? 0),
          0,
        ),
        totalCapacity: ev.ticketTypes.reduce(
          (s, t) => s + Number(t.capacity ?? 0),
          0,
        ),
        favoritesLast72h: 0,
        favoritesTotal: 0,
        revenueLast72hVnd: 0,
        startTime,
      };
      hotScoreById.set(ev.id, computeHotScore({ ...sig, startTime }, now));
    }

    const rankedByScore = [...normalizedEvents].sort(
      (a, b) => (hotScoreById.get(b.id) ?? 0) - (hotScoreById.get(a.id) ?? 0),
    );
    const hotCap = Math.min(
      5,
      Math.max(2, Math.ceil(rankedByScore.length / 4)),
    );
    const hotIds = new Set(
      rankedByScore
        .filter((e) => (hotScoreById.get(e.id) ?? 0) >= HOT_BADGE_MIN_SCORE)
        .slice(0, hotCap)
        .map((e) => e.id),
    );

    const spotlightSlots = selectPlacementSlots({
      events: normalizedEvents,
      hotScoreById,
      sponsored: toSponsoredCandidates(spotlightPromos),
      maxTotal: MAX_SPOTLIGHT_TOTAL,
      maxSponsored: MAX_SPOTLIGHT_SPONSORED,
      seed,
    });

    const featuredSlots = selectPlacementSlots({
      events: normalizedEvents,
      hotScoreById,
      sponsored: toSponsoredCandidates(featuredPromos),
      maxTotal: MAX_FEATURED_TOTAL,
      maxSponsored: MAX_FEATURED_SPONSORED,
      seed: seed + 17,
    });

    const spotlightPromoByEvent = new Map<string, string>();
    for (const slot of spotlightSlots) {
      if (slot.promotionId) {
        spotlightPromoByEvent.set(slot.event.id, slot.promotionId);
      }
    }

    const featuredPromoByEvent = new Map<string, string>();
    for (const slot of featuredSlots) {
      if (slot.promotionId) {
        featuredPromoByEvent.set(slot.event.id, slot.promotionId);
      }
    }

    const decorate = (ev: EventWithTicketTypes): DiscoveryEventItem => ({
      ...ev,
      hotScore: hotScoreById.get(ev.id) ?? 0,
      isHot: hotIds.has(ev.id),
      spotlightPromotionId: spotlightPromoByEvent.get(ev.id) ?? null,
      featuredPromotionId: featuredPromoByEvent.get(ev.id) ?? null,
    });

    return {
      spotlight: spotlightSlots.map((s) => decorate(s.event)),
      featured: featuredSlots.map((s) => decorate(s.event)),
      items: normalizedEvents.map(decorate),
    };
  }

  private async loadSignals(
    events: readonly EventWithTicketTypes[],
    now: Date,
  ): Promise<Record<string, HotEventSignals>> {
    const cached = await this.cache.get<Record<string, HotEventSignals>>(
      HOT_SIGNALS_CACHE_KEY,
    );
    if (
      cached &&
      events.every((e) => Object.prototype.hasOwnProperty.call(cached, e.id))
    ) {
      return cached;
    }
    const fresh = await this.hotSignals.getSignalsForEvents(
      events.map((e) => e.id),
      now,
    );
    await this.cache.set(HOT_SIGNALS_CACHE_KEY, fresh, HOT_SIGNALS_TTL_SECONDS);
    return fresh;
  }
}
