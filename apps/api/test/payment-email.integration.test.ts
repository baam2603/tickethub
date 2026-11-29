import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { env } from "../src/config/env.config";
import { db, sqlClient } from "../src/database/db";
import {
  events,
  orders,
  outbox,
  tickets,
  ticketTypes,
  users,
} from "../src/database/schema";
import { processPaymentEmails } from "../src/contexts/payment/infrastructure/payment-email-worker";

const targetDb = decodeURIComponent(
  new URL(env.DATABASE_URL).pathname.slice(1),
);
const expectedTestDb =
  process.env.IPN_TEST_DB_NAME?.trim() || "tickethub_ipn_test";
const isSafeTestDb =
  /^[a-z][a-z0-9_]*_test$/.test(expectedTestDb) && targetDb === expectedTestDb;

test(
  "payment email skips stale events and cancelled ticket codes",
  { skip: !isSafeTestDb },
  async () => {
    const [user] = await db.select({ id: users.id }).from(users).limit(1);
    const [type] = await db.select().from(ticketTypes).limit(1);
    assert.ok(user && type, "Test DB needs a user and a ticket type");
    const [event] = await db
      .select({ id: events.id })
      .from(events)
      .where(eq(events.id, type.eventId));
    const make = async (ageDays: number) => {
      const orderId = randomUUID();
      const code = "MAIL" + orderId.replace(/-/g, "").slice(0, 20);
      await db.insert(orders).values({
        id: orderId,
        orderCode: code,
        userId: user.id,
        eventId: event!.id,
        totalAmount: "100000",
        finalAmount: "100000",
        status: "PAID",
        expiresAt: new Date(),
      });
      const [row] = await db
        .insert(outbox)
        .values({
          eventType: "ORDER_PAID",
          payload: { orderId },
          createdAt: new Date(Date.now() - ageDays * 86_400_000),
          nextRetryAt: new Date(Date.now() - 60_000),
        })
        .returning();
      return { orderId, code, outboxId: row!.id };
    };
    const old = await make(10);
    const recent = await make(0);
    const kept = `K${randomUUID().replace(/-/g, "").slice(0, 30)}`;
    const cancelled = `C${randomUUID().replace(/-/g, "").slice(0, 30)}`;
    await db.insert(tickets).values(
      [[kept, "SOLD"] as const, [cancelled, "CANCELLED"] as const].map(
        ([ticketCode, status]) => ({
          ticketCode,
          status,
          orderId: recent.orderId,
          userId: user.id,
          eventId: event!.id,
          ticketTypeId: type.id,
        }),
      ),
    );

    const sent: string[] = [];
    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (_url: unknown, init?: RequestInit) => {
        sent.push(String(init?.body));
        return new Response(JSON.stringify({ id: "mail" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    );
    const enabled = process.env.ENABLE_PAYMENT_EMAIL;
    const key = env.RESEND_API_KEY;
    process.env.ENABLE_PAYMENT_EMAIL = "true";
    env.RESEND_API_KEY = "re_test_only";
    const ids = [old.orderId, recent.orderId];
    try {
      await processPaymentEmails();
      const all = sent.join("\n");
      assert.match(all, new RegExp(recent.code));
      assert.match(all, new RegExp(kept));
      assert.doesNotMatch(all, new RegExp(cancelled));
      assert.doesNotMatch(all, new RegExp(old.code));
      const [stale] = await db
        .select()
        .from(outbox)
        .where(eq(outbox.id, old.outboxId));
      assert.equal(stale!.status, "FAILED");
      assert.equal(stale!.errorMessage, "PAYMENT_EMAIL_TOO_OLD");
    } finally {
      fetchMock.mock.restore();
      process.env.ENABLE_PAYMENT_EMAIL = enabled;
      env.RESEND_API_KEY = key;
      await db
        .delete(outbox)
        .where(inArray(sql<string>`${outbox.payload}->>'orderId'`, ids));
      await db.delete(tickets).where(inArray(tickets.orderId, ids));
      await db.delete(orders).where(inArray(orders.id, ids));
      await sqlClient.end();
    }
  },
);
