-- Đồng bộ các khoản hoàn cũ đã hết lượt thử trước khi gửi được tới VNPay.
-- Chỉ xét lỗi kết nối của worker. Giữ nguyên các khoản đang đối soát.
UPDATE "refunds" AS r
SET "status" = 'FAILED',
    "error_message" = job."error_message",
    "processed_at" = job."updated_at",
    "updated_at" = NOW()
FROM "outbox" AS job
WHERE job."event_type" = 'REFUND_REQUESTED'
  AND job."status" = 'FAILED'
  AND job."error_message" LIKE 'VNPay unreachable: %'
  AND job."payload"->>'orderId' = r."order_id"::text
  AND (job."payload"->'refundIds') ? r."id"::text
  AND r."status" = 'PENDING';
