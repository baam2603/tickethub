import "reflect-metadata";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { and, eq, inArray, sql } from "drizzle-orm";
import { env } from "../src/config/env.config";
import { db, sqlClient } from "../src/database/db";
import { RedisModule, REDIS_CLIENT } from "../src/database/redis.module";
import type Redis from "ioredis";
import {
  events,
  orders,
  organizerProfiles,
  outbox,
  refunds,
  seats,
  ticketTypes,
  tickets,
  transactions,
  users,
} from "../src/database/schema";
import { ModerationModule } from "../src/contexts/moderation/moderation.module";
import { RefundModule } from "../src/contexts/refund/refund.module";
import { EventRefundTask } from "../src/contexts/refund/interface/event-refund.task";
import { EventRefundService } from "../src/contexts/refund/application/event-refund.service";
import { ProcessRefundRequestsUseCase } from "../src/contexts/payment/application/process-refund-requests.use-case";
import { DrizzleRefundProcessingStore } from "../src/contexts/payment/infrastructure/drizzle-refund-processing.store";
import { VnpayRefundGateway } from "../src/contexts/payment/infrastructure/vnpay-refund.gateway";
import { createPaymentUseCases } from "../src/contexts/payment/payment.composition";
import { DrizzleSettlementUnitOfWork } from "../src/contexts/payout/infrastructure/drizzle-settlement.unit-of-work";
import { EVENT_REFUND_ORDER } from "../src/shared-kernel/event-refund-events";
import {
  FAKE_HASH_SECRET,
  FAKE_TMN_CODE,
  requestSignatureIsValid,
  startFakeVnpayServer,
} from "./helpers/fake-vnpay-refund-server";

@Module({ imports: [RedisModule, RefundModule, ModerationModule] })
class EventRefundTestModule {}

const targetDb = decodeURIComponent(
  new URL(env.DATABASE_URL).pathname.slice(1),
);
const acceptedDb = process.env.IPN_TEST_DB_NAME || "tickethub_ipn_test";
const isTest =
  /^[a-z][a-z0-9_]*_test$/.test(acceptedDb) && targetDb === acceptedDb;

