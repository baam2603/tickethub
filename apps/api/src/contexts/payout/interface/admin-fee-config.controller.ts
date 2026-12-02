import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import {
  UpdateEventFeeOverrideSchema,
  UpdateOrganizerFeeOverrideSchema,
  UpdatePlatformFeeSettingsSchema,
  UserRole,
} from "@tickethub/shared";
import { FeeConfigService } from "../application/fee-config.service";
import {
  AuthenticatedUser,
  CurrentUser,
} from "../../identity/interface/decorators/current-user.decorator";
import { Roles } from "../../identity/interface/decorators/roles.decorator";
import { JwtAuthGuard } from "../../identity/interface/guards/jwt-auth.guard";
import { RolesGuard } from "../../identity/interface/guards/roles.guard";
import { ActiveSettlementAdminGuard } from "./active-settlement-admin.guard";
import { mapPayoutErrors } from "./payout-http";

function extractAuditMeta(req: FastifyRequest) {
  const ipAddress = req.ip || undefined;
  const userAgent =
    typeof req.headers["user-agent"] === "string"
      ? req.headers["user-agent"].slice(0, 255)
      : undefined;
  return { ipAddress, userAgent };
}

function invalidBody(message: string, details: unknown): BadRequestException {
  return new BadRequestException({
    success: false,
    error: {
      code: "INVALID_REQUEST_BODY",
      message,
      details,
      timestamp: new Date().toISOString(),
    },
  });
}

@Controller("api/v1/admin")
@UseGuards(JwtAuthGuard, RolesGuard, ActiveSettlementAdminGuard)
@Roles(UserRole.ADMIN)
export class AdminFeeConfigController {
  constructor(
    @Inject(FeeConfigService) private readonly feeConfig: FeeConfigService,
  ) {}

  @Get("fee-settings")
  @HttpCode(HttpStatus.OK)
  async getFeeSettings() {
    const data = await mapPayoutErrors(() =>
      this.feeConfig.getAdminFeeSettings(),
    );
    return { success: true, data };
  }

  @Patch("fee-settings")
  @HttpCode(HttpStatus.OK)
  async updateFeeSettings(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ) {
    const parsed = UpdatePlatformFeeSettingsSchema.safeParse(body);
    if (!parsed.success) {
      throw invalidBody(
        "Dữ liệu cập nhật biểu phí mặc định không hợp lệ",
        parsed.error.format(),
      );
    }
    const data = await mapPayoutErrors(() =>
      this.feeConfig.updateDefaultFeeSettings(
        user.userId,
        parsed.data,
        extractAuditMeta(req),
      ),
    );
    return { success: true, data };
  }

  @Patch("organizers/:organizerId/fee-rates")
  @HttpCode(HttpStatus.OK)
  async updateOrganizerFeeRates(
    @CurrentUser() user: AuthenticatedUser,
    @Param("organizerId", ParseUUIDPipe) organizerId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ) {
    const parsed = UpdateOrganizerFeeOverrideSchema.safeParse(body);
    if (!parsed.success) {
      throw invalidBody(
        "Dữ liệu cập nhật biểu phí ban tổ chức không hợp lệ",
        parsed.error.format(),
      );
    }
    const data = await mapPayoutErrors(() =>
      this.feeConfig.updateOrganizerFeeRates(
        user.userId,
        organizerId,
        parsed.data,
        extractAuditMeta(req),
      ),
    );
    return { success: true, data };
  }

  @Patch("events/:eventId/fee-rates")
  @HttpCode(HttpStatus.OK)
  async updateEventFeeRates(
    @CurrentUser() user: AuthenticatedUser,
    @Param("eventId", ParseUUIDPipe) eventId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ) {
    const parsed = UpdateEventFeeOverrideSchema.safeParse(body);
    if (!parsed.success) {
      throw invalidBody(
        "Dữ liệu cập nhật biểu phí sự kiện không hợp lệ",
        parsed.error.format(),
      );
    }
    const data = await mapPayoutErrors(() =>
      this.feeConfig.updateEventFeeRates(
        user.userId,
        eventId,
        parsed.data,
        extractAuditMeta(req),
      ),
    );
    return { success: true, data };
  }
}
