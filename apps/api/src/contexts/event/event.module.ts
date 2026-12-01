import { Module } from "@nestjs/common";
import type Redis from "ioredis";
import { REDIS_CLIENT } from "../../database/redis.module";
import { IdentityModule } from "../identity/identity.module";
import { EventDiscoveryService } from "./application/event-discovery.service";
import { EventFavoriteService } from "./application/event-favorite.service";
import { EventPromotionService } from "./application/event-promotion.service";
import { EventReadModel } from "./application/event-read-model";
import { OrganizerEventService } from "./application/organizer-event.service";
import { PublicEventService } from "./application/public-event.service";
import { createEventServices } from "./event.composition";
import { BuyerFavoritesController } from "./interface/event-favorites.controller";
import {
  OrganizerPromotionsController,
  PublicPromotionTrackingController,
} from "./interface/event-promotions.controller";
import {
  OrganizerEventsController,
  PublicEventsController,
} from "./interface/events.controller";
import { SeatStreamService } from "./infrastructure/seat-stream.service";

const EVENT_SERVICES = Symbol("EVENT_SERVICES");
type EventServices = ReturnType<typeof createEventServices>;

@Module({
  imports: [IdentityModule],
  controllers: [
    OrganizerEventsController,
    PublicEventsController,
    BuyerFavoritesController,
    OrganizerPromotionsController,
    PublicPromotionTrackingController,
  ],
  providers: [
    {
      provide: EVENT_SERVICES,
      useFactory: (redis: Redis) => createEventServices(redis),
      inject: [REDIS_CLIENT],
    },
    {
      provide: OrganizerEventService,
      useFactory: (s: EventServices) => s.organizer,
      inject: [EVENT_SERVICES],
    },
    {
      provide: PublicEventService,
      useFactory: (s: EventServices) => s.publicEvents,
      inject: [EVENT_SERVICES],
    },
    {
      provide: EventReadModel,
      useFactory: (s: EventServices) => s.readModel,
      inject: [EVENT_SERVICES],
    },
    {
      provide: EventDiscoveryService,
      useFactory: (s: EventServices) => s.discovery,
      inject: [EVENT_SERVICES],
    },
    {
      provide: EventFavoriteService,
      useFactory: (s: EventServices) => s.favorites,
      inject: [EVENT_SERVICES],
    },
    {
      provide: EventPromotionService,
      useFactory: (s: EventServices) => s.promotions,
      inject: [EVENT_SERVICES],
    },
    SeatStreamService,
  ],
  exports: [
    EventReadModel,
    EventDiscoveryService,
    EventPromotionService,
    SeatStreamService,
  ],
})
export class EventModule {}
