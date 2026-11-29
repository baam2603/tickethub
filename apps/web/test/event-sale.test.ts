import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { saleState } from "../src/features/event/domain/event-format.ts";

const type = (capacity: number, heldCount = 0, soldCount = 0) => ({
  capacity,
  heldCount,
  soldCount,
});

describe("Sự kiện còn mua được không", () => {
  test("chưa công bố hạng vé", () => {
    assert.equal(saleState([]), "unannounced");
  });

  test("mọi hạng đã hết, tính cả vé đang giữ", () => {
    assert.equal(
      saleState([type(10, 4, 6), type(5, 0, 5), type(0)]),
      "sold_out",
    );
  });

  test("còn ít nhất một chỗ ở bất kỳ hạng nào", () => {
    assert.equal(saleState([type(10, 0, 10), type(5, 2, 2)]), "open");
  });
});
