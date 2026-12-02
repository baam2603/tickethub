import { and, desc, eq } from "drizzle-orm";
import {
  DEFAULT_GATEWAY_FEE_RATE_BPS,
  DEFAULT_PLATFORM_FEE_RATE_BPS,
  OrganizerStatus,
  PayoutStatus,
  UserRole,
  type EffectiveFeeRatesDto,
  type UpdateEventFeeOverrideDto,
  type UpdateOrganizerFeeOverrideDto,
  type UpdatePlatformFeeSettingsDto,
} from "@tickethub/shared";
import { db } from "../../../database/db";
import {
  auditLog,
  events,
  organizerProfiles,
  payouts,
  platformFeeSettings,
  users,
} from "../../../database/schema";
import type {
  EventFeeOverrideRow,
  FeeConfigRepository,
  FeeSettingsOverview,
  OrganizerFeeOverrideRow,
  PlatformFeeSettingsView,
} from "../domain/fee-config.ports";
import { resolveEffectiveFeeRates } from "../domain/payout-calculator";
import { payoutErrors } from "../domain/payout.errors";
import type { AuditMeta } from "../domain/payout.models";

const DEFAULT_SETTINGS_ID = "default";
const ADMIN_OVERVIEW_EVENT_LIMIT = 50;
type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function requireActiveAdmin(tx: DbTx, adminId: string): Promise<void> {
  const [admin] = await tx
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.id, adminId),
        eq(users.role, UserRole.ADMIN),
        eq(users.status, "ACTIVE"),
      ),
    )
    .for("share");
  if (!admin) throw payoutErrors.activeAdminRequired();
}

export class DrizzleFeeConfigRepository implements FeeConfigRepository {
  private async readDefaultRow(): Promise<PlatformFeeSettingsView> {
    const [row] = await db
      .select()
      .from(platformFeeSettings)
      .where(eq(platformFeeSettings.id, DEFAULT_SETTINGS_ID))
      .limit(1);
    if (row) return row;
    return {
      id: DEFAULT_SETTINGS_ID,
      defaultPlatformFeeRateBps: DEFAULT_PLATFORM_FEE_RATE_BPS,
      defaultGatewayFeeRateBps: DEFAULT_GATEWAY_FEE_RATE_BPS,
      updatedBy: null,
      updatedAt: new Date(0),
    };
  }

  async getAdminOverview(): Promise<FeeSettingsOverview> {
    const [settings, orgRows, eventRows] = await Promise.all([
      this.readDefaultRow(),
      db
        .select({
          organizerId: organizerProfiles.id,
          organizationName: organizerProfiles.organizationName,
          email: users.email,
          status: organizerProfiles.status,
          customPlatformFeeRateBps: organizerProfiles.customPlatformFeeRateBps,
          customGatewayFeeRateBps: organizerProfiles.customGatewayFeeRateBps,
          updatedAt: organizerProfiles.updatedAt,
        })
        .from(organizerProfiles)
        .innerJoin(users, eq(organizerProfiles.userId, users.id))
        .where(eq(organizerProfiles.status, OrganizerStatus.VERIFIED))
        .orderBy(desc(organizerProfiles.updatedAt)),
      db
        .select({
          eventId: events.id,
          title: events.title,
          organizationName: organizerProfiles.organizationName,
          status: events.status,
          platformFeeRateBps: events.platformFeeRateBps,
          gatewayFeeRateBps: events.gatewayFeeRateBps,
          payoutStatus: payouts.status,
          updatedAt: events.updatedAt,
        })
        .from(events)
        .innerJoin(
          organizerProfiles,
          eq(events.organizerId, organizerProfiles.id),
        )
        .leftJoin(payouts, eq(payouts.eventId, events.id))
        .orderBy(desc(events.createdAt))
        .limit(ADMIN_OVERVIEW_EVENT_LIMIT),
    ]);

    const organizers: OrganizerFeeOverrideRow[] = orgRows.map((row) => {
      const effective = resolveEffectiveFeeRates(settings, row);
      return {
        ...row,
        effectivePlatformFeeRateBps: effective.platformFeeRateBps,
        effectiveGatewayFeeRateBps: effective.gatewayFeeRateBps,
      };
    });

    return {
      settings,
      organizers,
      events: eventRows,
    };
  }

