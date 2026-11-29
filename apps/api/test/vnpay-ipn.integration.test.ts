import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { createBookingCommands } from "../src/contexts/booking/booking.composition";
import { VnpayGateway } from "../src/contexts/payment/infrastructure/vnpay.gateway";
import type { EventReadModel } from "../src/contexts/event/application/event-read-model";
import {
  OrderStatus,
  TransactionStatus,
  PaymentProvider,
  SeatStatus,
  EventStatus,
} from "@tickethub/shared";

import { env } from "../src/config/env.config";
import { db } from "../src/database/db";
import {
  events,
  users,
  orders,
  orderItems,
  transactions,
  ticketTypes,
  tickets,
  outbox,
  seats,
} from "../src/database/schema";

import { createPaymentUseCases } from "../src/contexts/payment/payment.composition";
import { toVnpayAmount } from "../src/contexts/payment/domain/vnpay-amount";

// Safety guard: never write integration fixtures to dev DB.

const cacheStub = {
  invalidate: async (_eventId: string): Promise<void> => {
    // Unit/integration test khong can xoa Redis cache that
  },
} as EventReadModel;

const targetDb = decodeURIComponent(
  new URL(env.DATABASE_URL).pathname.slice(1),
);

// Cho phep developer cau hinh ten database test rieng.
// Mac dinh van su dung tickethub_ipn_test.
const expectedTestDb =
  process.env.IPN_TEST_DB_NAME?.trim() || "tickethub_ipn_test";

const isValidExpectedDb = /^[a-z][a-z0-9_]*_test$/.test(expectedTestDb);
const isSafeTestDb = isValidExpectedDb && targetDb === expectedTestDb;

async function createFixture(expired = false) {
  const [user] = await db.select({ id: users.id }).from(users).limit(1);

  // Hang ve dung thuoc su kien PUBLISHED de thanh toan muon co the khoi phuc ve
  const [published] = await db
    .select({ tt: ticketTypes })
    .from(ticketTypes)
    .innerJoin(events, eq(ticketTypes.eventId, events.id))
    .where(
      and(
        eq(ticketTypes.isSeated, false),
        eq(events.status, EventStatus.PUBLISHED),
      ),
    )
    .limit(1);
  const tt = published?.tt;

  if (!user || !tt) {
    throw new Error(
      "Test DB needs seeded users and a GA ticket type of a PUBLISHED event",
    );
  }

  const id = randomUUID();
  const orderId = id;
  const transactionRef = "IPNTEST" + id.replace(/-/g, "");
  const orderCode = "IPN" + id.replace(/-/g, "").slice(0, 20);

  await db.transaction(async (tx) => {
    await tx.insert(orders).values({
      id: orderId,
      orderCode,
      userId: user.id,
      eventId: tt.eventId,
      totalAmount: tt.price,
      finalAmount: tt.price,
      status: OrderStatus.PENDING,
      expiresAt: new Date(Date.now() + (expired ? -60_000 : 300_000)),
    });

    await tx.insert(orderItems).values({
      orderId,
      ticketTypeId: tt.id,
      quantity: 1,
      unitPrice: tt.price,
      subtotal: tt.price,
    });

    await tx.insert(transactions).values({
      orderId,
      provider: PaymentProvider.VNPAY,
      transactionRef,
      amount: tt.price,
      status: TransactionStatus.PENDING,
      idempotencyKey: `ipn-test:${id}`,
    });

    await tx
      .update(ticketTypes)
      .set({
        heldCount: sql`${ticketTypes.heldCount} + 1`,
      })
      .where(eq(ticketTypes.id, tt.id));
  });

  return {
    userId: user.id,
    orderId,
    transactionRef,
    amount: toVnpayAmount(tt.price)!,
    ticketTypeId: tt.id,
    heldBefore: tt.heldCount,
    soldBefore: tt.soldCount,
  };
}

// Mock only the already-verified gateway result.
// Database transactions and inventory changes remain real.
function serviceWithVerifiedCallback(transactionRef: string, success: boolean) {
  const service = createPaymentUseCases(cacheStub).processIpn;

  Object.defineProperty(service, "gateway", {
    value: {
      verifyCallback: () => ({
        verified: true,
        success,
        transactionRef,
        providerTransactionId: "TESTPROVIDER001",
      }),
    },
  });

  return service;
}

async function readOrder(orderId: string) {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId));

  const [transaction] = await db
    .select()
    .from(transactions)
    .where(eq(transactions.orderId, orderId));

  return { order, transaction };
}

