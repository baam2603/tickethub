export interface HotEventSignals {
  soldLast24h: number;
  totalSold: number;
  totalCapacity: number;
  favoritesLast72h: number;
  favoritesTotal: number;
  revenueLast72hVnd: number;
  startTime: Date;
}

export interface SponsoredSlotCandidate {
  promotionId: string;
  eventId: string;
  bidPerDayVnd: number;
  isPinnedTop: boolean;
  createdAtMs: number;
}

export interface PlacedEventSlot<T> {
  event: T;
  promotionId: string | null;
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_HOURS = 24;

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/**
 * Tinh diem do hot tu nhien (0..100):
 * - 45% toc do ban ve 24h va ty le lap day
 * - 25% luot luu yeu thich (uu tien 72h gan nhat)
 * - 20% do gap rut thoi gian (su kien sap dien 1-14 ngay toi)
 * - 10% tin hieu doanh thu 72h (log-scale)
 */
export function computeHotScore(signals: HotEventSignals, now: Date): number {
  const fillRatio =
    signals.totalCapacity > 0
      ? clamp01(signals.totalSold / signals.totalCapacity)
      : 0;
  const velocityScore = clamp01(
    Math.log1p(Math.max(0, signals.soldLast24h)) / Math.log1p(120),
  );
  const salesComponent = 45 * (0.65 * velocityScore + 0.35 * fillRatio);

  const recentFavScore = clamp01(
    Math.log1p(Math.max(0, signals.favoritesLast72h)) / Math.log1p(80),
  );
  const totalFavScore = clamp01(
    Math.log1p(Math.max(0, signals.favoritesTotal)) / Math.log1p(250),
  );
  const favoriteComponent = 25 * (0.7 * recentFavScore + 0.3 * totalFavScore);

  const hoursUntil = (signals.startTime.getTime() - now.getTime()) / HOUR_MS;
  let urgencyFactor = 0.05;
  if (hoursUntil <= 0) {
    urgencyFactor = 0.4;
  } else if (hoursUntil <= 14 * DAY_HOURS) {
    urgencyFactor = 1 - 0.5 * (hoursUntil / (14 * DAY_HOURS));
  } else if (hoursUntil <= 45 * DAY_HOURS) {
    urgencyFactor =
      0.5 * (1 - (hoursUntil - 14 * DAY_HOURS) / (31 * DAY_HOURS));
  }
  const urgencyComponent = 20 * clamp01(urgencyFactor);

  const revMillions = Math.max(0, signals.revenueLast72hVnd) / 1_000_000;
  const revenueComponent =
    10 * clamp01(Math.log1p(revMillions) / Math.log1p(500));

  const total =
    salesComponent + favoriteComponent + urgencyComponent + revenueComponent;
  return Math.round(Math.min(100, Math.max(0, total)) * 10) / 10;
}

/** Bo sinh so gia ngau nhien Mulberry32 cho Share-of-Voice co the kiem thu xac dinh. */
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Chon toi da `maxSponsored` su kien tai tro theo gia thau va khoa #1,
 * xoay vong theo trong so `bidPerDayVnd^1.5` neu co nhieu hon `maxSponsored`
 * chien dich, sau do lap day phan con lai bang su kien co `hotScore` cao nhat.
 */
export function selectPlacementSlots<T extends { id: string }>(params: {
  events: readonly T[];
  hotScoreById: ReadonlyMap<string, number>;
  sponsored: readonly SponsoredSlotCandidate[];
  maxTotal: number;
  maxSponsored: number;
  seed: number;
}): PlacedEventSlot<T>[] {
  const eventById = new Map(params.events.map((e) => [e.id, e]));

  // Moi su kien chi giu mot chien dich uu tien cao nhat tai mot vi tri.
  const bestByEvent = new Map<string, SponsoredSlotCandidate>();
  for (const item of params.sponsored) {
    if (!eventById.has(item.eventId)) continue;
    const prev = bestByEvent.get(item.eventId);
    if (
      !prev ||
      (item.isPinnedTop && !prev.isPinnedTop) ||
      (item.isPinnedTop === prev.isPinnedTop &&
        item.bidPerDayVnd > prev.bidPerDayVnd)
    ) {
      bestByEvent.set(item.eventId, item);
    }
  }

  const orderedSponsored = [...bestByEvent.values()].sort((a, b) => {
    if (a.isPinnedTop !== b.isPinnedTop) return a.isPinnedTop ? -1 : 1;
    if (b.bidPerDayVnd !== a.bidPerDayVnd) {
      return b.bidPerDayVnd - a.bidPerDayVnd;
    }
    return a.createdAtMs - b.createdAtMs;
  });

  let pickedSponsored: SponsoredSlotCandidate[];
  if (orderedSponsored.length <= params.maxSponsored) {
    pickedSponsored = orderedSponsored;
  } else {
    const pinned = orderedSponsored
      .filter((c) => c.isPinnedTop)
      .slice(0, params.maxSponsored);
    const pool = orderedSponsored.filter(
      (c) => !pinned.some((p) => p.promotionId === c.promotionId),
    );
    const remainingSlots = params.maxSponsored - pinned.length;
    const rand = createSeededRandom(params.seed);
    const chosen: SponsoredSlotCandidate[] = [];

    for (let i = 0; i < remainingSlots && pool.length > 0; i++) {
      const totalWeight = pool.reduce(
        (sum, c) => sum + Math.pow(Math.max(1, c.bidPerDayVnd), 1.5),
        0,
      );
      let cursor = rand() * totalWeight;
      let pickedIdx = 0;
      for (let j = 0; j < pool.length; j++) {
        cursor -= Math.pow(Math.max(1, pool[j]!.bidPerDayVnd), 1.5);
        if (cursor <= 0) {
          pickedIdx = j;
          break;
        }
      }
      chosen.push(pool.splice(pickedIdx, 1)[0]!);
    }

    pickedSponsored = [...pinned, ...chosen].sort((a, b) => {
      if (a.isPinnedTop !== b.isPinnedTop) return a.isPinnedTop ? -1 : 1;
      if (b.bidPerDayVnd !== a.bidPerDayVnd) {
        return b.bidPerDayVnd - a.bidPerDayVnd;
      }
      return a.createdAtMs - b.createdAtMs;
    });
  }

  const selectedIds = new Set<string>();
  const result: PlacedEventSlot<T>[] = [];

  for (const promo of pickedSponsored) {
    const event = eventById.get(promo.eventId);
    if (!event) continue;
    selectedIds.add(event.id);
    result.push({ event, promotionId: promo.promotionId });
  }

  const organicPool = params.events
    .filter((e) => !selectedIds.has(e.id))
    .sort((a, b) => {
      const scoreDiff =
        (params.hotScoreById.get(b.id) ?? 0) -
        (params.hotScoreById.get(a.id) ?? 0);
      if (scoreDiff !== 0) return scoreDiff;
      return 0;
    });

  for (const event of organicPool) {
    if (result.length >= params.maxTotal) break;
    selectedIds.add(event.id);
    result.push({ event, promotionId: null });
  }

  return result;
}