  async getOrganizerEffectiveRates(
    userId: string,
  ): Promise<EffectiveFeeRatesDto> {
    const [profile] = await db
      .select({
        id: organizerProfiles.id,
        customPlatformFeeRateBps: organizerProfiles.customPlatformFeeRateBps,
        customGatewayFeeRateBps: organizerProfiles.customGatewayFeeRateBps,
      })
      .from(organizerProfiles)
      .where(eq(organizerProfiles.userId, userId))
      .limit(1);
    if (!profile) throw payoutErrors.organizerProfileRequired();

    const settings = await this.readDefaultRow();
    return resolveEffectiveFeeRates(settings, profile);
  }

  updateDefaultSettings(
    adminId: string,
    dto: UpdatePlatformFeeSettingsDto,
    meta: AuditMeta,
  ): Promise<PlatformFeeSettingsView> {
    return db.transaction(async (tx) => {
      await requireActiveAdmin(tx, adminId);
      const [previous] = await tx
        .select()
        .from(platformFeeSettings)
        .where(eq(platformFeeSettings.id, DEFAULT_SETTINGS_ID))
        .for("update");
      const now = new Date();
      const [saved] = await tx
        .insert(platformFeeSettings)
        .values({
          id: DEFAULT_SETTINGS_ID,
          defaultPlatformFeeRateBps: dto.defaultPlatformFeeRateBps,
          defaultGatewayFeeRateBps: dto.defaultGatewayFeeRateBps,
          updatedBy: adminId,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: platformFeeSettings.id,
          set: {
            defaultPlatformFeeRateBps: dto.defaultPlatformFeeRateBps,
            defaultGatewayFeeRateBps: dto.defaultGatewayFeeRateBps,
            updatedBy: adminId,
            updatedAt: now,
          },
        })
        .returning();

      await tx.insert(auditLog).values({
        actorId: adminId,
        actorRole: UserRole.ADMIN,
        action: "UPDATE_PLATFORM_FEE_SETTINGS",
        targetType: "PLATFORM_FEE_SETTINGS",
        targetId: DEFAULT_SETTINGS_ID,
        changes: {
          oldValue: previous
            ? {
                defaultPlatformFeeRateBps: previous.defaultPlatformFeeRateBps,
                defaultGatewayFeeRateBps: previous.defaultGatewayFeeRateBps,
              }
            : null,
          newValue: {
            defaultPlatformFeeRateBps: saved!.defaultPlatformFeeRateBps,
            defaultGatewayFeeRateBps: saved!.defaultGatewayFeeRateBps,
          },
          reason: dto.reason,
        },
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      });

      return saved!;
    });
  }

