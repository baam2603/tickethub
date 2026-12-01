import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from "@nestjs/common";
import { UserRole } from "@tickethub/shared";
import { z } from "zod";
import { JwtAuthGuard } from "../../identity/interface/guards/jwt-auth.guard";
import { RolesGuard } from "../../identity/interface/guards/roles.guard";
import { Roles } from "../../identity/interface/decorators/roles.decorator";
import {
  CurrentUser,
  type AuthenticatedUser,
} from "../../identity/interface/decorators/current-user.decorator";
import { EventRefundService } from "../application/event-refund.service";
import { mapDomainErrors } from "./refunds.controller";

const base = {
  version: z.number().int().min(1).max(2147483646),
  reason: z.string().trim().min(1).max(500),
};
const eventChange = z.discriminatedUnion("action", [
  z.strictObject({ ...base, action: z.literal("CANCEL") }),
  z.strictObject({
    ...base,
    action: z.literal("RESCHEDULE"),
    startTime: z.iso.datetime({ offset: true }),
    endTime: z.iso.datetime({ offset: true }),
    gateOpeningTime: z.iso.datetime({ offset: true }),
  }),
]);

@Controller("api/v1/organizer/events")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ORGANIZER, UserRole.ADMIN)
export class EventRefundsController {
  constructor(
    @Inject(EventRefundService) private readonly service: EventRefundService,
  ) {}

  @Post(":id/refund-batches")
  @HttpCode(202)
  async request(
    @Param("id", ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
  ) {
    const parsed = eventChange.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException({
        message: "INVALID_EVENT_REFUND_CHANGE",
        details: parsed.error.issues,
      });
    const data = await mapDomainErrors(() =>
      this.service.request(eventId, user, parsed.data),
    );
    return { success: true, data };
  }

  @Get(":id/refund-batches/:batchId")
  async status(
    @Param("id", ParseUUIDPipe) eventId: string,
    @Param("batchId", ParseUUIDPipe) batchId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const data = await mapDomainErrors(() =>
      this.service.status(eventId, user, batchId),
    );
    return { success: true, data };
  }

  @Post(":id/refund-batches/:batchId/recheck")
  @HttpCode(202)
  @Roles(UserRole.ADMIN)
  async recheck(
    @Param("id", ParseUUIDPipe) eventId: string,
    @Param("batchId", ParseUUIDPipe) batchId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const data = await mapDomainErrors(() =>
      this.service.recheckFailedOrders(eventId, batchId, user),
    );
    return { success: true, data };
  }
}
