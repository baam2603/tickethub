import "reflect-metadata";
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { JwtService } from "@nestjs/jwt";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { and, desc, eq, inArray } from "drizzle-orm";
import type Redis from "ioredis";
import {
  EffectiveFeeRatesSchema,
  EventStatus,
  OrganizerStatus,
  PayoutStatus,
  UserRole,
} from "@tickethub/shared";
import type {
  db as dbInstance,
  sqlClient as sqlClientType,
} from "../src/database/db";
import type { REDIS_CLIENT as redisClientToken } from "../src/database/redis.module";
import type * as schemaModule from "../src/database/schema";

describe("Platform Fee Configuration & Event Snapshot API (HTTP)", () => {
  let app: NestFastifyApplication;
  let base = "";
  let jwt: JwtService;
  let db: typeof dbInstance;
  let sqlClient: typeof sqlClientType;
  let REDIS_CLIENT: typeof redisClientToken;
  let schema: typeof schemaModule;
  let refreshReportViews: () => Promise<boolean>;

  const stamp = Date.now();
  const userIds: string[] = [];
  const profileIds: string[] = [];
  const eventIds: string[] = [];
  const orderIds: string[] = [];

  let buyerUserId = "";
  let orgUserId = "";
  let orgProfileId = "";
  let adminUserId = "";
  let snapshottedEventId = "";

  async function request(
    path: string,
    method: "GET" | "POST" | "PATCH",
    actor?: { userId: string; role: string },
    body?: unknown,
  ) {
    const headers: Record<string, string> = {};
    if (actor) {
      headers.authorization = `Bearer ${await jwt.signAsync({
        sub: actor.userId,
        role: actor.role,
        tokenType: "access",
      })}`;
    }
    if (body !== undefined) {
      headers["content-type"] = "application/json";
    }
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
    return { status: res.status, body: await res.json() };
  }

  before(async () => {
    const [{ env }, { AppModule }, dbMod, redisMod, schemaLoaded, reportMod] =
      await Promise.all([
        import("../src/config/env.config"),
        import("../src/app.module"),
        import("../src/database/db"),
        import("../src/database/redis.module"),
        import("../src/database/schema"),
        import("../src/contexts/operations/infrastructure/drizzle-report.reader"),
      ]);
    db = dbMod.db;
    sqlClient = dbMod.sqlClient;
    REDIS_CLIENT = redisMod.REDIS_CLIENT;
    schema = schemaLoaded;
    refreshReportViews = reportMod.refreshReportViews;
    const { organizerProfiles, platformFeeSettings, users } = schema;

    jwt = new JwtService({ secret: env.JWT_SECRET });

    app = await NestFactory.create<NestFastifyApplication>(
      AppModule,
      new FastifyAdapter(),
      { logger: false },
    );
    await app.listen(0, "127.0.0.1");
    base = `${await app.getUrl()}/api/v1`;

    // Dam bao trang thai default sach truoc khi test.
    await db
      .insert(platformFeeSettings)
      .values({
        id: "default",
        defaultPlatformFeeRateBps: 500,
        defaultGatewayFeeRateBps: 150,
        updatedBy: null,
      })
      .onConflictDoUpdate({
        target: platformFeeSettings.id,
        set: {
          defaultPlatformFeeRateBps: 500,
          defaultGatewayFeeRateBps: 150,
          updatedBy: null,
        },
      });

    const [buyer, org, admin] = await db
      .insert(users)
      .values([
        {
          email: `fee-buyer-${stamp}@tickethub.vn`,
          fullName: "Fee Buyer",
          passwordHash: "test-hash",
          role: UserRole.BUYER,
          status: "ACTIVE",
        },
        {
          email: `fee-org-${stamp}@tickethub.vn`,
          fullName: "Fee Organizer",
          passwordHash: "test-hash",
          role: UserRole.ORGANIZER,
          status: "ACTIVE",
        },
        {
          email: `fee-admin-${stamp}@tickethub.vn`,
          fullName: "Fee Admin",
          passwordHash: "test-hash",
          role: UserRole.ADMIN,
          status: "ACTIVE",
        },
      ])
      .returning();

    buyerUserId = buyer!.id;
    orgUserId = org!.id;
    adminUserId = admin!.id;
    userIds.push(buyerUserId, orgUserId, adminUserId);

    const [profile] = await db
      .insert(organizerProfiles)
      .values({
        userId: orgUserId,
        organizationName: `Fee Test Org ${stamp}`,
        taxCode: `031${String(stamp).slice(-7)}`,
        businessLicenseUrl: "https://cdn.tickethub.vn/license.pdf",
        representativeName: "Nguyen Van Fee",
        status: OrganizerStatus.VERIFIED,
      })
      .returning();
    orgProfileId = profile!.id;
    profileIds.push(orgProfileId);
  });

  after(async () => {
    const {
      events,
      orders,
      organizerProfiles,
      payouts,
      platformFeeSettings,
      ticketTypes,
      transactions,
      users,
    } = schema;

    await db
      .update(platformFeeSettings)
      .set({
        defaultPlatformFeeRateBps: 500,
        defaultGatewayFeeRateBps: 150,
        updatedBy: null,
      })
      .where(eq(platformFeeSettings.id, "default"));

    if (orderIds.length) {
      await db
        .delete(transactions)
        .where(inArray(transactions.orderId, orderIds));
      await db.delete(orders).where(inArray(orders.id, orderIds));
    }
    if (eventIds.length) {
      await db.delete(payouts).where(inArray(payouts.eventId, eventIds));
      await db
        .delete(ticketTypes)
        .where(inArray(ticketTypes.eventId, eventIds));
      await db.delete(events).where(inArray(events.id, eventIds));
    }
    if (profileIds.length) {
      await db
        .delete(organizerProfiles)
        .where(inArray(organizerProfiles.id, profileIds));
    }
    if (userIds.length) {
      await db.delete(users).where(inArray(users.id, userIds));
    }

    try {
      const redis = app.get<Redis>(REDIS_CLIENT);
      await redis.quit();
    } catch {
      // ignore if already closed
    }
    await app.close();
    await sqlClient.end();
  });

  it("enforces RBAC on admin fee settings and organizer fee-rates routes", async () => {
    const buyer = { userId: buyerUserId, role: UserRole.BUYER };
    const org = { userId: orgUserId, role: UserRole.ORGANIZER };

    assert.equal(
      (await request("/admin/fee-settings", "GET", buyer)).status,
      403,
    );
    assert.equal(
      (await request("/admin/fee-settings", "GET", org)).status,
      403,
    );
    assert.equal(
      (
        await request("/admin/fee-settings", "PATCH", org, {
          defaultPlatformFeeRateBps: 450,
          defaultGatewayFeeRateBps: 150,
          reason: "Unauthorized test",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await request(
          `/admin/organizers/${orgProfileId}/fee-rates`,
          "PATCH",
          buyer,
          {
            customPlatformFeeRateBps: 300,
            customGatewayFeeRateBps: null,
            reason: "Unauthorized test",
          },
        )
      ).status,
      403,
    );
    assert.equal(
      (await request("/organizer/fee-rates", "GET", buyer)).status,
      403,
    );
  });

  it("validates basis points bounds and audit reason length", async () => {
    const admin = { userId: adminUserId, role: UserRole.ADMIN };

    const outOfRange = await request("/admin/fee-settings", "PATCH", admin, {
      defaultPlatformFeeRateBps: 3001,
      defaultGatewayFeeRateBps: 150,
      reason: "Qua nguong 30%",
    });
    assert.equal(outOfRange.status, 400);

    const shortReason = await request("/admin/fee-settings", "PATCH", admin, {
      defaultPlatformFeeRateBps: 450,
      defaultGatewayFeeRateBps: 150,
      reason: "abc",
    });
    assert.equal(shortReason.status, 400);
  });

  it("updates global default fee settings, records audit log, and resolves organizer rates", async () => {
    const admin = { userId: adminUserId, role: UserRole.ADMIN };
    const org = { userId: orgUserId, role: UserRole.ORGANIZER };
    const { auditLog } = schema;

    const initialOrg = await request("/organizer/fee-rates", "GET", org);
    assert.equal(initialOrg.status, 200);
    const parsedInitial = EffectiveFeeRatesSchema.parse(initialOrg.body.data);
    assert.equal(parsedInitial.source, "PLATFORM_DEFAULT");
    assert.equal(parsedInitial.platformFeeRateBps, 500);
    assert.equal(parsedInitial.gatewayFeeRateBps, 150);

    const updatedDefault = await request(
      "/admin/fee-settings",
      "PATCH",
      admin,
      {
        defaultPlatformFeeRateBps: 450,
        defaultGatewayFeeRateBps: 125,
        reason: "Dieu chinh bieu phi quy moi",
      },
    );
    assert.equal(updatedDefault.status, 200);
    assert.equal(updatedDefault.body.data.defaultPlatformFeeRateBps, 450);
    assert.equal(updatedDefault.body.data.defaultGatewayFeeRateBps, 125);

    const [defaultAudit] = await db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.action, "UPDATE_PLATFORM_FEE_SETTINGS"),
          eq(auditLog.actorId, adminUserId),
        ),
      )
      .orderBy(desc(auditLog.createdAt))
      .limit(1);
    assert.ok(defaultAudit);

    const orgAfterDefault = await request("/organizer/fee-rates", "GET", org);
    assert.equal(orgAfterDefault.status, 200);
    assert.equal(orgAfterDefault.body.data.source, "PLATFORM_DEFAULT");
    assert.equal(orgAfterDefault.body.data.platformFeeRateBps, 450);
    assert.equal(orgAfterDefault.body.data.gatewayFeeRateBps, 125);

    const customSet = await request(
      `/admin/organizers/${orgProfileId}/fee-rates`,
      "PATCH",
      admin,
      {
        customPlatformFeeRateBps: 300,
        customGatewayFeeRateBps: 100,
        reason: "Uu dai doi tac chien luoc",
      },
    );
    assert.equal(customSet.status, 200);
    assert.equal(customSet.body.data.effectivePlatformFeeRateBps, 300);
    assert.equal(customSet.body.data.effectiveGatewayFeeRateBps, 100);

    const orgWithCustom = await request("/organizer/fee-rates", "GET", org);
    assert.equal(orgWithCustom.status, 200);
    assert.equal(orgWithCustom.body.data.source, "ORGANIZER_CUSTOM");
    assert.equal(orgWithCustom.body.data.platformFeeRateBps, 300);
    assert.equal(orgWithCustom.body.data.gatewayFeeRateBps, 100);
  });

  it("snapshots organizer fee rates on event creation and isolates existing events from later default changes", async () => {
    const admin = { userId: adminUserId, role: UserRole.ADMIN };
    const org = { userId: orgUserId, role: UserRole.ORGANIZER };
    const start = new Date(Date.now() + 7 * 24 * 3600_000);
    const end = new Date(start.getTime() + 4 * 3600_000);
    const saleStart = new Date(Date.now() + 3600_000);
    const saleEnd = start;

    const created = await request("/organizer/events", "POST", org, {
      title: `Fee Snapshot Event ${stamp}`,
      slug: `fee-snapshot-${stamp}`,
      description: "Su kien kiem tra chup bieu phi luc khoi tao",
      category: "Am nhac",
      bannerUrl: "https://cdn.tickethub.vn/fee-banner.webp",
      venueName: "Nha hat Thanh pho",
      venueAddress: "7 Cong truong Lam Son",
      city: "TP. Hồ Chí Minh",
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      gateOpeningTime: new Date(start.getTime() - 3600_000).toISOString(),
      ticketTypes: [
        {
          name: "Standard",
          price: 1_000_000,
          capacity: 100,
          isSeated: false,
          saleStartTime: saleStart.toISOString(),
          saleEndTime: saleEnd.toISOString(),
        },
      ],
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    snapshottedEventId = created.body.data.id;
    eventIds.push(snapshottedEventId);
    assert.equal(created.body.data.platformFeeRateBps, 300);
    assert.equal(created.body.data.gatewayFeeRateBps, 100);

    // Go uu dai BTC va doi bieu phi toan san -> su kien da tao van giu snapshot 300 / 100
    await request(
      `/admin/organizers/${orgProfileId}/fee-rates`,
      "PATCH",
      admin,
      {
        customPlatformFeeRateBps: null,
        customGatewayFeeRateBps: null,
        reason: "Ket thuc goi uu dai",
      },
    );
    await request("/admin/fee-settings", "PATCH", admin, {
      defaultPlatformFeeRateBps: 700,
      defaultGatewayFeeRateBps: 200,
      reason: "Tang phi mac dinh cho su kien moi",
    });

    const orgReverted = await request("/organizer/fee-rates", "GET", org);
    assert.equal(orgReverted.body.data.source, "PLATFORM_DEFAULT");
    assert.equal(orgReverted.body.data.platformFeeRateBps, 700);

    const detail = await request(
      `/organizer/events/${snapshottedEventId}`,
      "GET",
      org,
    );
    assert.equal(detail.status, 200);
    assert.equal(detail.body.data.platformFeeRateBps, 300);
    assert.equal(detail.body.data.gatewayFeeRateBps, 100);
  });

  it("applies event fee override to payout calculation, report analytics.feeEstimate, and blocks override after PAID_OUT", async () => {
    const admin = { userId: adminUserId, role: UserRole.ADMIN };
    const org = { userId: orgUserId, role: UserRole.ORGANIZER };
    const { events, orders, payouts, ticketTypes, transactions } = schema;

    // Cho su kien ket thuc de co doanh thu, bao cao va quyet toan.
    const pastStart = new Date(Date.now() - 3 * 24 * 3600_000);
    const pastEnd = new Date(Date.now() - 2 * 24 * 3600_000);
    const [closedEvent] = await db
      .insert(events)
      .values({
        organizerId: orgProfileId,
        title: `Fee Settlement Event ${stamp}`,
        slug: `fee-settlement-${stamp}`,
        description: "Su kien kiem tra quyet toan theo bieu phi dong",
        category: "Am nhac",
        bannerUrl: "https://cdn.tickethub.vn/fee-banner.webp",
        venueName: "San khau A",
        venueAddress: "123 Le Loi",
        city: "Hà Nội",
        status: EventStatus.ENDED,
        startTime: pastStart,
        endTime: pastEnd,
        gateOpeningTime: pastStart,
        platformFeeRateBps: 500,
        gatewayFeeRateBps: 150,
      })
      .returning();
    const closedEventId = closedEvent!.id;
    eventIds.push(closedEventId);

    const [tt] = await db
      .insert(ticketTypes)
      .values({
        eventId: closedEventId,
        name: "VIP",
        price: "2000000",
        capacity: 50,
        soldCount: 1,
        isSeated: false,
        saleStartTime: new Date(pastStart.getTime() - 24 * 3600_000),
        saleEndTime: pastEnd,
      })
      .returning();

    const [orderRow] = await db
      .insert(orders)
      .values({
        orderCode: `FE${randomUUID().replace(/-/g, "").slice(0, 12)}`,
        userId: buyerUserId,
        eventId: closedEventId,
        totalAmount: "2000000",
        finalAmount: "2000000",
        status: "PAID",
        paidAt: new Date(pastStart.getTime() - 3600_000),
        expiresAt: pastStart,
      })
      .returning();
    orderIds.push(orderRow!.id);

    await db.insert(transactions).values({
      orderId: orderRow!.id,
      transactionRef: `FT${randomUUID().replace(/-/g, "").slice(0, 14)}`,
      providerTxNumber: String(Math.floor(Math.random() * 1e14) + 1),
      amount: "2000000",
      status: "SUCCESS",
      payDate: new Date(pastStart.getTime() - 3600_000),
      idempotencyKey: `fee-tx-${randomUUID()}`,
    });

    // Ghi de bieu phi rieng cho su kien: 250 bps (2.5%) & 120 bps (1.2%)
    const overridden = await request(
      `/admin/events/${closedEventId}/fee-rates`,
      "PATCH",
      admin,
      {
        platformFeeRateBps: 250,
        gatewayFeeRateBps: 120,
        reason: "Ho tro su kien cong dong",
      },
    );
    assert.equal(overridden.status, 200);
    assert.equal(overridden.body.data.platformFeeRateBps, 250);
    assert.equal(overridden.body.data.gatewayFeeRateBps, 120);

    // Lam moi bao cao -> feeEstimate o trang thai ESTIMATED voi ty le 250 / 120
    assert.equal(await refreshReportViews(), true);
    const reportBefore = await request(
      `/organizer/events/${closedEventId}/reports`,
      "GET",
      org,
    );
    assert.equal(reportBefore.status, 200);
    assert.equal(
      reportBefore.body.data.analytics.fees.status,
      "NOT_CONFIGURED",
    );
    assert.deepEqual(reportBefore.body.data.analytics.feeEstimate, {
      status: "ESTIMATED",
      platformFeeRateBps: 250,
      gatewayFeeRateBps: 120,
      platformFee: "50000.00",
      gatewayFee: "24000.00",
      netPayout: "1926000.00",
      payoutStatus: "NONE",
    });

    // Tao lenh quyet toan -> tinh dung theo 2.5% va 1.2%
    const generated = await request("/admin/payouts/generate", "POST", admin, {
      eventId: closedEventId,
    });
    assert.equal(generated.status, 200, JSON.stringify(generated.body));
    assert.equal(generated.body.data.platformFee, 50_000);
    assert.equal(generated.body.data.gatewayFee, 24_000);
    assert.equal(generated.body.data.platformFeeRateBps, 250);
    assert.equal(generated.body.data.gatewayFeeRateBps, 120);
    assert.equal(generated.body.data.netPayout, 1_926_000);

    const orgPayouts = await request("/organizer/payouts", "GET", org);
    assert.equal(orgPayouts.status, 200);
    const orgRow = orgPayouts.body.data.items.find(
      (item: { eventId: string }) => item.eventId === closedEventId,
    );
    assert.ok(orgRow);
    assert.equal(orgRow.platformFeeRateBps, 250);
    assert.equal(orgRow.gatewayFeeRateBps, 120);
    assert.equal(orgRow.netPayout, 1_926_000);

    // Chuyen lenh sang PAID_OUT -> bao cao FINALIZED va chan ghi de phi su kien
    await db
      .update(payouts)
      .set({ status: PayoutStatus.PAID_OUT, paidOutAt: new Date() })
      .where(eq(payouts.eventId, closedEventId));

    const blockedAfterPaidOut = await request(
      `/admin/events/${closedEventId}/fee-rates`,
      "PATCH",
      admin,
      {
        platformFeeRateBps: 100,
        gatewayFeeRateBps: 100,
        reason: "Thu doi phi sau khi chi tra",
      },
    );
    assert.equal(blockedAfterPaidOut.status, 409);

    // Kiem tra Redis cache khong tra sai (doc bao cao bo sung ?ticketTypeId=... vs full; doi cache het hoac xoa key)
    const redis = app.get<Redis>(REDIS_CLIENT);
    await redis.del(`uc09:v4:${orgProfileId}:${closedEventId}:all:all:all:all`);

    const reportAfter = await request(
      `/organizer/events/${closedEventId}/reports`,
      "GET",
      org,
    );
    assert.equal(reportAfter.status, 200);
    assert.equal(reportAfter.body.data.analytics.fees.status, "FINALIZED");
    assert.deepEqual(reportAfter.body.data.analytics.feeEstimate, {
      status: "FINALIZED",
      platformFeeRateBps: 250,
      gatewayFeeRateBps: 120,
      platformFee: "50000.00",
      gatewayFee: "24000.00",
      netPayout: "1926000.00",
      payoutStatus: "PAID_OUT",
    });

    // Giu tham chieu de khong bi unused var warning
    assert.ok(tt?.id);
  });
});
