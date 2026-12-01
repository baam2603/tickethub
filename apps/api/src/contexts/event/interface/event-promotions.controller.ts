import { createHash } from "node:crypto";
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Ip,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import {
  BoostPromotionRequestSchema,
  CreatePromotionRequestSchema,
  PromotionQuoteQuerySchema,
  UserRole,
} from "@tickethub/shared";
import { z } from "zod";
import { EventPromotionService } from "../application/event-promotion.service";
import { mapEventErrors } from "./event-http";
import { JwtAuthGuard } from "../../identity/interface/guards/jwt-auth.guard";
import { RolesGuard } from "../../identity/interface/guards/roles.guard";
import { Roles } from "../../identity/interface/decorators/roles.decorator";
import {
  CurrentUser,
  type AuthenticatedUser,
} from "../../identity/interface/decorators/current-user.decorator";

const UuidOptionalSchema = z.string().uuid().optional();

function buildTrackFingerprint(ip: string, req: FastifyRequest): string {
  const ua =
    typeof req.headers["user-agent"] === "string"
      ? req.headers["user-agent"]
      : "";
  return createHash("sha256").update(`${ip}:${ua}`).digest("hex").slice(0, 24);
}

@Controller("api/v1/organizer/promotions")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ORGANIZER, UserRole.ADMIN)
export class OrganizerPromotionsController {
  constructor(
    @Inject(EventPromotionService)
    private readonly promotions: EventPromotionService,
  ) {}

  @Get("quote")
  async getQuote(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: unknown,
  ) {
    const parsed = PromotionQuoteQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new BadRequestException({
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Tham số báo giá quảng bá không hợp lệ",
          details: parsed.error.format(),
          timestamp: new Date().toISOString(),
        },
      });
    }
    const data = await mapEventErrors(() =>
      this.promotions.getQuote(user.userId, parsed.data),
    );
    return { success: true, data };
  }

  @Get()
  async listPromotions(
    @CurrentUser() user: AuthenticatedUser,
    @Query("eventId") eventId?: string,
  ) {
    const parsed = UuidOptionalSchema.safeParse(eventId || undefined);
    if (!parsed.success) {
      throw new BadRequestException({
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Mã sự kiện không hợp lệ",
          timestamp: new Date().toISOString(),
        },
      });
    }
    const items = await mapEventErrors(() =>
      this.promotions.listOrganizerPromotions(user.userId, parsed.data),
    );
    return { success: true, data: { items } };
  }

  @Get("status/:transactionRef")
  async getPaymentStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param("transactionRef") transactionRef: string,
  ) {
    const data = await mapEventErrors(() =>
      this.promotions.getPaymentStatusByRef(user.userId, transactionRef),
    );
    return { success: true, data };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createPromotion(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Ip() clientIp: string,
  ) {
    const parsed = CreatePromotionRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Dữ liệu đăng ký quảng bá không hợp lệ",
          details: parsed.error.format(),
          timestamp: new Date().toISOString(),
        },
      });
    }
    const data = await mapEventErrors(() =>
      this.promotions.createPromotion(user.userId, parsed.data, clientIp),
    );
    return { success: true, data };
  }

  @Post(":id/boost")
  @HttpCode(HttpStatus.OK)
  async boostPromotion(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) promotionId: string,
    @Body() body: unknown,
    @Ip() clientIp: string,
  ) {
    const parsed = BoostPromotionRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Giá thầu nâng cấp không hợp lệ",
          details: parsed.error.format(),
          timestamp: new Date().toISOString(),
        },
      });
    }
    const data = await mapEventErrors(() =>
      this.promotions.boostPromotion(
        user.userId,
        promotionId,
        parsed.data,
        clientIp,
      ),
    );
    return { success: true, data };
  }
}

@Controller("api/v1/promotions")
export class PublicPromotionTrackingController {
  constructor(
    @Inject(EventPromotionService)
    private readonly promotions: EventPromotionService,
  ) {}

  @Post(":id/impression")
  @HttpCode(HttpStatus.OK)
  async trackImpression(
    @Param("id", ParseUUIDPipe) promotionId: string,
    @Ip() ip: string,
    @Req() req: FastifyRequest,
  ) {
    await this.promotions.trackImpression(
      promotionId,
      buildTrackFingerprint(ip, req),
    );
    return { success: true };
  }

  @Post(":id/click")
  @HttpCode(HttpStatus.OK)
  async trackClick(
    @Param("id", ParseUUIDPipe) promotionId: string,
    @Ip() ip: string,
    @Req() req: FastifyRequest,
  ) {
    await this.promotions.trackClick(
      promotionId,
      buildTrackFingerprint(ip, req),
    );
    return { success: true };
  }
}
