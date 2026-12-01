import type Redis from "ioredis";
import { env } from "../../config/env.config";
import { EventDiscoveryService } from "./application/event-discovery.service";
import { EventFavoriteService } from "./application/event-favorite.service";
import { EventPromotionService } from "./application/event-promotion.service";
import { EventReadModel } from "./application/event-read-model";
import { OrganizerEventService } from "./application/organizer-event.service";
import { PublicEventService } from "./application/public-event.service";
import type {
  EventFavoriteRepository,
  EventReadRepository,
  EventRepository,
  OrganizerProfileLookup,
  ReadCache,
} from "./domain/event.ports";
import type {
  EventHotSignalsRepository,
  PromotionMetricsStore,
  PromotionPaymentGateway,
  PromotionRepository,
  QuoteSigner,
} from "./domain/promotion.ports";
import { DrizzleEventFavoriteRepository } from "./infrastructure/drizzle-event-favorite.repository";
import { DrizzleEventPromotionRepository } from "./infrastructure/drizzle-event-promotion.repository";
import {
  DrizzleEventReadRepository,
  DrizzleEventRepository,
  DrizzleOrganizerProfileLookup,
} from "./infrastructure/drizzle-event.repository";
import { DrizzleHotSignalsRepository } from "./infrastructure/drizzle-hot-signals.repository";
import { HmacQuoteSigner } from "./infrastructure/hmac-quote-signer";
import { RedisPromotionMetricsStore } from "./infrastructure/redis-promotion-metrics.store";
import { RedisReadCache } from "./infrastructure/redis-read-cache";
import { VnpayPromotionGateway } from "./infrastructure/vnpay-promotion.gateway";

export function createEventServices(
  redis: Redis,
  overrides: {
    events?: EventRepository;
    profiles?: OrganizerProfileLookup;
    reader?: EventReadRepository;
    favorites?: EventFavoriteRepository;
    hotSignals?: EventHotSignalsRepository;
    promotions?: PromotionRepository;
    metricsStore?: PromotionMetricsStore;
    paymentGateway?: PromotionPaymentGateway;
    quoteSigner?: QuoteSigner;
    cache?: ReadCache;
    allowPastStart?: boolean;
  } = {},
) {
  const events = overrides.events ?? new DrizzleEventRepository();
  const profiles = overrides.profiles ?? new DrizzleOrganizerProfileLookup();
  const reader = overrides.reader ?? new DrizzleEventReadRepository();
  const favorites = overrides.favorites ?? new DrizzleEventFavoriteRepository();
  const hotSignals = overrides.hotSignals ?? new DrizzleHotSignalsRepository();
  const promotions =
    overrides.promotions ?? new DrizzleEventPromotionRepository();
  const metricsStore =
    overrides.metricsStore ?? new RedisPromotionMetricsStore(redis);
  const paymentGateway =
    overrides.paymentGateway ?? new VnpayPromotionGateway();
  const quoteSigner = overrides.quoteSigner ?? new HmacQuoteSigner();
  const cache = overrides.cache ?? new RedisReadCache(redis);
  const allowPastStart = overrides.allowPastStart ?? env.NODE_ENV === "test";

  const discovery = new EventDiscoveryService(
    events,
    reader,
    hotSignals,
    promotions,
    cache,
  );

  return {
    organizer: new OrganizerEventService(events, profiles, { allowPastStart }),
    publicEvents: new PublicEventService(events, reader),
    readModel: new EventReadModel(cache, reader),
    discovery,
    favorites: new EventFavoriteService(favorites, reader, () =>
      discovery.invalidateHotCache(),
    ),
    promotions: new EventPromotionService(
      events,
      profiles,
      promotions,
      metricsStore,
      paymentGateway,
      quoteSigner,
      () => discovery.invalidateHotCache(),
    ),
  };
}

/** Chi lap rap dich vu Ban to chuc (khong can Redis), dung cho test va script. */
export function createOrganizerEventService(
  overrides: {
    events?: EventRepository;
    profiles?: OrganizerProfileLookup;
    allowPastStart?: boolean;
  } = {},
) {
  const allowPastStart = overrides.allowPastStart ?? env.NODE_ENV === "test";
  return new OrganizerEventService(
    overrides.events ?? new DrizzleEventRepository(),
    overrides.profiles ?? new DrizzleOrganizerProfileLookup(),
    { allowPastStart },
  );
}
