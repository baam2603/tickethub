import { env } from "../../config/env.config";
import { isAllowedIp, parseIpAllowlist } from "../../config/ip-allowlist";
import { QueryVnpayPaymentUseCase } from "./application/query-vnpay-payment.use-case";
import type Redis from "ioredis";
import { REDIS_CLIENT, RedisModule } from "../../database/redis.module";
import { createVnpayQueryLimit } from "./infrastructure/redis-vnpay-query-limit";
import { Module } from "@nestjs/common";
import { EventModule } from "../event/event.module";
import { EventPromotionService } from "../event/application/event-promotion.service";
import { EventReadModel } from "../event/application/event-read-model";
import { SeatStreamService } from "../event/infrastructure/seat-stream.service";
import { CreateVnpayPaymentUseCase } from "./application/create-vnpay-payment.use-case";
import { PreviewVnpayIpnUseCase } from "./application/preview-vnpay-ipn.use-case";
import { ProcessVnpayIpnUseCase } from "./application/process-vnpay-ipn.use-case";
import { PaymentController } from "./interface/payment.controller";
import {
  IPN_SOURCE_POLICY,
  VnpayIpnController,
} from "./interface/vnpay-ipn.controller";
import { VnpayIpnPreviewController } from "./interface/vnpay-ipn.preview.controller";
import { createPaymentUseCases } from "./payment.composition";

const PAYMENT_USE_CASES = Symbol("PAYMENT_USE_CASES");
type PaymentUseCases = ReturnType<typeof createPaymentUseCases>;

@Module({
  imports: [EventModule, RedisModule],
  controllers: [
    PaymentController,
    VnpayIpnPreviewController,
    VnpayIpnController,
  ],
  providers: [
    {
      provide: IPN_SOURCE_POLICY,
      useFactory: () => {
        const allowlist = parseIpAllowlist(env.VNPAY_IPN_ALLOWED_CIDRS);
        return (ip: string) =>
          (!env.VNPAY_IPN_ALLOWED_CIDRS && env.NODE_ENV !== "production") ||
          isAllowedIp(allowlist, ip);
      },
    },
    {
      provide: PAYMENT_USE_CASES,
      useFactory: (
        redis: Redis,
        cache?: EventReadModel,
        stream?: SeatStreamService,
        promoService?: EventPromotionService,
      ) =>
        createPaymentUseCases(cache, stream, {
          takeQuerySlot: createVnpayQueryLimit(redis),
          promotionSettler: promoService
            ? {
                settlePromotionCallback: (input) =>
                  promoService.settleVnpayCallback(input),
              }
            : undefined,
        }),
      inject: [
        REDIS_CLIENT,
        { token: EventReadModel, optional: true },
        { token: SeatStreamService, optional: true },
        { token: EventPromotionService, optional: true },
      ],
    },
    {
      provide: CreateVnpayPaymentUseCase,
      useFactory: (u: PaymentUseCases) => u.createPayment,
      inject: [PAYMENT_USE_CASES],
    },
    {
      provide: QueryVnpayPaymentUseCase,
      useFactory: (u: PaymentUseCases) => u.queryVnpay,
      inject: [PAYMENT_USE_CASES],
    },
    {
      provide: ProcessVnpayIpnUseCase,
      useFactory: (u: PaymentUseCases) => u.processIpn,
      inject: [PAYMENT_USE_CASES],
    },
    {
      provide: PreviewVnpayIpnUseCase,
      useFactory: (u: PaymentUseCases) => u.previewIpn,
      inject: [PAYMENT_USE_CASES],
    },
  ],
})
export class PaymentModule {}
