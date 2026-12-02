import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  UseGuards,
} from "@nestjs/common";
import { UserRole } from "@tickethub/shared";
import { FeeConfigService } from "../application/fee-config.service";
import {
  AuthenticatedUser,
  CurrentUser,
} from "../../identity/interface/decorators/current-user.decorator";
import { Roles } from "../../identity/interface/decorators/roles.decorator";
import { JwtAuthGuard } from "../../identity/interface/guards/jwt-auth.guard";
import { RolesGuard } from "../../identity/interface/guards/roles.guard";
import { mapPayoutErrors } from "./payout-http";

@Controller("api/v1/organizer")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ORGANIZER)
export class OrganizerFeeRatesController {
  constructor(
    @Inject(FeeConfigService) private readonly feeConfig: FeeConfigService,
  ) {}

  @Get("fee-rates")
  @HttpCode(HttpStatus.OK)
  async getEffectiveFeeRates(@CurrentUser() user: AuthenticatedUser) {
    const data = await mapPayoutErrors(() =>
      this.feeConfig.getOrganizerEffectiveFeeRates(user.userId),
    );
    return { success: true, data };
  }
}
