import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ReconciliationStatus } from "@tickethub/shared";
import { matchReconciliation } from "../src/contexts/payout/domain/reconciliation-match";
import { parseVnpayReport } from "../src/contexts/payout/domain/vnpay-report";
import { settlementAmounts } from "../src/contexts/payout/domain/settlement-rules";
import type { ReconciliationLedger } from "../src/contexts/payout/domain/reconciliation-model";

const HEADER = "vnp_TxnRef,vnp_TransactionNo,vnp_Amount,vnp_TransactionType";
const event = { id: "e", title: "E" };

const order = (
  id: string,
  status = "PAID",
  paidAt: Date | null = new Date(),
) => ({ id, code: id, status, amount: "100000", paidAt });
const payment = (orderId: string) => ({
  orderId,
  ref: `ref-${orderId}`,
  number: "100",
  amount: "100000",
  status: "SUCCESS",
  bankCode: null,
  payDate: null,
  providerSuccessEvidence: true,
});
const ledger = (
  parts: Partial<ReconciliationLedger>,
): ReconciliationLedger => ({
  eventOrders: [],
  payments: [],
  eventRefunds: [],
  ...parts,
});

describe("VNPay reconciliation matching", () => {
  const books = ledger({ eventOrders: [order("a")], payments: [payment("a")] });
  const run = (...rows: string[]) =>
    matchReconciliation(
      event,
      books,
      parseVnpayReport([HEADER, ...rows].join("\n")),
    );

  it("matches an identical payment", () => {
    const [item] = run("ref-a,100,10000000,01");
    assert.equal(item?.reconciliationStatus, ReconciliationStatus.MATCHED);
    assert.equal(item?.issue, null);
  });

  it("reports amount differences, missing rows and orphans", () => {
    assert.equal(
      run("ref-a,100,9000000,01")[0]?.issue,
      "GATEWAY_AMOUNT_MISMATCH",
    );
    assert.equal(run()[0]?.issue, "GATEWAY_PAYMENT_MISSING");
    const orphan = run("ref-a,100,10000000,01", "other,200,100000,01")[1];
    assert.equal(
      orphan?.reconciliationStatus,
      ReconciliationStatus.ORPHAN_TRANSACTION,
    );
  });

  it("rejects a wrong header and duplicate rows", () => {
    assert.throws(() => parseVnpayReport("a,b"), /INVALID_VNPAY_REPORT_HEADER/);
    assert.throws(
      () =>
        parseVnpayReport([HEADER, "r,1,100000,01", "r,1,100000,01"].join("\n")),
      /DUPLICATE_VNPAY_REPORT_ROW: 3/,
    );
  });
});

describe("Settlement amounts", () => {
  it("keeps the gateway fee on sold tickets that were refunded later", () => {
    const result = settlementAmounts(
      ledger({
        eventOrders: [order("a", "REFUNDED")],
        payments: [payment("a")],
        eventRefunds: [
          {
            id: "r",
            orderId: "a",
            amount: "100000",
            number: "2",
            status: "COMPLETED",
            processedAt: null,
          },
        ],
      }),
    );
    assert.equal(result.grossRevenue, 100_000);
    assert.equal(result.gatewayFee, 1_500);
  });

  it("ignores a late payment that never issued tickets, refunded or not", () => {
    for (const status of ["REFUNDED", "PAYMENT_EXPIRED_REFUND_PENDING"]) {
      const result = settlementAmounts(
        ledger({
          eventOrders: [order("a", status, null)],
          payments: [payment("a")],
        }),
      );
      assert.deepEqual(
        [result.grossRevenue, result.gatewayFee, result.netPayout],
        [0, 0, 0],
        status,
      );
    }
  });
});