let originalCapacity: { id: string; capacity: number } | null = null;

if (!isSafeTestDb) {
  test.skip(`VNPay IPN integration tests skipped: database '${targetDb}' is not test database '${expectedTestDb}'. To run integration tests, point DATABASE_URL to a database ending in _test.`, () => {});
} else {
  // Cac test dung bo dem ban ve tich luy; nang suc chua de khoi phuc ve sau cleanup luon con cho
  before(async () => {
    const [row] = await db
      .select({ id: ticketTypes.id, capacity: ticketTypes.capacity })
      .from(ticketTypes)
      .innerJoin(events, eq(ticketTypes.eventId, events.id))
      .where(
        and(
          eq(ticketTypes.isSeated, false),
          eq(events.status, EventStatus.PUBLISHED),
        ),
      )
      .limit(1);
    if (row) {
      originalCapacity = row;
      await db
        .update(ticketTypes)
        .set({ capacity: 1_000_000 })
        .where(eq(ticketTypes.id, row.id));
    }
  });

  after(async () => {
    if (originalCapacity) {
      await db
        .update(ticketTypes)
        .set({ capacity: originalCapacity.capacity })
        .where(eq(ticketTypes.id, originalCapacity.id));
    }
  });

  test("Successful IPN updates payment once", async () => {
    const fixture = await createFixture();
    const service = serviceWithVerifiedCallback(fixture.transactionRef, true);

    const callback = {
      vnp_Amount: fixture.amount,
      vnp_ResponseCode: "00",
      vnp_TransactionStatus: "00",
    };

    const first = await service.process(callback);
    assert.equal(first, "APPLY_SUCCESS");

    const second = await service.process(callback);
    assert.equal(second, "ALREADY_PROCESSED");

    const { order, transaction } = await readOrder(fixture.orderId);

    assert.equal(order?.status, OrderStatus.PAID);
    assert.equal(transaction?.status, TransactionStatus.SUCCESS);

    // Kiem tra ve thuc su duoc tao sau thanh toan
    const issuedTickets = await db
      .select()
      .from(tickets)
      .where(eq(tickets.orderId, fixture.orderId));

    // Don hang GA mua 1 ve phai tao dung 1 ban ghi
    assert.equal(issuedTickets.length, 1);

    // Ve GA khong co ghe cu the
    assert.equal(issuedTickets[0]?.seatId, null);

    // Ma ve phai duoc tao
    assert.ok(issuedTickets[0]?.ticketCode.startsWith("TK"));

    const [tt] = await db
      .select()
      .from(ticketTypes)
      .where(eq(ticketTypes.id, fixture.ticketTypeId));

    assert.equal(tt?.heldCount, fixture.heldBefore);
    assert.equal(tt?.soldCount, fixture.soldBefore + 1);

    const emittedEvents = await db
      .select({ id: outbox.id })
      .from(outbox)
      .where(
        and(
          eq(outbox.eventType, "ORDER_PAID"),
          sql`${outbox.payload} ->> 'orderId' = ${fixture.orderId}`,
        ),
      );

    assert.equal(emittedEvents.length, 1);
  });

  test("Failed IPN releases GA hold", async () => {
    const fixture = await createFixture();
    const service = serviceWithVerifiedCallback(fixture.transactionRef, false);

    const result = await service.process({
      vnp_Amount: fixture.amount,
      vnp_ResponseCode: "24",
      vnp_TransactionStatus: "02",
    });

    assert.equal(result, "RECORD_FAILURE");

    const { order, transaction } = await readOrder(fixture.orderId);

    assert.equal(order?.status, OrderStatus.FAILED);
    assert.equal(transaction?.status, TransactionStatus.FAILED);

    const [tt] = await db
      .select()
      .from(ticketTypes)
      .where(eq(ticketTypes.id, fixture.ticketTypeId));

    assert.equal(tt?.heldCount, fixture.heldBefore);
    assert.equal(tt?.soldCount, fixture.soldBefore);
  });

  test("Late success IPN on a lapsed PENDING order restores the intact hold and issues the ticket", async () => {
    const fixture = await createFixture(true);
    const service = serviceWithVerifiedCallback(fixture.transactionRef, true);

    const result = await service.process({
      vnp_Amount: fixture.amount,
      vnp_ResponseCode: "00",
      vnp_TransactionStatus: "00",
    });

    assert.equal(result, "LATE_RESTORED");

    const { order, transaction } = await readOrder(fixture.orderId);
    assert.equal(order?.status, OrderStatus.PAID);
    assert.equal(transaction?.status, TransactionStatus.SUCCESS);

    const [tt] = await db
      .select()
      .from(ticketTypes)
      .where(eq(ticketTypes.id, fixture.ticketTypeId));
    assert.equal(tt?.heldCount, fixture.heldBefore);
    assert.equal(tt?.soldCount, fixture.soldBefore + 1);

    const issued = await db
      .select()
      .from(tickets)
      .where(eq(tickets.orderId, fixture.orderId));
    assert.equal(issued.length, 1);
  });

  test("Late failed IPN on a lapsed order is only flagged for review", async () => {
    const fixture = await createFixture(true);
    const service = serviceWithVerifiedCallback(fixture.transactionRef, false);

    const result = await service.process({
      vnp_Amount: fixture.amount,
      vnp_ResponseCode: "24",
      vnp_TransactionStatus: "02",
    });

    assert.equal(result, "MANUAL_REVIEW");
    const { order, transaction } = await readOrder(fixture.orderId);
    assert.equal(order?.status, OrderStatus.PENDING);
    assert.equal(transaction?.status, TransactionStatus.PENDING);
  });

  test("Concurrent duplicate IPNs update inventory only once", async () => {
    const fixture = await createFixture();

    const service = serviceWithVerifiedCallback(fixture.transactionRef, true);

    const callback = {
      vnp_Amount: fixture.amount,
      vnp_ResponseCode: "00",
      vnp_TransactionStatus: "00",
    };

    const results = await Promise.all([
      service.process(callback),
      service.process(callback),
    ]);

    assert.deepEqual(
      results.sort(),
      ["ALREADY_PROCESSED", "APPLY_SUCCESS"].sort(),
    );

    const { order, transaction } = await readOrder(fixture.orderId);

    assert.equal(order?.status, OrderStatus.PAID);
    assert.equal(transaction?.status, TransactionStatus.SUCCESS);

    const [tt] = await db
      .select()
      .from(ticketTypes)
      .where(eq(ticketTypes.id, fixture.ticketTypeId));

    assert.equal(tt?.heldCount, fixture.heldBefore);
    assert.equal(tt?.soldCount, fixture.soldBefore + 1);
  });

  test("Wrong VNPay amount does not change database state", async () => {
    const fixture = await createFixture();

    const service = serviceWithVerifiedCallback(fixture.transactionRef, true);

    const wrongAmount = (BigInt(fixture.amount) + 100n).toString();

    const result = await service.process({
      vnp_Amount: wrongAmount,
      vnp_ResponseCode: "00",
      vnp_TransactionStatus: "00",
    });

    assert.equal(result, "AMOUNT_MISMATCH");

    const { order, transaction } = await readOrder(fixture.orderId);

    assert.equal(order?.status, OrderStatus.PENDING);
    assert.equal(transaction?.status, TransactionStatus.PENDING);

    const [tt] = await db
      .select()
      .from(ticketTypes)
      .where(eq(ticketTypes.id, fixture.ticketTypeId));

    assert.equal(tt?.heldCount, fixture.heldBefore + 1);
    assert.equal(tt?.soldCount, fixture.soldBefore);
  });

  test("Repeated failed callback does not release tickets twice", async () => {
    const fixture = await createFixture();

    const service = serviceWithVerifiedCallback(fixture.transactionRef, false);

    const callback = {
      vnp_Amount: fixture.amount,
      vnp_ResponseCode: "24",
      vnp_TransactionStatus: "02",
    };

    const first = await service.process(callback);
    const second = await service.process(callback);

    assert.equal(first, "RECORD_FAILURE");
    assert.equal(second, "ALREADY_PROCESSED");

    const { order, transaction } = await readOrder(fixture.orderId);

    assert.equal(order?.status, OrderStatus.FAILED);
    assert.equal(transaction?.status, TransactionStatus.FAILED);

    const [tt] = await db
      .select()
      .from(ticketTypes)
      .where(eq(ticketTypes.id, fixture.ticketTypeId));

    assert.equal(tt?.heldCount, fixture.heldBefore);
    assert.equal(tt?.soldCount, fixture.soldBefore);
  });

  test("IPN vs releaseHold: payment and cancellation cannot both win", async () => {
    const fixture = await createFixture();

    const ipn = serviceWithVerifiedCallback(fixture.transactionRef, true);

    const booking = createBookingCommands(cacheStub);

    const [paymentResult, releaseResult] = await Promise.allSettled([
      ipn.process({
        vnp_Amount: fixture.amount,
        vnp_ResponseCode: "00",
        vnp_TransactionStatus: "00",
      }),
      booking.releaseHold(fixture.userId, fixture.orderId),
    ]);

    const { order, transaction } = await readOrder(fixture.orderId);

    const [tt] = await db
      .select()
      .from(ticketTypes)
      .where(eq(ticketTypes.id, fixture.ticketTypeId));

    assert.ok(order);
    assert.ok(transaction);
    assert.ok(tt);

    if (order.status === OrderStatus.PAID) {
      assert.equal(transaction.status, TransactionStatus.SUCCESS);
      assert.equal(paymentResult.status, "fulfilled");
      assert.equal(paymentResult.value, "APPLY_SUCCESS");
      assert.equal(releaseResult.status, "rejected");

      assert.equal(tt.heldCount, fixture.heldBefore);
      assert.equal(tt.soldCount, fixture.soldBefore + 1);
    } else {
      // Người mua hủy trước: thanh toán đến sau được hoàn toàn bộ, không cấp vé.
      assert.equal(order.status, OrderStatus.PAYMENT_EXPIRED_REFUND_PENDING);
      assert.equal(transaction.status, TransactionStatus.SUCCESS);
      assert.equal(releaseResult.status, "fulfilled");
      assert.equal(paymentResult.status, "fulfilled");
      assert.equal(paymentResult.value, "LATE_REFUND_PENDING");

      assert.equal(tt.heldCount, fixture.heldBefore);
      assert.equal(tt.soldCount, fixture.soldBefore);
    }
  });

  test("IPN vs Booking Cleanup: a late payment ends PAID exactly once", async () => {
    const booking = createBookingCommands(cacheStub);

    // Don cac hold da het han cua cac test truoc.
    await booking.cleanExpiredOrders();

    const fixture = await createFixture(true);

    const ipn = serviceWithVerifiedCallback(fixture.transactionRef, true);

    const [paymentResult, cleanupResult] = await Promise.allSettled([
      ipn.process({
        vnp_Amount: fixture.amount,
        vnp_ResponseCode: "00",
        vnp_TransactionStatus: "00",
      }),
      booking.cleanExpiredOrders(),
    ]);

    assert.equal(paymentResult.status, "fulfilled");
    assert.equal(cleanupResult.status, "fulfilled");

    if (paymentResult.status === "fulfilled") {
      assert.equal(paymentResult.value, "LATE_RESTORED");
    }

    const { order, transaction } = await readOrder(fixture.orderId);

    assert.equal(order?.status, OrderStatus.PAID);
    assert.equal(transaction?.status, TransactionStatus.SUCCESS);

    const [tt] = await db
      .select()
      .from(ticketTypes)
      .where(eq(ticketTypes.id, fixture.ticketTypeId));

    assert.equal(tt?.heldCount, fixture.heldBefore);
    assert.equal(tt?.soldCount, fixture.soldBefore + 1);

    const issued = await db
      .select()
      .from(tickets)
      .where(eq(tickets.orderId, fixture.orderId));
    assert.equal(issued.length, 1);
  });

  test("Seated IPN sells seat and issues ticket once", async () => {
    const [user] = await db.select({ id: users.id }).from(users).limit(1);

    const [tt] = await db
      .select()
      .from(ticketTypes)
      .where(eq(ticketTypes.isSeated, true))
      .limit(1);

    assert.ok(user, "Test DB needs a user");
    assert.ok(tt, "Test DB needs a seated ticket type");

    const unique = randomUUID().replace(/-/g, "");
    const orderId = randomUUID();
    const transactionRef = `IPNSEAT${unique}`;
    const expiresAt = new Date(Date.now() + 300000);
    let seatId = "";

    await db.transaction(async (tx) => {
      await tx.insert(orders).values({
        id: orderId,
        orderCode: `SIT${unique.slice(0, 20)}`,
        userId: user.id,
        eventId: tt.eventId,
        totalAmount: tt.price,
        finalAmount: tt.price,
        status: OrderStatus.PENDING,
        expiresAt,
      });

      const [seat] = await tx
        .insert(seats)
        .values({
          eventId: tt.eventId,
          ticketTypeId: tt.id,
          zoneName: "IPN_INTEGRATION",
          rowLabel: "TEST",
          seatNumber: unique.slice(0, 14),
          status: SeatStatus.HELD,
          holdOrderId: orderId,
          holdExpiresAt: expiresAt,
        })
        .returning({ id: seats.id });

      assert.ok(seat);
      seatId = seat.id;

      await tx.insert(orderItems).values({
        orderId,
        ticketTypeId: tt.id,
        seatId,
        quantity: 1,
        unitPrice: tt.price,
        subtotal: tt.price,
      });

      await tx.insert(transactions).values({
        orderId,
        provider: PaymentProvider.VNPAY,
        transactionRef,
        amount: tt.price,
        status: TransactionStatus.PENDING,
        idempotencyKey: `ipn-seat-test:${unique}`,
      });
    });

    const service = serviceWithVerifiedCallback(transactionRef, true);

    const callback = {
      vnp_Amount: toVnpayAmount(tt.price)!,
      vnp_ResponseCode: "00",
      vnp_TransactionStatus: "00",
    };

    assert.equal(await service.process(callback), "APPLY_SUCCESS");

    assert.equal(await service.process(callback), "ALREADY_PROCESSED");

    const { order, transaction } = await readOrder(orderId);

    const [seatAfter] = await db
      .select()
      .from(seats)
      .where(eq(seats.id, seatId));

    const issuedTickets = await db
      .select()
      .from(tickets)
      .where(eq(tickets.orderId, orderId));

    assert.equal(order?.status, OrderStatus.PAID);
    assert.equal(transaction?.status, TransactionStatus.SUCCESS);

    assert.equal(seatAfter?.status, SeatStatus.SOLD);
    assert.equal(seatAfter?.holdOrderId, null);

    assert.equal(issuedTickets.length, 1);
    assert.equal(issuedTickets[0]?.seatId, seatId);
    assert.equal(issuedTickets[0]?.ticketTypeId, tt.id);
    assert.ok(issuedTickets[0]?.ticketCode.startsWith("TK"));
  });

  test("Failed seated IPN releases seat without issuing tickets", async () => {
    const [user] = await db.select({ id: users.id }).from(users).limit(1);

    const [tt] = await db
      .select()
      .from(ticketTypes)
      .where(eq(ticketTypes.isSeated, true))
      .limit(1);

    assert.ok(user, "Test DB needs a user");
    assert.ok(tt, "Test DB needs a seated ticket type");

    const unique = randomUUID().replace(/-/g, "");
    const orderId = randomUUID();
    const transactionRef = `IPNFAILSEAT${unique}`;
    const expiresAt = new Date(Date.now() + 300000);

    let seatId = "";

    await db.transaction(async (tx) => {
      await tx.insert(orders).values({
        id: orderId,
        orderCode: `SF${unique.slice(0, 20)}`,
        userId: user.id,
        eventId: tt.eventId,
        totalAmount: tt.price,
        finalAmount: tt.price,
        status: OrderStatus.PENDING,
        expiresAt,
      });

      const [seat] = await tx
        .insert(seats)
        .values({
          eventId: tt.eventId,
          ticketTypeId: tt.id,
          zoneName: "IPN_FAILURE_TEST",
          rowLabel: "TEST",
          seatNumber: unique.slice(0, 14),
          status: SeatStatus.HELD,
          holdOrderId: orderId,
          holdExpiresAt: expiresAt,
        })
        .returning({ id: seats.id });

      assert.ok(seat);
      seatId = seat.id;

      await tx.insert(orderItems).values({
        orderId,
        ticketTypeId: tt.id,
        seatId,
        quantity: 1,
        unitPrice: tt.price,
        subtotal: tt.price,
      });

      await tx.insert(transactions).values({
        orderId,
        provider: PaymentProvider.VNPAY,
        transactionRef,
        amount: tt.price,
        status: TransactionStatus.PENDING,
        idempotencyKey: `ipn-failure:${unique}`,
      });
    });

    // Gia lap VNPay da xac minh chu ky,
    // nhung ket qua thanh toan that bai.
    const service = serviceWithVerifiedCallback(transactionRef, false);

    const callback = {
      vnp_Amount: toVnpayAmount(tt.price)!,
      vnp_ResponseCode: "24",
      vnp_TransactionStatus: "02",
    };

    // Callback lan dau
    assert.equal(await service.process(callback), "RECORD_FAILURE");

    // Callback lap lai
    assert.equal(await service.process(callback), "ALREADY_PROCESSED");

    const { order, transaction } = await readOrder(orderId);

    const [seatAfter] = await db
      .select()
      .from(seats)
      .where(eq(seats.id, seatId));

    const issuedTickets = await db
      .select()
      .from(tickets)
      .where(eq(tickets.orderId, orderId));

    // Order va Transaction that bai
    assert.equal(order?.status, OrderStatus.FAILED);
    assert.equal(transaction?.status, TransactionStatus.FAILED);

    // Ghe duoc tra lai, khong con bi giu
    assert.equal(seatAfter?.status, SeatStatus.AVAILABLE);
    assert.equal(seatAfter?.holdOrderId, null);
    assert.equal(seatAfter?.holdExpiresAt, null);

    // Khong phat hanh ve cho giao dich that bai
    assert.equal(issuedTickets.length, 0);
  });

  test("VNPay retry reuses pending transaction", async () => {
    const fixture = await createFixture();

    // Mock chi buoc tao URL, khong goi VNPay that.
    const originalCreatePaymentUrl = VnpayGateway.prototype.createPaymentUrl;

    const generatedRefs: string[] = [];

    VnpayGateway.prototype.createPaymentUrl = async (request) => {
      generatedRefs.push(request.transactionRef);

      return {
        transactionRef: request.transactionRef,
        paymentUrl: `https://sandbox.example.test/pay?ref=${request.transactionRef}`,
      };
    };

    try {
      const service = createPaymentUseCases().createPayment;

      // Fixture da co mot giao dich PENDING.
      // Goi lai lan 1.
      const first = await service.execute(
        fixture.userId,
        fixture.orderId,
        "127.0.0.1",
      );

      // Goi lai lan 2.
      const second = await service.execute(
        fixture.userId,
        fixture.orderId,
        "127.0.0.1",
      );

      // Hai lan phai su dung cung ma giao dich.
      assert.equal(first.transactionRef, fixture.transactionRef);

      assert.equal(second.transactionRef, fixture.transactionRef);

      assert.deepEqual(generatedRefs, [
        fixture.transactionRef,
        fixture.transactionRef,
      ]);

      // Kiem tra database chi co 1 transaction.
      const savedTransactions = await db
        .select()
        .from(transactions)
        .where(eq(transactions.orderId, fixture.orderId));

      assert.equal(savedTransactions.length, 1);

      assert.equal(savedTransactions[0]?.status, TransactionStatus.PENDING);

      assert.equal(
        savedTransactions[0]?.transactionRef,
        fixture.transactionRef,
      );

      // Order van dang cho thanh toan.
      const { order } = await readOrder(fixture.orderId);

      assert.equal(order?.status, OrderStatus.PENDING);
    } finally {
      // Khoi phuc gateway, tranh anh huong test khac.
      VnpayGateway.prototype.createPaymentUrl = originalCreatePaymentUrl;
    }
  });

  test("Late successful IPN after cleanup restores the order exactly once", async () => {
    const fixture = await createFixture(true);
    const booking = createBookingCommands(cacheStub);

    // Cleanup chay truoc khi VNPay callback
    await booking.cleanExpiredOrders();
    const before = await readOrder(fixture.orderId);
    assert.equal(before.order?.status, OrderStatus.EXPIRED);

    const service = serviceWithVerifiedCallback(fixture.transactionRef, true);
    const callback = {
      vnp_Amount: fixture.amount,
      vnp_ResponseCode: "00",
      vnp_TransactionStatus: "00",
    };

    assert.equal(await service.process(callback), "LATE_RESTORED");
    // Callback lap lai khong cap ve them
    assert.equal(await service.process(callback), "ALREADY_PROCESSED");

    const { order, transaction } = await readOrder(fixture.orderId);
    assert.equal(order?.status, OrderStatus.PAID);
    assert.equal(transaction?.status, TransactionStatus.SUCCESS);

    const issued = await db
      .select()
      .from(tickets)
      .where(eq(tickets.orderId, fixture.orderId));
    assert.equal(issued.length, 1);

    const paidEvents = await db
      .select({ id: outbox.id })
      .from(outbox)
      .where(
        and(
          eq(outbox.eventType, "ORDER_PAID"),
          sql`${outbox.payload} ->> 'orderId' = ${fixture.orderId}`,
        ),
      );
    assert.equal(paidEvents.length, 1);

    const [tt] = await db
      .select()
      .from(ticketTypes)
      .where(eq(ticketTypes.id, fixture.ticketTypeId));
    assert.equal(tt?.heldCount, fixture.heldBefore);
    assert.equal(tt?.soldCount, fixture.soldBefore + 1);
  });
}