  updateOrganizerOverride(
    adminId: string,
    organizerId: string,
    dto: UpdateOrganizerFeeOverrideDto,
    meta: AuditMeta,
  ): Promise<OrganizerFeeOverrideRow> {
    return db.transaction(async (tx) => {
      await requireActiveAdmin(tx, adminId);
      const [existing] = await tx
        .select()
        .from(organizerProfiles)
        .where(eq(organizerProfiles.id, organizerId))
        .for("update");
      if (!existing) throw payoutErrors.organizerNotFound();

      const now = new Date();
      const [updated] = await tx
        .update(organizerProfiles)
        .set({
          customPlatformFeeRateBps: dto.customPlatformFeeRateBps,
          customGatewayFeeRateBps: dto.customGatewayFeeRateBps,
          updatedAt: now,
        })
        .where(eq(organizerProfiles.id, organizerId))
        .returning();

      const [owner] = await tx
        .select({ email: users.email })
        .from(users)
        .where(eq(users.id, existing.userId))
        .limit(1);
      const [settings] = await tx
        .select()
        .from(platformFeeSettings)
        .where(eq(platformFeeSettings.id, DEFAULT_SETTINGS_ID))
        .limit(1);

      await tx.insert(auditLog).values({
        actorId: adminId,
        actorRole: UserRole.ADMIN,
        action: "UPDATE_ORGANIZER_FEE_RATES",
        targetType: "ORGANIZER_PROFILE",
        targetId: organizerId,
        changes: {
          oldValue: {
            customPlatformFeeRateBps: existing.customPlatformFeeRateBps,
            customGatewayFeeRateBps: existing.customGatewayFeeRateBps,
          },
          newValue: {
            customPlatformFeeRateBps: updated!.customPlatformFeeRateBps,
            customGatewayFeeRateBps: updated!.customGatewayFeeRateBps,
          },
          reason: dto.reason,
        },
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      });

      const effective = resolveEffectiveFeeRates(settings ?? null, updated!);
      return {
        organizerId: updated!.id,
        organizationName: updated!.organizationName,
        email: owner?.email ?? "",
        status: updated!.status,
        customPlatformFeeRateBps: updated!.customPlatformFeeRateBps,
        customGatewayFeeRateBps: updated!.customGatewayFeeRateBps,
        effectivePlatformFeeRateBps: effective.platformFeeRateBps,
        effectiveGatewayFeeRateBps: effective.gatewayFeeRateBps,
        updatedAt: updated!.updatedAt,
      };
    });
  }

  updateEventOverride(
    adminId: string,
    eventId: string,
    dto: UpdateEventFeeOverrideDto,
    meta: AuditMeta,
  ): Promise<EventFeeOverrideRow> {
    return db.transaction(async (tx) => {
      await requireActiveAdmin(tx, adminId);
      const [existing] = await tx
        .select()
        .from(events)
        .where(eq(events.id, eventId))
        .for("update");
      if (!existing) throw payoutErrors.eventNotFound();

      const [existingPayout] = await tx
        .select({ status: payouts.status })
        .from(payouts)
        .where(eq(payouts.eventId, eventId))
        .for("update");
      if (existingPayout?.status === PayoutStatus.PAID_OUT) {
        throw payoutErrors.cannotChangeFeeRatesAfterPaidOut();
      }

      const now = new Date();
      const [updated] = await tx
        .update(events)
        .set({
          platformFeeRateBps: dto.platformFeeRateBps,
          gatewayFeeRateBps: dto.gatewayFeeRateBps,
          version: existing.version + 1,
          updatedAt: now,
        })
        .where(eq(events.id, eventId))
        .returning();

      const [org] = await tx
        .select({ organizationName: organizerProfiles.organizationName })
        .from(organizerProfiles)
        .where(eq(organizerProfiles.id, existing.organizerId))
        .limit(1);

      await tx.insert(auditLog).values({
        actorId: adminId,
        actorRole: UserRole.ADMIN,
        action: "UPDATE_EVENT_FEE_RATES",
        targetType: "EVENT",
        targetId: eventId,
        changes: {
          oldValue: {
            platformFeeRateBps: existing.platformFeeRateBps,
            gatewayFeeRateBps: existing.gatewayFeeRateBps,
          },
          newValue: {
            platformFeeRateBps: updated!.platformFeeRateBps,
            gatewayFeeRateBps: updated!.gatewayFeeRateBps,
          },
          reason: dto.reason,
        },
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      });

      return {
        eventId: updated!.id,
        title: updated!.title,
        organizationName: org?.organizationName ?? "",
        status: updated!.status,
        platformFeeRateBps: updated!.platformFeeRateBps,
        gatewayFeeRateBps: updated!.gatewayFeeRateBps,
        payoutStatus: existingPayout?.status ?? null,
        updatedAt: updated!.updatedAt,
      };
    });
  }
}
