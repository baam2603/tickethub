import type Redis from "ioredis";
import { env } from "../../config/env.config";
import { EventReadModel } from "./application/event-read-model";
import { OrganizerEventService } from "./application/organizer-event.service";
import { PublicEventService } from "./application/public-event.service";
import type {
  EventReadRepository,
  EventRepository,
  OrganizerProfileLookup,
  ReadCache,
} from "./domain/event.ports";
import {
  DrizzleEventReadRepository,
  DrizzleEventRepository,
  DrizzleOrganizerProfileLookup,
} from "./infrastructure/drizzle-event.repository";
import { RedisReadCache } from "./infrastructure/redis-read-cache";

export function createEventServices(
  redis: Redis,
  overrides: {
    events?: EventRepository;
    profiles?: OrganizerProfileLookup;
    reader?: EventReadRepository;
    cache?: ReadCache;
    allowPastStart?: boolean;
  } = {},
) {
  const events = overrides.events ?? new DrizzleEventRepository();
  const profiles = overrides.profiles ?? new DrizzleOrganizerProfileLookup();
  const reader = overrides.reader ?? new DrizzleEventReadRepository();
  const cache = overrides.cache ?? new RedisReadCache(redis);
  const allowPastStart = overrides.allowPastStart ?? env.NODE_ENV === "test";
  return {
    organizer: new OrganizerEventService(events, profiles, { allowPastStart }),
    publicEvents: new PublicEventService(events, reader),
    readModel: new EventReadModel(cache, reader),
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