test(
  "UC06-E2 HTTP: cancel and reschedule, revoke inventory, refund exact balance, serialize and recover",
  { skip: !isTest },
  async () => {
    const eventIds: string[] = [];
    const orderIds: string[] = [];
    const userIds: string[] = [];
    let app: NestFastifyApplication | undefined;
    const vendor = await startFakeVnpayServer();
    try {
      const jwt = new JwtService({ secret: env.JWT_SECRET });
      const actor = async (role: "BUYER" | "ORGANIZER" | "ADMIN") => {
        const [user] = await db
          .insert(users)
          .values({
            email: `${randomUUID()}@uc06.test`,
            fullName: "UC06 E2",
            passwordHash: "test-fixture",
            status: "ACTIVE",
            role,
          })
          .returning({ id: users.id });
        userIds.push(user!.id);
        return {
          userId: user!.id,
          token: await jwt.signAsync({
            sub: user!.id,
            role,
            tokenType: "access",
          }),
        };
      };
      const [owner, buyer, other, admin] = await Promise.all([
        actor("ORGANIZER"),
        actor("BUYER"),
        actor("ORGANIZER"),
        actor("ADMIN"),
      ]);
      const [profile] = await db
        .insert(organizerProfiles)
        .values({
          userId: owner.userId,
          organizationName: "UC06 E2",
          taxCode: "0000000001",
          businessLicenseUrl: "https://example.com/license.pdf",
          representativeName: "UC06",
          status: "VERIFIED",
        })
        .returning();
      const now = Date.now();
      const startTime = new Date(now + 5 * 86400_000);
      const endTime = new Date(+startTime + 7200_000);
      const gateOpeningTime = new Date(+startTime - 3600_000);
      async function event() {
        const [row] = await db
          .insert(events)
          .values({
            title: "UC06 E2",
            description: "UC06 E2 test",
            slug: randomUUID(),
            organizerId: profile!.id,
            status: "PUBLISHED",
            category: "music",
            bannerUrl: "https://example.com/banner.png",
            venueName: "Test venue",
            venueAddress: "Test address",
            city: "Test city",
            refundPolicyType: "NO_REFUND",
            startTime,
            endTime,
            gateOpeningTime,
          })
          .returning();
        eventIds.push(row!.id);
        return row!;
      }
      const first = await event();
      const second = await event();
      const manual = await event();
      const paged = await event();
      const stagedOrders = Array.from({ length: 101 }, () => {
        const id = randomUUID();
        return {
          id,
          eventId: paged.id,
          userId: buyer.userId,
          orderCode: `E2-${id.slice(0, 20)}`,
          totalAmount: "120000",
          discountAmount: "120000",
          finalAmount: "0",
          status: "PAID" as const,
          paidAt: new Date(now),
          expiresAt: new Date(now + 3600_000),
        };
      });
      await db.insert(orders).values(stagedOrders);
      orderIds.push(...stagedOrders.map(({ id }) => id));
      async function order(
        eventId: string,
        status: typeof orders.$inferInsert.status = "PAID",
        amount = 100001,
      ) {
        const id = randomUUID();
        const [row] = await db
          .insert(orders)
          .values({
            id,
            orderCode: `E2-${id.slice(0, 20)}`,
            eventId,
            userId: buyer.userId,
            status,
            totalAmount: "120000",
            finalAmount: String(amount),
            discountAmount: String(120000 - amount),
            expiresAt: new Date(now + 3600_000),
            paidAt:
              status === "PAID" || status === "REFUNDED" ? new Date(now) : null,
          })
          .returning();
        orderIds.push(id);
        return row!;
      }
      async function capture(orderId: string, amount: number) {
        await db.insert(transactions).values({
          orderId,
          amount: String(amount),
          status: "SUCCESS",
          transactionRef: randomUUID(),
          idempotencyKey: randomUUID(),
          providerTxNumber: "12345678",
        });
      }
      const full = await order(first.id);
      const partial = await order(first.id, "REFUNDED");
      const held = await order(first.id, "PENDING");
      const expired = await order(second.id, "EXPIRED");
      const priorInFlight = await order(second.id);
      const noCapture = await order(manual.id);
      await Promise.all([
        capture(full.id, 100001),
        capture(partial.id, 100001),
        capture(priorInFlight.id, 100001),
      ]);
      await db.insert(refunds).values({
        orderId: partial.id,
        amount: "47000",
        status: "COMPLETED",
        reason: "Prior refund",
        idempotencyKey: randomUUID(),
      });
      const [prior] = await db
        .insert(refunds)
        .values({
          orderId: priorInFlight.id,
          amount: "33000",
          status: "PENDING",
          reason: "Prior pending refund",
          idempotencyKey: randomUUID(),
        })
        .returning();
      const [priorJob] = await db
        .insert(outbox)
        .values({
          eventType: "REFUND_REQUESTED",
          payload: {
            orderId: priorInFlight.id,
            refundIds: [prior!.id],
            isPartial: true,
          },
        })
        .returning();
      const [ga, seated] = await db
        .insert(ticketTypes)
        .values(
          [false, true].map((isSeated) => ({
            eventId: first.id,
            name: isSeated ? "Seated" : "GA",
            isSeated,
            price: "60000",
            capacity: 8,
            heldCount: isSeated ? 0 : 1,
            soldCount: isSeated ? 0 : 1,
            saleStartTime: new Date(now - 1000),
            saleEndTime: startTime,
          })),
        )
        .returning();
      const [soldSeat, heldSeat] = await db
        .insert(seats)
        .values(
          [
            { seatNumber: "1", status: "SOLD" as const },
            { seatNumber: "2", status: "HELD" as const, holdOrderId: held.id },
          ].map((seat) => ({
            ...seat,
            eventId: first.id,
            zoneName: "A",
            rowLabel: "1",
            ticketTypeId: seated!.id,
          })),
        )
        .returning();
      await db.insert(tickets).values(
        [
          { ticketTypeId: ga!.id, status: "SOLD" as const },
          {
            ticketTypeId: seated!.id,
            seatId: soldSeat!.id,
            status: "CHECKED_IN" as const,
          },
        ].map((ticket) => ({
          ...ticket,
          ticketCode: randomUUID().replace(/-/g, ""),
          orderId: full.id,
          eventId: first.id,
          userId: buyer.userId,
        })),
      );

      app = await NestFactory.create<NestFastifyApplication>(
        EventRefundTestModule,
        new FastifyAdapter(),
        { logger: false },
      );
      await app.listen(0, "127.0.0.1");
      await app.get(EventRefundTask).onModuleDestroy();
      const origin = await app.getUrl();
      const hasUnresolved = (eventId: string) =>
        new DrizzleSettlementUnitOfWork().run((tx) =>
          tx.hasUnresolvedEventRefunds(eventId),
        );
      const request = (path: string, token?: string, body?: unknown) =>
        fetch(origin + "/api/v1/" + path, {
          method: body ? "POST" : "GET",
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(body ? { "Content-Type": "application/json" } : {}),
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
      const endpoint = (id: string) => `organizer/events/${id}/refund-batches`;
      const cancel = {
        action: "CANCEL",
        version: first.version,
        reason: "Hủy sự kiện",
      };
      assert.equal(
        (await request(endpoint(first.id), undefined, cancel)).status,
        401,
      );
      assert.equal(
        (await request(endpoint(first.id), buyer.token, cancel)).status,
        403,
      );
      assert.equal(
        (await request(endpoint(first.id), other.token, cancel)).status,
        403,
      );
      const cancelled = await Promise.all([
        request(endpoint(first.id), owner.token, cancel),
        request(endpoint(first.id), owner.token, cancel),
      ]);
      assert.deepEqual(
        cancelled.map((r) => r.status),
        [202, 202],
      );
      const [{ data: batch }, { data: replay }] = await Promise.all(
        cancelled.map((r) => r.json()),
      );
      assert.deepEqual(batch, replay);
      assert.equal(batch.eventStatus, "CANCELLED");
      assert.equal(await hasUnresolved(first.id), true);
      assert.equal(
        (
          await request(endpoint(first.id), owner.token, {
            ...cancel,
            reason: "Khác",
          })
        ).status,
        409,
      );
      assert.equal(
        (
          await request(endpoint(first.id), owner.token, {
            ...cancel,
            version: batch.version,
          })
        ).status,
        409,
      );
      assert.equal(
        (await db.query.orders.findFirst({ where: eq(orders.id, held.id) }))
          ?.status,
        "CANCELLED",
      );
      assert.equal(
        (await db.query.seats.findFirst({ where: eq(seats.id, heldSeat!.id) }))
          ?.status,
        "AVAILABLE",
      );

      const shift = 86400_000;
      const schedule = {
        action: "RESCHEDULE",
        version: second.version,
        reason: "Đổi lịch",
        startTime: new Date(+startTime + shift).toISOString(),
        endTime: new Date(+endTime + shift).toISOString(),
        gateOpeningTime: new Date(+gateOpeningTime + shift).toISOString(),
      };
      assert.equal(
        (
          await request(endpoint(second.id), owner.token, {
            ...schedule,
            endTime: schedule.startTime,
          })
        ).status,
        400,
      );
      const rescheduled = await request(
        endpoint(second.id),
        owner.token,
        schedule,
      );
      assert.equal(rescheduled.status, 202);
      const { data: moved } = await rescheduled.json();
      assert.equal(moved.eventStatus, "SUSPENDED");
      assert.equal(
        (
          await db.query.events.findFirst({ where: eq(events.id, second.id) })
        )?.startTime.toISOString(),
        schedule.startTime,
      );
      assert.equal(
        (await db.query.orders.findFirst({ where: eq(orders.id, expired.id) }))
          ?.status,
        "CANCELLED",
      );
      const resume = () =>
        request(`admin/events/${second.id}/resume`, admin.token, {
          version: moved.version,
          reason: "Mở bán",
        });
      assert.equal((await resume()).status, 409);

      const manualResponse = await request(
        endpoint(manual.id),
        admin.token,
        cancel,
      );
      assert.equal(manualResponse.status, 202);
      const { data: manualBatch } = await manualResponse.json();
      const service = app.get(EventRefundService);
      await Promise.all([service.processQueue(), service.processQueue()]);
      assert.equal((await resume()).status, 409);
      const [paid, topUp, heldRefund, blockedRefund] = await Promise.all(
        [full, partial, held, noCapture].map((row) =>
          db.select().from(refunds).where(eq(refunds.orderId, row.id)),
        ),
      );
      assert.deepEqual(
        paid.map(({ amount, status }) => [amount, status]),
        [["100001.00", "PENDING"]],
      );
      assert.equal(
        topUp.find(({ status }) => status === "PENDING")?.amount,
        "53001.00",
      );
      assert.equal(heldRefund.length, 0);
      assert.equal(blockedRefund.length, 0);
      const checked = await request(
        `${endpoint(manual.id)}/${manualBatch.batchId}`,
        admin.token,
      );
      assert.deepEqual((await checked.json()).data.orderJobs, { FAILED: 1 });
      assert.equal(
        (await db.query.seats.findFirst({ where: eq(seats.id, soldSeat!.id) }))
          ?.status,
        "AVAILABLE",
      );
      assert.deepEqual(
        (
          await db.query.tickets.findMany({
            where: eq(tickets.orderId, full.id),
          })
        ).map((t) => t.status),
        ["CANCELLED", "CANCELLED"],
      );
      assert.deepEqual(
        await db
          .select({ held: ticketTypes.heldCount, sold: ticketTypes.soldCount })
          .from(ticketTypes)
          .where(eq(ticketTypes.id, ga!.id)),
        [{ held: 0, sold: 0 }],
      );

      const worker = new ProcessRefundRequestsUseCase(
        new DrizzleRefundProcessingStore(),
        new VnpayRefundGateway({
          apiUrl: vendor.url,
          tmnCode: FAKE_TMN_CODE,
          hashSecret: FAKE_HASH_SECRET,
        }),
        { createBy: "uc06-test", ipAddress: "127.0.0.1" },
        { log() {}, warn() {}, error() {} },
      );
      const firstRound = await worker.run();
      assert.equal(firstRound.completed, 3);
      assert.equal(
        (
          await db.query.outbox.findFirst({
            where: eq(outbox.id, priorJob!.id),
          })
        )?.status,
        "COMPLETED",
      );
      assert.deepEqual(
        vendor.requests
          .map((r) => [r.vnp_TransactionType, r.vnp_Amount])
          .sort(),
        [
          ["02", "10000100"],
          ["03", "3300000"],
          ["03", "5300100"],
        ],
      );
      assert.ok(vendor.requests.every(requestSignatureIsValid));

      await db
        .update(outbox)
        .set({ nextRetryAt: new Date(0) })
        .where(
          and(
            eq(outbox.eventType, EVENT_REFUND_ORDER),
            sql`${outbox.payload}->>'batchId' = ${moved.batchId}`,
          ),
        );
      await service.processQueue();
      assert.equal((await resume()).status, 200);
      assert.equal(await hasUnresolved(first.id), false);
      assert.equal(await hasUnresolved(second.id), true);
      assert.equal((await worker.run()).completed, 1);
      assert.deepEqual(
        vendor.requests.at(-1) && [
          vendor.requests.at(-1)!.vnp_TransactionType,
          vendor.requests.at(-1)!.vnp_Amount,
        ],
        ["03", "6700100"],
      );
      const verified = await request(
        `${endpoint(first.id)}/${batch.batchId}`,
        owner.token,
      );
      assert.deepEqual((await verified.json()).data, {
        batchStatus: "COMPLETED",
        orderJobs: { COMPLETED: 2 },
        paymentJobs: { COMPLETED: 2 },
      });
      assert.equal(
        (await request(`${endpoint(second.id)}/${batch.batchId}`, owner.token))
          .status,
        404,
      );
      await service.processQueue();
      assert.equal((await worker.run()).found, 0);
      assert.equal(await hasUnresolved(second.id), false);
      const lateRef = randomUUID();
      await db.insert(transactions).values({
        orderId: expired.id,
        transactionRef: lateRef,
        idempotencyKey: randomUUID(),
        amount: expired.finalAmount,
      });
      const late = await createPaymentUseCases().processIpn.settleVerified(
        { vnp_Amount: "10000100", vnp_TransactionNo: "99887766" },
        lateRef,
        true,
      );
      assert.equal(late, "LATE_REFUND_PENDING");
      assert.equal(await hasUnresolved(second.id), true);
      assert.equal(
        await db.query.tickets.findFirst({
          where: eq(tickets.orderId, expired.id),
        }),
        undefined,
      );
      assert.equal((await worker.run()).completed, 1);
      assert.equal(await hasUnresolved(second.id), false);

      const recheckPath = `${endpoint(manual.id)}/${manualBatch.batchId}/recheck`;
      assert.equal((await request(recheckPath, owner.token, {})).status, 403);
      await capture(noCapture.id, 100001);
      const recovered = await request(recheckPath, admin.token, {});
      assert.equal(recovered.status, 202);
      assert.equal((await recovered.json()).data.requeued, 1);
      assert.equal(
        (await (await request(recheckPath, admin.token, {})).json()).data
          .requeued,
        0,
      );
      await service.processQueue();
      assert.equal((await worker.run()).completed, 1);
      assert.equal(await hasUnresolved(manual.id), false);

      const pageResponse = await request(
        endpoint(paged.id),
        owner.token,
        cancel,
      );
      assert.equal(pageResponse.status, 202);
      const { data: pageBatch } = await pageResponse.json();
      for (let i = 0; i < 5; i++) await service.processQueue();
      const pagedStatus = await request(
        `${endpoint(paged.id)}/${pageBatch.batchId}`,
        owner.token,
      );
      assert.deepEqual((await pagedStatus.json()).data, {
        batchStatus: "COMPLETED",
        orderJobs: { COMPLETED: 101 },
        paymentJobs: {},
      });
    } finally {
      await vendor.close();
      if (app) {
        const redis = app.get<Redis>(REDIS_CLIENT);
        await app.close();
        redis.disconnect();
      }
      if (eventIds.length) {
        await db
          .delete(outbox)
          .where(inArray(sql<string>`${outbox.payload}->>'eventId'`, eventIds));
        if (orderIds.length) {
          await db
            .delete(outbox)
            .where(
              inArray(sql<string>`${outbox.payload}->>'orderId'`, orderIds),
            );
          await db.delete(refunds).where(inArray(refunds.orderId, orderIds));
          await db.delete(tickets).where(inArray(tickets.orderId, orderIds));
          await db
            .delete(transactions)
            .where(inArray(transactions.orderId, orderIds));
          await db.delete(seats).where(inArray(seats.eventId, eventIds));
          await db.delete(orders).where(inArray(orders.id, orderIds));
        }
        await db.delete(events).where(inArray(events.id, eventIds));
      }
      if (userIds.length)
        await db.delete(users).where(inArray(users.id, userIds));
      await sqlClient.end();
    }
  },
);
