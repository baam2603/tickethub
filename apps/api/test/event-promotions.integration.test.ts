import "reflect-metadata";
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { JwtService } from "@nestjs/jwt";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { inArray } from "drizzle-orm";
import type Redis from "ioredis";
import {
  CreatePromotionPaymentResponseSchema,
  EventStatus,
  HomepageDiscoverySchema,
  OrganizerPromotionsListResponseSchema,
  PromotionPlacement,
  PromotionQuoteResponseSchema,
  PromotionStatus,
  UserRole,
} from "@tickethub/shared";
import type { db as dbInstance } from "../src/database/db";
import type { REDIS_CLIENT as redisClientToken } from "../src/database/redis.module";
import type * as schemaModule from "../src/database/schema";

describe("Hot ranking & Sponsored Event Promotions API (HTTP)", () => {
  let app: NestFastifyApplication;
  let base = "";
  let jwt: JwtService;
  let hashSecret = "";
  let tmnCode = "";
  let db: typeof dbInstance;
  let REDIS_CLIENT: typeof redisClientToken;
  let schema: typeof schemaModule;

  const stamp = Date.now();
  const userIds: string[] = [];
  const profileIds: string[] = [];
  const eventIds: string[] = [];

  let buyerUserId = "";
  let orgOneUserId = "";
  let orgTwoUserId = "";
  let adminUserId = "";
  let eventOneId = "";
  let eventTwoId = "";
  let draftEventId = "";

  async function request(
    path: string,
    method: "GET" | "POST",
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

  function buildSignedVnpayIpnQuery(params: {
    txnRef: string;
    amountVnd: number;
    responseCode: string;
    transactionStatus: string;
    transactionNo: string;
  }) {
    const query = new URLSearchParams({
      vnp_TmnCode: tmnCode,
      vnp_TxnRef: params.txnRef,
      vnp_Amount: String(params.amountVnd * 100),
      vnp_ResponseCode: params.responseCode,
      vnp_TransactionStatus: params.transactionStatus,
      vnp_TransactionNo: params.transactionNo,
    });
    query.sort();
    const hash = createHmac("sha512", hashSecret)
      .update(query.toString(), "utf8")
      .digest("hex");
    query.append("vnp_SecureHash", hash);
    return query.toString();
  }

  before(async () => {
    process.env.VNPAY_TMN_CODE = "BE2PROMOTEST";
    process.env.VNPAY_HASH_SECRET = "integration-test-promo-vnpay-secret";
    process.env.ENABLE_VNPAY_IPN_PROCESSING = "true";

    const [{ env }, { AppModule }, dbMod, redisMod, schemaLoaded] =
      await Promise.all([
        import("../src/config/env.config"),
        import("../src/app.module"),
        import("../src/database/db"),
        import("../src/database/redis.module"),
        import("../src/database/schema"),
      ]);
    db = dbMod.db;
    REDIS_CLIENT = redisMod.REDIS_CLIENT;
    schema = schemaLoaded;
    const { events, organizerProfiles, ticketTypes, users } = schema;
    jwt = new JwtService({ secret: env.JWT_SECRET });
    hashSecret = env.VNPAY_HASH_SECRET;
    tmnCode = env.VNPAY_TMN_CODE;

    app = await NestFactory.create<NestFastifyApplication>(
      AppModule,
      new FastifyAdapter(),
      { logger: false },
    );
    await app.listen(0, "127.0.0.1");
    base = `${await app.getUrl()}/api/v1`;

    const [buyer, orgOne, orgTwo, admin] = await db
      .insert(users)
      .values([
        {
          email: `promo-buyer-${stamp}@tickethub.vn`,
          fullName: "Buyer Test",
          passwordHash: "test-hash",
          role: UserRole.BUYER,
          status: "ACTIVE",
        },
        {
          email: `promo-org1-${stamp}@tickethub.vn`,
          fullName: "Organizer 1",
          passwordHash: "test-hash",
          role: UserRole.ORGANIZER,
          status: "ACTIVE",
        },
        {
          email: `promo-org2-${stamp}@tickethub.vn`,
          fullName: "Organizer 2",
          passwordHash: "test-hash",
          role: UserRole.ORGANIZER,
          status: "ACTIVE",
        },
        {
          email: `promo-admin-${stamp}@tickethub.vn`,
          fullName: "Admin Test",
          passwordHash: "test-hash",
          role: UserRole.ADMIN,
          status: "ACTIVE",
        },
      ])
      .returning();

    buyerUserId = buyer!.id;
    orgOneUserId = orgOne!.id;
    orgTwoUserId = orgTwo!.id;
    adminUserId = admin!.id;
    userIds.push(buyerUserId, orgOneUserId, orgTwoUserId, adminUserId);

    const [prof1, prof2] = await db
      .insert(organizerProfiles)
      .values([
        {
          userId: orgOneUserId,
          organizationName: "Cong ty Promo 1",
          taxCode: `P1${String(stamp).slice(-8)}`,
          businessLicenseUrl: "https://example.com/1.pdf",
          representativeName: "Dai dien 1",
          status: "VERIFIED",
        },
        {
          userId: orgTwoUserId,
          organizationName: "Cong ty Promo 2",
          taxCode: `P2${String(stamp).slice(-8)}`,
          businessLicenseUrl: "https://example.com/2.pdf",
          representativeName: "Dai dien 2",
          status: "VERIFIED",
        },
      ])
      .returning();

    profileIds.push(prof1!.id, prof2!.id);

    const futureStart = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    const futureEnd = new Date(futureStart.getTime() + 4 * 60 * 60 * 1000);
    const gateOpen = new Date(futureStart.getTime() - 60 * 60 * 1000);

    const [ev1, ev2, evDraft] = await db
      .insert(events)
      .values([
        {
          organizerId: prof1!.id,
          title: `Promo Event One ${stamp}`,
          slug: `promo-event-1-${stamp}`,
          description: "Su kien quang ba so 1",
          category: "Âm nhạc",
          bannerUrl: "/images/events/vn/anh-trai.jpg",
          venueName: "Nha thi dau Phu Tho",
          venueAddress: "1 Lu Gia",
          city: "TP. Hồ Chí Minh",
          status: EventStatus.PUBLISHED,
          startTime: futureStart,
          endTime: futureEnd,
          gateOpeningTime: gateOpen,
        },
        {
          organizerId: prof2!.id,
          title: `Promo Event Two ${stamp}`,
          slug: `promo-event-2-${stamp}`,
          description: "Su kien quang ba so 2",
          category: "Thể thao",
          bannerUrl: "/images/events/vn/ha-noi-fc.jpg",
          venueName: "San My Dinh",
          venueAddress: "Le Duc Tho",
          city: "Hà Nội",
          status: EventStatus.PUBLISHED,
          startTime: futureStart,
          endTime: futureEnd,
          gateOpeningTime: gateOpen,
        },
        {
          organizerId: prof1!.id,
          title: `Promo Draft ${stamp}`,
          slug: `promo-draft-${stamp}`,
          description: "Su kien nhap",
          category: "Âm nhạc",
          bannerUrl: "/images/events/vn/anh-trai.jpg",
          venueName: "Nha hat",
          venueAddress: "2 Trang Tien",
          city: "Hà Nội",
          status: EventStatus.DRAFT,
          startTime: futureStart,
          endTime: futureEnd,
          gateOpeningTime: gateOpen,
        },
      ])
      .returning();

    eventOneId = ev1!.id;
    eventTwoId = ev2!.id;
    draftEventId = evDraft!.id;
    eventIds.push(eventOneId, eventTwoId, draftEventId);

    const saleStart = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const saleEnd = futureStart;
    await db.insert(ticketTypes).values([
      {
        eventId: eventOneId,
        name: "VIP Promo 1",
        price: "500000",
        capacity: 100,
        soldCount: 40,
        isSeated: false,
        saleStartTime: saleStart,
        saleEndTime: saleEnd,
      },
      {
        eventId: eventTwoId,
        name: "VIP Promo 2",
        price: "300000",
        capacity: 100,
        soldCount: 10,
        isSeated: false,
        saleStartTime: saleStart,
        saleEndTime: saleEnd,
      },
    ]);
  });

  after(async () => {
    const {
      eventFavorites,
      eventPromotions,
      events,
      organizerProfiles,
      users,
    } = schema;
    if (eventIds.length) {
      await db
        .delete(eventPromotions)
        .where(inArray(eventPromotions.eventId, eventIds));
      await db
        .delete(eventFavorites)
        .where(inArray(eventFavorites.eventId, eventIds));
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
    const redis = app.get<Redis>(REDIS_CLIENT);
    await app.close();
    await redis.quit();
  });

  it("enforces RBAC, anti-IDOR, and rejects DRAFT events", async () => {
    const anon = await request(
      `/organizer/promotions/quote?eventId=${eventOneId}&placement=SPOTLIGHT_HERO&durationDays=3`,
      "GET",
    );
    assert.equal(anon.status, 401);

    const buyerQuote = await request(
      `/organizer/promotions/quote?eventId=${eventOneId}&placement=SPOTLIGHT_HERO&durationDays=3`,
      "GET",
      { userId: buyerUserId, role: UserRole.BUYER },
    );
    assert.equal(buyerQuote.status, 403);

    const idorQuote = await request(
      `/organizer/promotions/quote?eventId=${eventOneId}&placement=SPOTLIGHT_HERO&durationDays=3`,
      "GET",
      { userId: orgTwoUserId, role: UserRole.ORGANIZER },
    );
    assert.equal(idorQuote.status, 404);

    const draftQuote = await request(
      `/organizer/promotions/quote?eventId=${draftEventId}&placement=SPOTLIGHT_HERO&durationDays=3`,
      "GET",
      { userId: orgOneUserId, role: UserRole.ORGANIZER },
    );
    assert.equal(draftQuote.status, 400);
    assert.equal(draftQuote.body.error.code, "PROMOTION_EVENT_NOT_ELIGIBLE");
  });

  it("creates promotion, activates via signed VNPay IPN, reflects dynamic surge & Share-of-Voice, tracks CTR, boosts bid, and respects Kill Switch", async () => {
    const orgOne = { userId: orgOneUserId, role: UserRole.ORGANIZER };
    const orgTwo = { userId: orgTwoUserId, role: UserRole.ORGANIZER };

    // 1. Bao gia dong & tao chien dich #1 cho eventOne
    const q1Res = await request(
      `/organizer/promotions/quote?eventId=${eventOneId}&placement=SPOTLIGHT_HERO&durationDays=3`,
      "GET",
      orgOne,
    );
    assert.equal(q1Res.status, 200);
    const quote1 = PromotionQuoteResponseSchema.parse(q1Res.body.data);

    const c1Res = await request("/organizer/promotions", "POST", orgOne, {
      eventId: eventOneId,
      placement: PromotionPlacement.SPOTLIGHT_HERO,
      durationDays: 3,
      bidPerDayVnd: quote1.dynamicFloorPerDayVnd,
      pinTop: false,
      quoteToken: quote1.quoteToken,
    });
    assert.equal(c1Res.status, 201, JSON.stringify(c1Res.body));
    const payment1 = CreatePromotionPaymentResponseSchema.parse(
      c1Res.body.data,
    );
    assert.ok(payment1.transactionRef.startsWith("PROMO"));

    // Sai so tien VNPay -> RspCode 04
    const badIpn = await request(
      `/payments/vnpay/ipn?${buildSignedVnpayIpnQuery({
        txnRef: payment1.transactionRef,
        amountVnd: payment1.amountVnd + 10_000,
        responseCode: "00",
        transactionStatus: "00",
        transactionNo: "900001",
      })}`,
      "GET",
    );
    assert.equal(badIpn.body.RspCode, "04");

    // IPN hop le -> kich hoat + lap lai idempotent -> RspCode 02
    const goodIpn1 = await request(
      `/payments/vnpay/ipn?${buildSignedVnpayIpnQuery({
        txnRef: payment1.transactionRef,
        amountVnd: payment1.amountVnd,
        responseCode: "00",
        transactionStatus: "00",
        transactionNo: "900002",
      })}`,
      "GET",
    );
    assert.equal(goodIpn1.body.RspCode, "00");

    const dupIpn1 = await request(
      `/payments/vnpay/ipn?${buildSignedVnpayIpnQuery({
        txnRef: payment1.transactionRef,
        amountVnd: payment1.amountVnd,
        responseCode: "00",
        transactionStatus: "00",
        transactionNo: "900002",
      })}`,
      "GET",
    );
    assert.equal(dupIpn1.body.RspCode, "02");

    // 2. Organizer 2 lay bao gia khi slot da bi chiem 1 phan -> surgeMultiplier tang >= 1.3x
    const q2Res = await request(
      `/organizer/promotions/quote?eventId=${eventTwoId}&placement=SPOTLIGHT_HERO&durationDays=3`,
      "GET",
      orgTwo,
    );
    assert.equal(q2Res.status, 200);
    const quote2 = PromotionQuoteResponseSchema.parse(q2Res.body.data);
    assert.ok(quote2.scarcityFactor >= 1.3);
    assert.ok(quote2.activeSlotCount >= 1);

    // 3. /events/discovery tra ve toi da 2/5 Spotlight va gan spotlightPromotionId cho eventOne
    const discRes = await request("/events/discovery", "GET");
    assert.equal(discRes.status, 200);
    const disc = HomepageDiscoverySchema.parse(discRes.body.data);
    assert.ok(disc.spotlight.length <= 5);
    assert.ok(disc.spotlight.length >= 2);
    const sponsoredSpotlight = disc.spotlight.filter(
      (e) => e.spotlightPromotionId !== null,
    );
    assert.ok(sponsoredSpotlight.length <= 2);
    assert.ok(
      sponsoredSpotlight.some(
        (e) =>
          e.id === eventOneId &&
          e.spotlightPromotionId === payment1.promotionId,
      ),
    );

    // 4. Ghi nhan impression & click (co chong trung 60s) roi doc thong ke cua Organizer
    const imp1 = await request(
      `/promotions/${payment1.promotionId}/impression`,
      "POST",
    );
    const impDup = await request(
      `/promotions/${payment1.promotionId}/impression`,
      "POST",
    );
    const clk1 = await request(
      `/promotions/${payment1.promotionId}/click`,
      "POST",
    );
    assert.equal(imp1.status, 200);
    assert.equal(impDup.status, 200);
    assert.equal(clk1.status, 200);

    const list1 = await request(
      `/organizer/promotions?eventId=${eventOneId}`,
      "GET",
      orgOne,
    );
    assert.equal(list1.status, 200);
    const campaigns = OrganizerPromotionsListResponseSchema.parse(
      list1.body.data,
    ).items;
    assert.equal(campaigns.length, 1);
    assert.equal(campaigns[0]!.status, PromotionStatus.ACTIVE);
    assert.equal(campaigns[0]!.impressions, 1);
    assert.equal(campaigns[0]!.clicks, 1);
    assert.equal(campaigns[0]!.ctrPercent, 100);
    assert.equal(campaigns[0]!.currentRank, 1);

    // 5. Bid Boost + VNPay IPN -> nang gia thau thanh cong
    const nextBid = campaigns[0]!.bidPerDayVnd + 40_000;
    const boostRes = await request(
      `/organizer/promotions/${payment1.promotionId}/boost`,
      "POST",
      orgOne,
      { newBidPerDayVnd: nextBid },
    );
    assert.equal(boostRes.status, 200);
    const boostPayment = CreatePromotionPaymentResponseSchema.parse(
      boostRes.body.data,
    );
    assert.ok(boostPayment.transactionRef.startsWith("PROMOB"));

    const boostIpn = await request(
      `/payments/vnpay/ipn?${buildSignedVnpayIpnQuery({
        txnRef: boostPayment.transactionRef,
        amountVnd: boostPayment.amountVnd,
        responseCode: "00",
        transactionStatus: "00",
        transactionNo: "900003",
      })}`,
      "GET",
    );
    assert.equal(boostIpn.body.RspCode, "00");

    const listAfterBoost = await request(
      `/organizer/promotions?eventId=${eventOneId}`,
      "GET",
      orgOne,
    );
    const boosted = OrganizerPromotionsListResponseSchema.parse(
      listAfterBoost.body.data,
    ).items[0]!;
    assert.equal(boosted.bidPerDayVnd, nextBid);

    // 6. Admin Kill Switch tren eventOne -> chien dich chuyen sang SUSPENDED & bien mat khoi discovery
    const killRes = await request(
      `/admin/events/${eventOneId}/kill-switch`,
      "POST",
      { userId: adminUserId, role: UserRole.ADMIN },
      { reason: "Kiem tra Kill Switch tam dung quang ba" },
    );
    assert.equal(killRes.status, 200);

    const listAfterKill = await request(
      `/organizer/promotions?eventId=${eventOneId}`,
      "GET",
      orgOne,
    );
    const suspended = OrganizerPromotionsListResponseSchema.parse(
      listAfterKill.body.data,
    ).items[0]!;
    assert.equal(suspended.status, PromotionStatus.SUSPENDED);

    const discAfterKill = HomepageDiscoverySchema.parse(
      (await request("/events/discovery", "GET")).body.data,
    );
    assert.equal(
      discAfterKill.spotlight.some((e) => e.id === eventOneId),
      false,
    );
  });
});
