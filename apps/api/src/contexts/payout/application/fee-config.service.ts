import type {
  EffectiveFeeRatesDto,
  UpdateEventFeeOverrideDto,
  UpdateOrganizerFeeOverrideDto,
  UpdatePlatformFeeSettingsDto,
} from "@tickethub/shared";
import type {
  EventFeeOverrideRow,
  FeeConfigRepository,
  FeeSettingsOverview,
  OrganizerFeeOverrideRow,
  PlatformFeeSettingsView,
} from "../domain/fee-config.ports";
import type { AuditMeta } from "../domain/payout.models";

export class FeeConfigService {
  constructor(private readonly repo: FeeConfigRepository) {}

  getAdminFeeSettings(): Promise<FeeSettingsOverview> {
    return this.repo.getAdminOverview();
  }

  getOrganizerEffectiveFeeRates(userId: string): Promise<EffectiveFeeRatesDto> {
    return this.repo.getOrganizerEffectiveRates(userId);
  }

  updateDefaultFeeSettings(
    adminId: string,
    dto: UpdatePlatformFeeSettingsDto,
    meta: AuditMeta = {},
  ): Promise<PlatformFeeSettingsView> {
    return this.repo.updateDefaultSettings(adminId, dto, meta);
  }

  updateOrganizerFeeRates(
    adminId: string,
    organizerId: string,
    dto: UpdateOrganizerFeeOverrideDto,
    meta: AuditMeta = {},
  ): Promise<OrganizerFeeOverrideRow> {
    return this.repo.updateOrganizerOverride(adminId, organizerId, dto, meta);
  }

  updateEventFeeRates(
    adminId: string,
    eventId: string,
    dto: UpdateEventFeeOverrideDto,
    meta: AuditMeta = {},
  ): Promise<EventFeeOverrideRow> {
    return this.repo.updateEventOverride(adminId, eventId, dto, meta);
  }
}
