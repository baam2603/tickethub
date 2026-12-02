import type {
  EffectiveFeeRatesDto,
  UpdateEventFeeOverrideDto,
  UpdateOrganizerFeeOverrideDto,
  UpdatePlatformFeeSettingsDto,
} from "@tickethub/shared";
import type { AuditMeta } from "./payout.models";

export interface PlatformFeeSettingsView {
  id: string;
  defaultPlatformFeeRateBps: number;
  defaultGatewayFeeRateBps: number;
  updatedBy: string | null;
  updatedAt: Date;
}

export interface OrganizerFeeOverrideRow {
  organizerId: string;
  organizationName: string;
  email: string;
  status: string;
  customPlatformFeeRateBps: number | null;
  customGatewayFeeRateBps: number | null;
  effectivePlatformFeeRateBps: number;
  effectiveGatewayFeeRateBps: number;
  updatedAt: Date;
}

export interface EventFeeOverrideRow {
  eventId: string;
  title: string;
  organizationName: string;
  status: string;
  platformFeeRateBps: number;
  gatewayFeeRateBps: number;
  payoutStatus: string | null;
  updatedAt: Date;
}

export interface FeeSettingsOverview {
  settings: PlatformFeeSettingsView;
  organizers: OrganizerFeeOverrideRow[];
  events: EventFeeOverrideRow[];
}

export interface FeeConfigRepository {
  getAdminOverview(): Promise<FeeSettingsOverview>;
  getOrganizerEffectiveRates(userId: string): Promise<EffectiveFeeRatesDto>;
  updateDefaultSettings(
    adminId: string,
    dto: UpdatePlatformFeeSettingsDto,
    meta: AuditMeta,
  ): Promise<PlatformFeeSettingsView>;
  updateOrganizerOverride(
    adminId: string,
    organizerId: string,
    dto: UpdateOrganizerFeeOverrideDto,
    meta: AuditMeta,
  ): Promise<OrganizerFeeOverrideRow>;
  updateEventOverride(
    adminId: string,
    eventId: string,
    dto: UpdateEventFeeOverrideDto,
    meta: AuditMeta,
  ): Promise<EventFeeOverrideRow>;
}
