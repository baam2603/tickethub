import "reflect-metadata";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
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
import {
  adminSettlementExports,
  auditLog,
  events,
  orders,
  organizerProfiles,
  outbox,
  payouts,
  reconciliationReports,
  reconciliationCases,
  refunds,
  transactions,
  users,
} from "../src/database/schema";
import { PayoutModule } from "../src/contexts/payout/payout.module";
import { createPayoutServices } from "../src/contexts/payout/payout.composition";
import { PAYOUT_APPROVAL_RETRY } from "../src/contexts/payout/domain/approval-intent";

const services = createPayoutServices();
const processPayoutApprovalRetry = () => services.approvalRetries.process();
const processAdminSettlementExport = () => services.exportJobs.process();

const jwt = new JwtService({ secret: env.JWT_SECRET });
@Module({ imports: [PayoutModule] })
class SettlementTestModule {}

async function refreshReportViews() {
  await db.execute(
    sql`REFRESH MATERIALIZED VIEW CONCURRENTLY mv_admin_settlement_daily`,
  );
  return true;
}

const header = "vnp_TxnRef,vnp_TransactionNo,vnp_Amount,vnp_TransactionType";
const csv = (...rows: string[]) => [header, ...rows].join("\r\n") + "\r\n";

describe("W06 BE2: đối soát VNPay và quyết toán UC11 qua HTTP", () => {
  const createdUsers: string[] = [];
  const createdEvents: string[] = [];
  const createdProfiles: string[] = [];
  let app: NestFastifyApplication;
  let base: string;
  let admin: string;
  let buyer: string;
  let organizer: string;
  let otherOrganizer: string;
  let eventId: string;
  let otherEvent: string;
  let orderId: string;
  let lateOrderId = "";
  let paymentRef: string;
  let paymentNumber: string;
  let refundNumber: string;
  let report: string;
  const now = new Date();
  const reconciliation = services.reconciliationCommands;

  async function http(
    path: string,
    options: {
      method?: string;
      body?: Record<string, unknown>;
      actor?: string;
      role?: string;
    } = {},
  ) {
    return fetch(base + "/api/v1" + path, {
      method: options.method ?? "GET",
      headers: {
        authorization:
          "Bearer " +
          (await jwt.signAsync({
            sub: options.actor ?? admin,
            role: options.role ?? "ADMIN",
            tokenType: "access",
          })),
        ...(options.body ? { "content-type": "application/json" } : {}),
      },
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      signal: AbortSignal.timeout(10_000),
    });
  }

  async function makeUser(role: "ADMIN" | "ORGANIZER" | "BUYER") {
    const [created] = await db
      .insert(users)
      .values({
        email: `w06-${randomUUID()}@example.com`,
        fullName: "UC11 Fixture",
        phone: "0912345678",
        passwordHash: "test",
        role,
        status: "ACTIVE",
      })
      .returning({ id: users.id });
    createdUsers.push(created!.id);
    return created!.id;
  }

  async function makeEvent(owner: string, endTime: Date) {
    const [profile] = await db
      .insert(organizerProfiles)
      .values({
        userId: owner,
        organizationName: "UC11 Organizer",
        taxCode: randomUUID(),
        businessLicenseUrl: "https://example.com/license",
        representativeName: "UC11",
        status: "VERIFIED",
      })
      .returning({ id: organizerProfiles.id });
    createdProfiles.push(profile!.id);
    const [event] = await db
      .insert(events)
      .values({
        organizerId: profile!.id,
        title: "UC11 Event",
        slug: `w06-${randomUUID()}`,
        description: "UC11",
        category: "CONCERT",
        bannerUrl: "https://example.com/event",
        venueName: "UC11",
        venueAddress: "UC11",
        city: "+UC11",
        startTime: new Date(now.getTime() - 86_400_000),
        endTime,
        gateOpeningTime: now,
        status: "PUBLISHED",
      })
      .returning({ id: events.id });
    createdEvents.push(event!.id);
    return event!.id;
  }

  before(async () => {
    assert.match(new URL(env.DATABASE_URL).pathname, /_test$/);
    admin = await makeUser("ADMIN");
    buyer = await makeUser("BUYER");
    organizer = await makeUser("ORGANIZER");
    otherOrganizer = await makeUser("ORGANIZER");
    eventId = await makeEvent(organizer, new Date(now.getTime() - 60_000));
    otherEvent = await makeEvent(
      otherOrganizer,
      new Date(now.getTime() + 86_400_000),
    );

    const [order] = await db
      .insert(orders)
      .values({
        orderCode: `W06-${randomUUID().slice(0, 24)}`,
        userId: buyer,
        eventId,
        totalAmount: "120000",
        discountAmount: "20000",
        finalAmount: "100000",
        expiresAt: now,
        paidAt: now,
        status: "PAID",
      })
      .returning({ id: orders.id });
    orderId = order!.id;
    paymentRef = `BE2${randomUUID().replaceAll("-", "")}`;
    paymentNumber = String(Date.now());
    refundNumber = String(Date.now() + 1);
    await db.insert(transactions).values({
      orderId,
      transactionRef: paymentRef,
      providerTxNumber: paymentNumber,
      amount: "100000",
      status: "SUCCESS",
      payDate: now,
      idempotencyKey: randomUUID(),
    });
    await db.insert(refunds).values(
      [12000, 8000].map((amount) => ({
        orderId,
        amount: String(amount),
        status: "COMPLETED" as const,
        providerRefundRef: refundNumber,
        processedAt: now,
        reason: "Partial refund",
        idempotencyKey: randomUUID(),
      })),
    );
    report = csv(
      `${paymentRef},${paymentNumber},10000000,01`,
      `${paymentRef},${refundNumber},2000000,03`,
    );
    app = await NestFactory.create<NestFastifyApplication>(
      SettlementTestModule,
      new FastifyAdapter(),
      { logger: false },
    );
    await app.listen(0, "127.0.0.1");
    base = await app.getUrl();
  });

  after(async () => {
    await app?.close();
    if (createdEvents.length) {
      const settlementIds = await db
        .delete(payouts)
        .where(inArray(payouts.eventId, createdEvents))
        .returning({ id: payouts.id });
      await db.delete(outbox).where(
        and(
          eq(outbox.eventType, PAYOUT_APPROVAL_RETRY),
          inArray(
            sql<string>`${outbox.payload}->>'payoutId'`,
            settlementIds.map(({ id }) => id),
          ),
        ),
      );
      await db
        .delete(auditLog)
        .where(
          inArray(auditLog.targetId, [
            ...createdEvents,
            ...settlementIds.map(({ id }) => id),
          ]),
        );
      await db
        .delete(reconciliationCases)
        .where(inArray(reconciliationCases.eventId, createdEvents));
      await db
        .delete(reconciliationReports)
        .where(inArray(reconciliationReports.eventId, createdEvents));
      if (lateOrderId) {
        await db.delete(refunds).where(eq(refunds.orderId, lateOrderId));
        await db.delete(orders).where(eq(orders.id, lateOrderId));
      }
      if (orderId) {
        await db.delete(refunds).where(eq(refunds.orderId, orderId));
        await db.delete(transactions).where(eq(transactions.orderId, orderId));
        await db.delete(orders).where(eq(orders.id, orderId));
      }
      await db.delete(events).where(inArray(events.id, createdEvents));
    }
    if (createdProfiles.length)
      await db
        .delete(organizerProfiles)
        .where(inArray(organizerProfiles.id, createdProfiles));
    if (createdUsers.length) {
      await db
        .delete(adminSettlementExports)
        .where(inArray(adminSettlementExports.requestedBy, createdUsers));
      await db.delete(users).where(inArray(users.id, createdUsers));
    }
    if (createdEvents.length) await refreshReportViews();
    await sqlClient.end();
  });

  it("liệt kê giao dịch và khoản hoàn trước khi có báo cáo đối soát", async () => {
    const path = "/admin/transactions";
    assert.equal((await fetch(base + "/api/v1" + path)).status, 401);
    assert.equal(
      (await http(path, { actor: buyer, role: "BUYER" })).status,
      403,
    );
    assert.equal((await http(path, { actor: buyer })).status, 403);
    assert.equal((await http(path + "?limit=101")).status, 400);
    const beforeReport = await http(
      `/admin/reconciliations?eventId=${eventId}`,
    );
    assert.equal((await beforeReport.json()).data.report, null);

    const [otherOrder] = await db
      .insert(orders)
      .values({
        orderCode: `W06-${randomUUID().slice(0, 24)}`,
        userId: buyer,
        eventId: otherEvent,
        totalAmount: "7000",
        finalAmount: "7000",
        expiresAt: now,
        status: "PAID",
      })
      .returning({ id: orders.id });
    assert.ok(otherOrder);
    const [otherRefund] = await db
      .insert(refunds)
      .values({
        orderId: otherOrder.id,
        status: "PENDING",
        amount: "7000",
        reason: "Khoản hoàn của đơn khác",
        idempotencyKey: randomUUID(),
      })
      .returning({ id: refunds.id });
    assert.ok(otherRefund);

    const response = await http(
      `${path}?q=${paymentRef.toLowerCase()}&status=SUCCESS`,
    );
    await db.delete(refunds).where(eq(refunds.id, otherRefund.id));
    await db.delete(orders).where(eq(orders.id, otherOrder.id));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const { data } = await response.json();
    assert.equal(data.items.length, 1);
    const row = data.items[0];
    assert.equal(row.orderStatus, "PAID");
    assert.equal(row.status, "SUCCESS");
    assert.equal(row.amount, 100_000);
    assert.equal(row.payDate, now.toISOString());
    assert.deepEqual(row.refundAmounts, {
      PENDING: null,
      PROCESSING: null,
      COMPLETED: 20_000,
      FAILED: null,
    });
    assert.ok(!("rawCallback" in row) && !("userId" in row));
    assert.deepEqual(
      (await (await http(`${path}?q=${paymentNumber}`)).json()).data.items,
      [row],
    );
    assert.deepEqual(
      (await (await http(`${path}?q=${row.orderCode}`)).json()).data.items,
      [row],
    );
    assert.deepEqual(
      (await (await http(`${path}?q=${row.orderCode}&status=FAILED`)).json())
        .data.items,
      [],
    );

    const [attempt] = await db
      .insert(transactions)
      .values({
        orderId,
        transactionRef: randomUUID(),
        amount: "100000",
        status: "PENDING",
        idempotencyKey: randomUUID(),
        createdAt: new Date(now.getTime() + 1_000),
      })
      .returning({ id: transactions.id });
    const [refund] = await db
      .insert(refunds)
      .values({
        orderId,
        status: "PENDING",
        amount: "3500",
        reason: "Theo dõi yêu cầu hoàn",
        idempotencyKey: randomUUID(),
      })
      .returning({ id: refunds.id });
    try {
      const paged = `${path}?q=${row.orderCode}&limit=1`;
      const first = (await (await http(paged)).json()).data;
      assert.equal(first.items[0].status, "PENDING");
      assert.equal(first.items[0].refundAmounts.PENDING, 3500);
      assert.equal(first.items[0].refundAmounts.COMPLETED, 20_000);
      assert.deepEqual(first.meta, { page: 1, limit: 1, hasMore: true });
      const second = (await (await http(paged + "&page=2")).json()).data;
      assert.equal(second.items[0].id, row.id);
      assert.deepEqual(second.meta, { page: 2, limit: 1, hasMore: false });

      await db
        .update(refunds)
        .set({ status: "PROCESSING" })
        .where(eq(refunds.id, refund!.id));
      const updated = (await (await http(paged)).json()).data.items[0];
      assert.equal(updated.refundAmounts.PENDING, null);
      assert.equal(updated.refundAmounts.PROCESSING, 3500);
    } finally {
      await db.delete(refunds).where(eq(refunds.id, refund!.id));
      await db.delete(transactions).where(eq(transactions.id, attempt!.id));
    }
  });

  it("yêu cầu ADMIN và chỉ chốt sự kiện đã qua giờ kết thúc", async () => {
    assert.equal(
      (
        await http(`/admin/events/${eventId}/end`, {
          method: "POST",
          actor: organizer,
          role: "ORGANIZER",
        })
      ).status,
      403,
    );
    assert.equal(
      (await http(`/admin/events/${otherEvent}/end`, { method: "POST" }))
        .status,
      409,
    );
    assert.equal(
      (
        await http("/admin/payouts/generate", {
          method: "POST",
          body: { eventId },
        })
      ).status,
      409,
    );
    assert.equal(
      (await http(`/admin/events/${eventId}/end`, { method: "POST" })).status,
      200,
    );
    const empty = await http(`/admin/reconciliations?eventId=${eventId}`);
    assert.equal((await empty.json()).data.report, null);
  });

  it("phân loại sai số, khoản thanh toán thiếu và bản ghi mồ côi, giữ lệnh chi trả", async () => {
    const first = await reconciliation.importReport(eventId, report);
    assert.equal(first.discrepancyCount, 0);
    const create = await http("/admin/payouts/generate", {
      method: "POST",
      body: { eventId },
    });
    assert.equal(create.status, 200);
    const { data: payout } = await create.json();
    assert.equal(payout.status, "PENDING");
    assert.equal(payout.netPayout, 74_500);

    const mismatch = csv(
      `${paymentRef},${paymentNumber},9000000,01`,
      "ORPHAN,998,100000,01",
      `${paymentRef},${refundNumber},2000000,02`,
    );
    const imported = await reconciliation.importReport(eventId, mismatch);
    assert.equal(imported.discrepancyCount, 3);
    assert.ok(imported.investigationId);
    const repeated = await reconciliation.importReport(eventId, mismatch);
    assert.equal(repeated.reused, true);
    assert.equal(repeated.investigationId, imported.investigationId);
    const root = `/admin/reconciliations/${eventId}/investigations`;
    assert.equal(
      (
        await http(root + "/resolve", {
          method: "POST",
          body: { reason: "Chưa sạch" },
        })
      ).status,
      409,
    );
    await assert.rejects(
      reconciliation.importReport(eventId, csv("INVALID,12,0,01")),
      /INVALID_VNPAY_REPORT_ROW/,
    );
    const response = await http(
      `/admin/reconciliations?eventId=${eventId}&status=ORPHAN_TRANSACTION&limit=1`,
    );
    const { data } = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.report.discrepancyCount, 3);
    assert.equal(data.summary.mismatchedCount, 3);
    assert.equal(data.items[0].issue, "LOCAL_TRANSACTION_MISSING");
    assert.equal(data.meta.total, 1);
    assert.equal(
      (await http(`/admin/payouts/${payout.id}/approve`, { method: "POST" }))
        .status,
      409,
    );
    assert.equal(
      (
        await http(`/admin/payouts/${payout.id}/release`, {
          method: "POST",
          body: { reason: "Đã rà soát" },
        })
      ).status,
      409,
    );
    assert.equal(
      (await reconciliation.importReport(eventId, report)).discrepancyCount,
      0,
    );
    const history = await http(root);
    assert.equal((await history.json()).data.items.length, 1);
    const evidence = await http(
      root + "/" + imported.investigationId + "?limit=1",
    );
    const details = (await evidence.json()).data;
    const fullEvidence = await http(root + "/" + imported.investigationId);
    assert.ok(
      (await fullEvidence.json()).data.items.some(
        (item: { issue: string }) =>
          item.issue === "REFUND_TRANSACTION_TYPE_MISMATCH",
      ),
    );
    assert.equal(details.items.length, 1);
    assert.equal(details.meta.hasMore, true);
    const blocked = await http(`/admin/payouts/${payout.id}/release`, {
      method: "POST",
      body: { reason: "Thiếu kết luận điều tra" },
    });
    assert.equal(blocked.status, 409);
    const resolved = await http(root + "/resolve", {
      method: "POST",
      body: { reason: "Đã xác minh báo cáo sửa" },
    });
    assert.equal(resolved.status, 200);
    assert.equal((await resolved.json()).data.resolvedCount, 1);
    const released = await http(`/admin/payouts/${payout.id}/release`, {
      method: "POST",
      body: { reason: "Đã rà soát báo cáo VNPay" },
    });
    assert.equal(released.status, 200);
    assert.equal((await released.json()).data.status, "PENDING");
  });

  it("chặn dữ liệu hết hiệu lực, duyệt đúng một lần và chỉ hiển thị cho BTC sở hữu", async () => {
    await db.insert(refunds).values({
      orderId,
      amount: "10000",
      status: "PENDING",
      reason: "New refund",
      idempotencyKey: randomUUID(),
    });
    const [pendingPayment] = await db
      .insert(transactions)
      .values({
        orderId,
        amount: "100000",
        status: "PENDING",
        transactionRef: "BE2" + randomUUID().replaceAll("-", ""),
        idempotencyKey: randomUUID(),
        rawCallback: { vnp_ResponseCode: "00", vnp_TransactionStatus: "00" },
      })
      .returning({ id: transactions.id });
    const listing = await http(`/admin/payouts?eventId=${eventId}`);
    const { data } = await listing.json();
    const payout = data.items[0];
    assert.equal(
      (await http(`/admin/payouts/${payout.id}/approve`, { method: "POST" }))
        .status,
      409,
    );
    assert.equal(
      (await reconciliation.importReport(eventId, report)).discrepancyCount,
      2,
    );
    const pendingReport = await http(
      `/admin/reconciliations?eventId=${eventId}&status=MISSING_TRANSACTION`,
    );
    assert.ok(
      (await pendingReport.json()).data.items.some(
        (row: { issue: string }) =>
          row.issue === "VERIFIED_PAYMENT_NOT_SETTLED",
      ),
    );
    await db
      .delete(transactions)
      .where(eq(transactions.id, pendingPayment!.id));
    await db
      .delete(refunds)
      .where(and(eq(refunds.status, "PENDING"), eq(refunds.orderId, orderId)));
    assert.equal(
      (await reconciliation.importReport(eventId, report)).discrepancyCount,
      0,
    );
    const resolved = await http(
      `/admin/reconciliations/${eventId}/investigations/resolve`,
      {
        method: "POST",
        body: { reason: "Đã xác minh giao dịch và hoàn tiền" },
      },
    );
    assert.equal(resolved.status, 200);
    assert.equal(
      (
        await http(`/admin/payouts/${payout.id}/release`, {
          method: "POST",
          body: { reason: "Đã giải quyết hoàn tiền" },
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await http(`/admin/payouts/${payout.id}/hold`, {
          method: "POST",
          body: { reason: "Khiếu nại đang xử lý" },
        })
      ).status,
      200,
    );
    const recalculated = await http(`/admin/payouts/${payout.id}/recalculate`, {
      method: "POST",
    });
    assert.equal(recalculated.status, 200);
    const held = (await recalculated.json()).data;
    assert.equal(held.status, "HOLD");
    assert.equal(held.holdReason, "Khiếu nại đang xử lý");
    assert.equal(
      (await http(`/admin/payouts/${payout.id}/approve`, { method: "POST" }))
        .status,
      409,
    );
    assert.equal(
      (
        await http(`/admin/payouts/${payout.id}/release`, {
          method: "POST",
          body: { reason: "Khiếu nại đã giải quyết" },
        })
      ).status,
      200,
    );
    const approvalPath = `/admin/payouts/${payout.id}/approve`;
    await sqlClient`CREATE FUNCTION w06_approval_rollback_fixture() RETURNS trigger AS $$
      BEGIN
        IF NEW.status = 'PAID_OUT' THEN RAISE EXCEPTION 'fixture rollback' USING ERRCODE = '40001'; END IF;
        RETURN NEW;
      END;
    $$ LANGUAGE plpgsql`;
    try {
      await sqlClient`CREATE TRIGGER w06_fixture BEFORE UPDATE ON payouts
        FOR EACH ROW EXECUTE FUNCTION w06_approval_rollback_fixture()`;
      const queued = await http(approvalPath, { method: "POST" });
      assert.equal(queued.status, 503);
      assert.equal((await queued.json()).message, "PAYOUT_APPROVAL_QUEUED");
      await processPayoutApprovalRetry();
      const [job] = await db
        .select()
        .from(outbox)
        .where(eq(outbox.eventType, PAYOUT_APPROVAL_RETRY));
      assert.equal(job?.status, "PENDING");
      assert.equal(job?.retryCount, 2);
      assert.ok(job);
      await db
        .update(outbox)
        .set({ nextRetryAt: new Date(0) })
        .where(eq(outbox.id, job.id));
      assert.equal(await processPayoutApprovalRetry(), true);
      const [failed] = await db
        .select()
        .from(outbox)
        .where(eq(outbox.id, job.id));
      assert.equal(failed?.status, "FAILED");
      assert.equal(failed?.retryCount, 3);
      const [stillPending] = await db
        .select()
        .from(payouts)
        .where(eq(payouts.id, payout.id));
      assert.equal(stillPending?.status, "PENDING");
      assert.equal((await http(approvalPath, { method: "POST" })).status, 503);
    } finally {
      await sqlClient`DROP TRIGGER IF EXISTS w06_fixture ON payouts`;
      await sqlClient`DROP FUNCTION w06_approval_rollback_fixture()`;
    }
    const processed = await Promise.all([
      processPayoutApprovalRetry(),
      processPayoutApprovalRetry(),
    ]);
    assert.deepEqual(processed.sort(), [false, true]);
    assert.equal((await http(approvalPath, { method: "POST" })).status, 409);
    const logs = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.targetId, payout.id));
    assert.equal(
      logs.filter((entry) => entry.action === "APPROVE_PAYOUT").length,
      1,
    );
    assert.equal(
      (
        await http(`/admin/payouts/${payout.id}/recalculate`, {
          method: "POST",
        })
      ).status,
      409,
    );
    const owner = await http("/organizer/payouts", {
      actor: organizer,
      role: "ORGANIZER",
    });
    assert.equal((await owner.json()).data.items[0].status, "PAID_OUT");
    const other = await http("/organizer/payouts", {
      actor: otherOrganizer,
      role: "ORGANIZER",
    });
    assert.equal((await other.json()).data.items.length, 0);
  });

  it("tổng hợp số liệu theo bộ lọc và xuất CSV an toàn", async () => {
    const [late] = await db
      .insert(orders)
      .values({
        orderCode: `W06L-${randomUUID().slice(0, 20)}`,
        userId: buyer,
        eventId,
        totalAmount: "500000",
        finalAmount: "500000",
        expiresAt: now,
        status: "REFUNDED",
      })
      .returning({ id: orders.id });
    lateOrderId = late!.id;
    await db.insert(refunds).values({
      orderId: late!.id,
      amount: "500000",
      status: "COMPLETED",
      processedAt: now,
      reason: "PAYMENT_EXPIRED",
      idempotencyKey: randomUUID(),
    });
    let refreshed = false;
    for (let index = 0; index < 10 && !refreshed; index++) {
      refreshed = await refreshReportViews();
      if (!refreshed) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(refreshed, true);
    const date = new Date(now.getTime() + 7 * 3_600_000)
      .toISOString()
      .slice(0, 10);
    const path = `/admin/settlement-report?fromDate=${date}&toDate=${date}&groupBy=city&city=%2BUC11&provider=VNPAY`;
    const response = await http(path);
    assert.equal(response.status, 200);
    const { data } = await response.json();
    assert.equal(Number(data.items[0].paidRevenue), 100_000);
    assert.equal(Number(data.items[0].refundedAmount), 20_000);
    const exported = await http(path + "&format=csv");
    assert.equal(exported.status, 200);
    assert.match(exported.headers.get("content-type") ?? "", /^text\/csv/);
    assert.match(await exported.text(), /"'\+UC11",100000/);
  });
  it("tạo Excel nền, chỉ người tạo được tải và từ chối ADMIN đã khóa", async () => {
    const date = new Date(now.getTime() + 7 * 3_600_000)
      .toISOString()
      .slice(0, 10);
    const root = "/admin/settlement-report/exports";
    const created = await http(root, {
      method: "POST",
      body: {
        fromDate: date,
        toDate: date,
        groupBy: "city",
        city: "+UC11",
        format: "xlsx",
      },
    });
    assert.equal(created.status, 202);
    const { data: job } = await created.json();
    const path = `${root}/${job.id}/download`;
    assert.equal((await http(path)).status, 409);
    assert.deepEqual(
      await Promise.all([
        processAdminSettlementExport(),
        processAdminSettlementExport(),
      ]).then((runs) => runs.sort()),
      [false, true],
    );
    const outsider = await makeUser("ADMIN");
    assert.equal((await http(path, { actor: outsider })).status, 404);
    const list = await http(root);
    assert.equal((await list.json()).data.items[0].status, "COMPLETED");
    const result = await http(path);
    assert.equal(result.status, 200);
    assert.match(result.headers.get("content-type") ?? "", /spreadsheetml/);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await result.arrayBuffer());
    assert.equal(book.getWorksheet("UC11")!.getCell("A2").value, "+UC11");
    assert.equal(book.getWorksheet("UC11")!.getCell("B2").value, "100000.00");
    await db.update(users).set({ status: "LOCKED" }).where(eq(users.id, admin));
    assert.equal((await http(path)).status, 403);
  });

  it("thử lại lỗi rollback đã xác nhận và giữ nguyên lỗi nghiệp vụ", async () => {
    const attempt = (failures: unknown[]) => {
      let calls = 0;
      const { commands } = createPayoutServices({
        uow: {
          run: async <T>() => {
            const failure = failures[calls++];
            if (failure) throw failure;
            return "OK" as T;
          },
          isConfirmedRollback: (error: unknown) =>
            (error as { code?: string }).code === "40001",
          runApprovalJob: async () => null,
        },
      });
      return {
        result: commands.approvePayout(randomUUID(), randomUUID()),
        calls: () => calls,
      };
    };
    const rollback = Object.assign(new Error("Serialization failure"), {
      code: "40001",
    });
    const recovered = attempt([rollback, rollback]);
    assert.equal(await recovered.result, "OK");
    assert.equal(recovered.calls(), 3);
    const exhausted = attempt([rollback, rollback, rollback]);
    await assert.rejects(exhausted.result, /PAYOUT_APPROVAL_RETRY_EXHAUSTED/);
    assert.equal(exhausted.calls(), 3);
    const business = attempt([
      new Error("CLEAN_CURRENT_RECONCILIATION_REQUIRED"),
    ]);
    await assert.rejects(business.result, /CLEAN_CURRENT_RECONCILIATION/);
    assert.equal(business.calls(), 1);
  });
});
