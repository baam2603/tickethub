import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { EventStatus, PayoutStatus } from "@tickethub/shared";
import { createPayoutServices } from "../src/contexts/payout/payout.composition";
import { PayoutDomainError } from "../src/contexts/payout/domain/payout.errors";
import { db, sqlClient } from "../src/database/db";
import {
  auditLog,
  events,
  orders,
  payouts,
  reconciliationCases,
  reconciliationReports,
  refunds,
  transactions,
  users,
} from "../src/database/schema";

describe("Payout commands against the real database", () => {
  const { commands, queries, reconciliationCommands } = createPayoutServices();
  const eventIds: string[] = [];
  const orderIds: string[] = [];
  const gatewayRows = new Map<string, string[]>();
  let organizerId = "";
  let organizerUserId = "";
  let adminId = "";

  async function newEvent() {
    const start = new Date(Date.now() + 10 * 24 * 3600 * 1000);
    const [evt] = await db
      .insert(events)
      .values({
        organizerId,
        title: "Payout DB Test",
        slug: `payout-${randomUUID().slice(0, 8)}`,
        description: "d",
        category: "Am nhac",
        bannerUrl: "https://cdn.tickethub.vn/b.webp",
        venueName: "v",
        venueAddress: "a",
        city: "Ha Noi",
        startTime: start,
        endTime: new Date(start.getTime() + 3600_000),
        gateOpeningTime: start,
        status: EventStatus.ENDED,
      })
      .returning();
    eventIds.push(evt!.id);
    return evt!.id;
  }

  async function paidOrder(
    eventId: string,
    amount: number,
    status = "PAID",
    sold = true,
  ) {
    const [o] = await db
      .insert(orders)
      .values({
        orderCode: `PO${randomUUID().replace(/-/g, "").slice(0, 14)}`,
        userId: adminId,
        eventId,
        totalAmount: String(amount),
        finalAmount: String(amount),
        status: status as "PAID",
        paidAt: sold ? new Date() : null,
        expiresAt: new Date(Date.now() + 300_000),
      })
      .returning();
    orderIds.push(o!.id);
    const ref = `PC${randomUUID().replace(/-/g, "")}`;
    const number = String(Math.floor(Math.random() * 1e14) + 1);
    await db.insert(transactions).values({
      orderId: o!.id,
      transactionRef: ref,
      providerTxNumber: number,
      amount: String(amount),
      status: "SUCCESS",
      idempotencyKey: randomUUID(),
    });
    gatewayRows.set(eventId, [
      ...(gatewayRows.get(eventId) ?? []),
      `${ref},${number},${amount * 100},01`,
    ]);
    return o!.id;
  }

  /** Nhập báo cáo VNPay khớp đúng các khoản thu đã tạo. */
  const reconcile = (eventId: string) =>
    reconciliationCommands.importReport(
      eventId,
      [
        "vnp_TxnRef,vnp_TransactionNo,vnp_Amount,vnp_TransactionType",
        ...(gatewayRows.get(eventId) ?? []),
      ].join("\n"),
    );

  before(async () => {
    const profile = await db.query.organizerProfiles.findFirst();
    const user = await db.query.users.findFirst({
      where: eq(users.email, "admin@tickethub.vn"),
    });
    assert.ok(profile && user, "seed data required");
    organizerId = profile.id;
    organizerUserId = profile.userId;
    adminId = user.id;
  });

  after(async () => {
    if (orderIds.length) {
      await db.delete(refunds).where(inArray(refunds.orderId, orderIds));
      await db
        .delete(transactions)
        .where(inArray(transactions.orderId, orderIds));
      await db.delete(orders).where(inArray(orders.id, orderIds));
    }
    if (eventIds.length) {
      const rows = await db
        .select({ id: payouts.id })
        .from(payouts)
        .where(inArray(payouts.eventId, eventIds));
      if (rows.length) {
        await db.delete(auditLog).where(
          inArray(
            auditLog.targetId,
            rows.map((r) => r.id),
          ),
        );
      }
      await db.delete(payouts).where(inArray(payouts.eventId, eventIds));
      await db
        .delete(reconciliationCases)
        .where(inArray(reconciliationCases.eventId, eventIds));
      await db
        .delete(reconciliationReports)
        .where(inArray(reconciliationReports.eventId, eventIds));
      await db.delete(auditLog).where(inArray(auditLog.targetId, eventIds));
      await db.delete(events).where(inArray(events.id, eventIds));
    }
    await sqlClient.end();
  });

  it("generates a payout net of refunds, then updates the same row on regenerate", async () => {
    const eventId = await newEvent();
    const o1 = await paidOrder(eventId, 1_000_000);
    await paidOrder(eventId, 500_000, "REFUNDED");
    await db.insert(refunds).values({
      orderId: o1,
      amount: "200000",
      reason: "test",
      status: "COMPLETED",
      idempotencyKey: `payout-test-${randomUUID()}`,
    });

    // Chưa đối soát thì lệnh bị giữ.
    const first = await commands.generatePayout(eventId, adminId);
    assert.equal(first.status, PayoutStatus.HOLD);
    assert.equal(first.totalRevenue, 1_500_000);
    assert.equal(first.refundDeduction, 200_000);
    // retained 1.3M: platform 5% = 65k; gateway 1.5% of gross 1.5M = 22.5k
    assert.equal(first.platformFee, 65_000);
    assert.equal(first.gatewayFee, 22_500);
    assert.equal(first.netPayout, 1_300_000 - 65_000 - 22_500);

    await paidOrder(eventId, 500_000);
    const second = await commands.generatePayout(eventId, adminId);
    assert.equal(second.id, first.id);
    assert.equal(second.totalRevenue, 2_000_000);
  });

  it("charges nothing for a late payment that never received tickets", async () => {
    const eventId = await newEvent();
    await paidOrder(eventId, 1_000_000);
    for (const status of ["REFUNDED", "PAYMENT_EXPIRED_REFUND_PENDING"]) {
      const late = await paidOrder(eventId, 500_000, status, false);
      await db.insert(refunds).values({
        orderId: late,
        amount: "500000",
        reason: "PAYMENT_EXPIRED",
        status: "COMPLETED",
        idempotencyKey: `payout-test-${randomUUID()}`,
      });
    }
    const payout = await commands.generatePayout(eventId, adminId);
    assert.equal(payout.totalRevenue, 1_000_000);
    assert.equal(payout.refundDeduction, 0);
    assert.equal(payout.gatewayFee, 15_000);
    assert.equal(payout.netPayout, 1_000_000 - 50_000 - 15_000);
  });

  it("refuses to settle an event that is still open", async () => {
    const eventId = await newEvent();
    await db
      .update(events)
      .set({ status: EventStatus.PUBLISHED })
      .where(eq(events.id, eventId));
    await assert.rejects(
      () => commands.generatePayout(eventId, adminId),
      (e: unknown) =>
        e instanceof PayoutDomainError &&
        e.code === "EVENT_NOT_CLOSED_FOR_SETTLEMENT",
    );
  });

  it("rejects unknown events and unknown payouts", async () => {
    await assert.rejects(
      () => commands.generatePayout(randomUUID(), adminId),
      (e: unknown) => e instanceof PayoutDomainError && e.kind === "NOT_FOUND",
    );
    await assert.rejects(
      () => commands.approvePayout(randomUUID(), adminId),
      (e: unknown) =>
        e instanceof PayoutDomainError &&
        e.message.startsWith("PAYOUT_NOT_FOUND"),
    );
  });

  it("holds, approves exactly once, writes audit logs and blocks later changes", async () => {
    const eventId = await newEvent();
    await paidOrder(eventId, 100_000);
    await reconcile(eventId);
    const payout = await commands.generatePayout(eventId, adminId);

    const held = await commands.holdPayout(
      payout.id,
      "Khieu nai",
      adminId,
      "1.2.3.4",
      "ua",
    );
    assert.equal(held.status, PayoutStatus.HOLD);
    assert.equal(held.holdReason, "Khieu nai");

    await commands.releasePayout(payout.id, "Da giai quyet", adminId);

    const approved = await commands.approvePayout(
      payout.id,
      adminId,
      "1.2.3.4",
      "ua",
    );
    assert.equal(approved.status, PayoutStatus.PAID_OUT);
    assert.equal(approved.approvedBy, adminId);
    assert.ok(approved.message);

    const logs = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.targetId, payout.id));
    assert.deepEqual(logs.map((l) => l.action).sort(), [
      "APPROVE_PAYOUT",
      "GENERATE_PAYOUT",
      "HOLD_PAYOUT",
      "RELEASE_PAYOUT",
    ]);
    assert.equal(
      logs.find((l) => l.action === "APPROVE_PAYOUT")?.ipAddress,
      "1.2.3.4",
    );

    const codeOf = async (work: Promise<unknown>) => {
      try {
        await work;
      } catch (e) {
        return e instanceof PayoutDomainError
          ? e.message.split(":")[0]
          : "OTHER";
      }
      return "NONE";
    };
    assert.equal(
      await codeOf(commands.approvePayout(payout.id, adminId)),
      "ONLY_PENDING_PAYOUT_CAN_BE_APPROVED",
    );
    assert.equal(
      await codeOf(commands.holdPayout(payout.id, "x", adminId)),
      "CANNOT_HOLD_PAID_OUT",
    );
    assert.equal(
      await codeOf(commands.recalculatePayout(payout.id, adminId)),
      "PAYOUT_ALREADY_PAID_OUT",
    );
    assert.equal(
      await codeOf(commands.generatePayout(eventId, adminId)),
      "PAYOUT_ALREADY_PAID_OUT",
    );
  });

  it("lets only one of two concurrent approvals win", async () => {
    const eventId = await newEvent();
    await paidOrder(eventId, 100_000);
    await reconcile(eventId);
    const payout = await commands.generatePayout(eventId, adminId);

    const results = await Promise.allSettled([
      commands.approvePayout(payout.id, adminId),
      commands.approvePayout(payout.id, adminId),
    ]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    const logs = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.targetId, payout.id));
    assert.equal(logs.filter((l) => l.action === "APPROVE_PAYOUT").length, 1);
  });

  it("lists payouts for admin and scopes the organizer list to their own profile", async () => {
    const eventId = await newEvent();
    await paidOrder(eventId, 100_000);
    const payout = await commands.generatePayout(eventId, adminId);

    const adminList = await queries.getAdminPayouts({
      eventId,
      page: 1,
      limit: 20,
    } as never);
    assert.equal(adminList.meta.total, 1);
    assert.equal(adminList.items[0]?.id, payout.id);

    const mine = await queries.getOrganizerPayouts(
      organizerUserId,
      {} as never,
    );
    assert.ok(mine.items.some((i) => i.id === payout.id));

    await assert.rejects(
      () => queries.getOrganizerPayouts(randomUUID(), {} as never),
      (e: unknown) =>
        e instanceof PayoutDomainError &&
        e.code === "ORGANIZER_PROFILE_REQUIRED" &&
        e.structured,
    );
  });
});
