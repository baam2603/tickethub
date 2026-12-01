import { Module } from "@nestjs/common";
import type Redis from "ioredis";
import { REDIS_CLIENT } from "../../database/redis.module";
import { EventModule } from "../event/event.module";
import { EventReadModel } from "../event/application/event-read-model";
import { SeatStreamService } from "../event/infrastructure/seat-stream.service";
import { IdentityModule } from "../identity/identity.module";
import { BookingCommands } from "./application/booking-commands.service";
import { BookingQueries } from "./application/booking-queries.service";
import { BuyerOrderQueries } from "./application/buyer-order-queries.service";
import { BOOKING_HOLD_RATE_LIMITER } from "./domain/booking.ports";
import { RedisBookingHoldRateLimiter } from "./infrastructure/redis-booking-hold-rate-limiter";
import {
  createBookingCommands,
  createBookingQueries,
  createBuyerOrderQueries,
} from "./booking.composition";
import { BookingController } from "./interface/booking.controller";
import { BookingCleanupTask } from "./interface/booking-cleanup.task";
import { BookingHoldRateLimitGuard } from "./interface/booking-hold-rate-limit.guard";
import { BuyerOrderController } from "./interface/buyer-order.controller";

@Module({
  imports: [IdentityModule, EventModule],
  controllers: [BookingController, BuyerOrderController],
  providers: [
    {
      provide: BookingCommands,
      useFactory: (cache: EventReadModel, stream?: SeatStreamService) =>
        createBookingCommands(cache, stream),
      inject: [EventReadModel, { token: SeatStreamService, optional: true }],
    },
    { provide: BookingQueries, useFactory: () => createBookingQueries() },
    { provide: BuyerOrderQueries, useFactory: () => createBuyerOrderQueries() },
    {
      provide: BOOKING_HOLD_RATE_LIMITER,
      useFactory: (redis: Redis) => new RedisBookingHoldRateLimiter(redis),
      inject: [REDIS_CLIENT],
    },
    BookingHoldRateLimitGuard,
    BookingCleanupTask,
  ],
  exports: [BookingCommands, BookingQueries, BuyerOrderQueries],
})
export class BookingModule {}
