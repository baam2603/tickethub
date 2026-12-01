import "reflect-metadata";
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { JwtService } from "@nestjs/jwt";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { inArray } from "drizzle-orm";
import type Redis from "ioredis";
import {
  EventStatus,
  FavoriteEventIdsResponseSchema,
  FavoriteMutationResponseSchema,
  UserRole,
} from "@tickethub/shared";
import { AppModule } from "../src/app.module";
import { env } from "../src/config/env.config";
import { db } from "../src/database/db";
import { REDIS_CLIENT } from "../src/database/redis.module";
import {
  eventFavorites,
  events,
  organizerProfiles,
  users,
} from "../src/database/schema";

describe("Buyer favorites API (HTTP)", () => {
  let app: NestFastifyApplication;
  let base = "";
  const jwt = new JwtService({ secret: env.JWT_SECRET });
  const stamp = Date.now();
  const userIds: string[] = [];
  const eventIds: string[] = [];
  let buyerOneId = "";
  let buyerTwoId = "";
  let organizerUserId = "";
  let publishedId = "";
  let draftId = "";

  async function request(
    path: string,
    method: "GET" | "POST" | "DELETE",
    actor?: { userId: string; role: string },
  ) {
    const headers: Record<string, string> = {};
    if (actor) {
      headers.authorization = `Bearer ${await jwt.signAsync({
        sub: actor.userId,
        role: actor.role,
        tokenType: "access",
      })}`;
    }
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    return { status: res.status, body: await res.json() };
  }

  before(async () => {
    app = await NestFactory.create<NestFastifyApplication>(
      AppModule,
      new FastifyAdapter(),
      { logger: false },
    );
    await app.listen(0, "127.0.0.1");
    base = `${await app.getUrl()}/api/v1`;

    const [buyerOne, buyerTwo, organizer] = await db
      .insert(users)
      .values([
        {
          email: `fav-buyer1-${stamp}@tickethub.vn`,
          fullName: "Nguoi mua 1",
          passwordHash: "test-hash",
          role: UserRole.BUYER,
          status: "ACTIVE",
        },
        {
          email: `fav-buyer2-${stamp}@tickethub.vn`,
          fullName: "Nguoi mua 2",
          passwordHash: "test-hash",
          role: UserRole.BUYER,
          status: "ACTIVE",
        },
        {
          email: `fav-org-${stamp}@tickethub.vn`,
          fullName: "Ban to chuc",
          passwordHash: "test-hash",
          role: UserRole.ORGANIZER,
          status: "ACTIVE",
        },
      ])
      .returning();

    buyerOneId = buyerOne!.id;
    buyerTwoId = buyerTwo!.id;
    organizerUserId = organizer!.id;
    userIds.push(buyerOneId, buyerTwoId, organizerUserId);

    const [profile] = await db
      .insert(organizerProfiles)
      .values({
        userId: organizerUserId,
        organizationName: "Cong ty Favorites Test",
        taxCode: `FAV${String(stamp).slice(-8)}`,
        businessLicenseUrl: "https://example.com/license.pdf",
        representativeName: "Dai dien",
        status: "VERIFIED",
      })
      .returning();

    const [pubEvent, draftEvent] = await db
      .insert(events)
      .values([
        {
          organizerId: profile!.id,
          title: `Su kien yeu thich ${stamp}`,
          slug: `fav-published-${stamp}`,
          description: "Su kien mo ban de kiem thu yeu thich",
          category: "Âm nhạc",
          bannerUrl: "/images/events/vn/anh-trai.jpg",
          venueName: "San khau",
          venueAddress: "1 Trang Tien",
          city: "Hà Nội",
          status: EventStatus.PUBLISHED,
          startTime: new Date("2098-01-01T12:00:00.000Z"),
          endTime: new Date("2098-01-01T15:00:00.000Z"),
          gateOpeningTime: new Date("2098-01-01T11:00:00.000Z"),
        },
        {
          organizerId: profile!.id,
          title: `Su kien nhap ${stamp}`,
          slug: `fav-draft-${stamp}`,
          description: "Su kien nhap de kiem thu chan luu",
          category: "Âm nhạc",
          bannerUrl: "/images/events/vn/anh-trai.jpg",
          venueName: "San khau",
          venueAddress: "1 Trang Tien",
          city: "Hà Nội",
          status: EventStatus.DRAFT,
          startTime: new Date("2098-01-02T12:00:00.000Z"),
          endTime: new Date("2098-01-02T15:00:00.000Z"),
          gateOpeningTime: new Date("2098-01-02T11:00:00.000Z"),
        },
      ])
      .returning();

    publishedId = pubEvent!.id;
    draftId = draftEvent!.id;
    eventIds.push(publishedId, draftId);
  });

  after(async () => {
    if (userIds.length) {
      await db
        .delete(eventFavorites)
        .where(inArray(eventFavorites.userId, userIds));
    }
    if (eventIds.length) {
      await db.delete(events).where(inArray(events.id, eventIds));
    }
    if (organizerUserId) {
      await db
        .delete(organizerProfiles)
        .where(inArray(organizerProfiles.userId, [organizerUserId]));
    }
    if (userIds.length) {
      await db.delete(users).where(inArray(users.id, userIds));
    }
    const redis = app.get<Redis>(REDIS_CLIENT);
    await app.close();
    await redis.quit();
  });

  it("tu choi truy cap chua dang nhap va vai tro khong phai BUYER", async () => {
    const anon = await request("/buyer/favorites", "GET");
    assert.equal(anon.status, 401);

    const orgAdd = await request(`/buyer/favorites/${publishedId}`, "POST", {
      userId: organizerUserId,
      role: UserRole.ORGANIZER,
    });
    assert.equal(orgAdd.status, 403);
  });

  it("khong cho phep luu su kien chua PUBLISHED", async () => {
    const res = await request(`/buyer/favorites/${draftId}`, "POST", {
      userId: buyerOneId,
      role: UserRole.BUYER,
    });
    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, "EVENT_NOT_FOUND");
  });

  it("luu, doc va bo luu su kien co tinh idempotent va co lap theo nguoi dung", async () => {
    const actorOne = { userId: buyerOneId, role: UserRole.BUYER };
    const actorTwo = { userId: buyerTwoId, role: UserRole.BUYER };

    const add1 = await request(
      `/buyer/favorites/${publishedId}`,
      "POST",
      actorOne,
    );
    assert.equal(add1.status, 200);
    assert.deepEqual(FavoriteMutationResponseSchema.parse(add1.body.data), {
      eventId: publishedId,
      isFavorite: true,
    });

    const addRepeat = await request(
      `/buyer/favorites/${publishedId}`,
      "POST",
      actorOne,
    );
    assert.equal(addRepeat.status, 200);

    const listOne = await request("/buyer/favorites", "GET", actorOne);
    assert.equal(listOne.status, 200);
    assert.deepEqual(FavoriteEventIdsResponseSchema.parse(listOne.body.data), {
      eventIds: [publishedId],
    });

    const listTwo = await request("/buyer/favorites", "GET", actorTwo);
    assert.equal(listTwo.status, 200);
    assert.deepEqual(FavoriteEventIdsResponseSchema.parse(listTwo.body.data), {
      eventIds: [],
    });

    const del1 = await request(
      `/buyer/favorites/${publishedId}`,
      "DELETE",
      actorOne,
    );
    assert.equal(del1.status, 200);
    assert.deepEqual(FavoriteMutationResponseSchema.parse(del1.body.data), {
      eventId: publishedId,
      isFavorite: false,
    });

    const delRepeat = await request(
      `/buyer/favorites/${publishedId}`,
      "DELETE",
      actorOne,
    );
    assert.equal(delRepeat.status, 200);

    const listAfter = await request("/buyer/favorites", "GET", actorOne);
    assert.equal(listAfter.status, 200);
    assert.deepEqual(
      FavoriteEventIdsResponseSchema.parse(listAfter.body.data),
      {
        eventIds: [],
      },
    );
  });
});
