# Runbook W04-BE2 trên unstable

## Hành vi cần biết

Một đơn chỉ có một lệnh hoàn tiền chưa có kết quả tại một thời điểm. Yêu cầu hoàn tiếp theo ở lại
hàng đợi (`REFUND_WAITING_FOR_PREVIOUS`) và được thử lại sau 5 phút. Khi lệnh trước phải xử lý tay,
các lệnh sau chờ tới khi người vận hành cập nhật kết quả của nó.

VNPay trả `vnp_TransactionStatus` `05` hoặc `06` nghĩa là còn đang hoàn: worker hỏi lại bằng QueryDR
mỗi giờ, quá 7 ngày thì chuyển xử lý tay (`REFUND_PENDING_MANUAL_REVIEW`). Mã `09` là bị từ chối.
Tài liệu VNPay không nói lệnh hoàn được nhận trả mã nào, cũng không bảo đảm QueryDR trả lại
`vnp_OrderInfo` của lệnh hoàn một phần: phải kiểm tra hai điểm này trên Sandbox thật trước khi bật.

Khi lỗi kết nối chắc chắn xảy ra trước khi VNPay nhận lệnh, worker thử lại với thời gian chờ tăng dần. Hết ba lần thử, cả tác vụ outbox và khoản hoàn chuyển `FAILED` và worker tạo audit `VNPAY_REFUND_MANUAL_REVIEW`. Người mua thấy **Hoàn tiền thất bại** ở chi tiết đơn. Khoản có kết quả chưa rõ vẫn đi theo QueryDR và giữ trạng thái `PROCESSING` để đối soát an toàn. Migration `0011_reconcile_exhausted_refunds` đồng bộ trạng thái các khoản cũ hết lượt thử với lỗi `VNPay unreachable`.

Vé đã check-in, ngoài thời hạn hoặc không còn số tiền có thể hoàn trả HTTP 422 trước khi thu hồi vé. Chỉ dùng trạng thái `COMPLETED` của khoản hoàn để xác nhận VNPay đã hoàn tiền.

IPN thành công đến muộn cho đơn đã `CANCELLED` hoặc sự kiện không còn `PUBLISHED` dẫn đến hoàn
100%, kể cả còn vé. Đơn hết hạn giữ chỗ ở sự kiện còn mở có thể được khôi phục nếu kho còn đủ.

## Cấu hình Sandbox

Đặt `VNPAY_REFUND_IP` thành IP merchant đã đăng ký cho API và worker. QueryDR dùng cấu hình này và Redis để giới hạn lượt gọi. Ở production, API và worker từ chối IP loopback.

- Đặt `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET` qua cấu hình bí mật của tiến trình API và worker. Dùng mã merchant và khóa Sandbox đã được cấp.
- Dùng `https://sandbox.vnpayment.vn/paymentv2/vpcpay.html` cho `VNPAY_URL` và endpoint merchant Sandbox cho `VNPAY_API_URL`. Bật hỗ trợ proxy theo cấu hình Node của môi trường nếu cần.
- Đặt `VNPAY_RETURN_URL` thành trang kết quả do FE triển khai. PR backend cung cấp API đọc trạng thái và gọi QueryDR. Trang kết quả và thao tác hiển thị thuộc phần tích hợp FE. Đăng ký IPN HTTPS có thể truy cập từ VNPay tại `/api/v1/payments/vnpay/ipn` và bật `ENABLE_VNPAY_IPN_PROCESSING=true`.
- Đặt `VNPAY_REFUND_IP` theo IP đã đăng ký cho merchant. Bật `ENABLE_VNPAY_REFUND_PROCESSING=true` và chạy `pnpm --filter @tickethub/api start:refund-processor --watch` dưới trình giám sát tiến trình. Worker kiểm tra hàng đợi mỗi 15 giây. Bỏ `--watch` nếu cần xử lý một lượt.
- Dùng cấu hình Resend riêng. Bật `ENABLE_PAYMENT_EMAIL=true`, đặt `RESEND_API_KEY` và `EMAIL_FROM`, rồi chạy định kỳ `pnpm --filter @tickethub/api start:payment-email`. Khóa idempotency của email được lấy từ ID outbox. Sự kiện email cũ hơn 3 ngày chưa gửi bị đánh dấu `PAYMENT_EMAIL_TOO_OLD` và không gửi; thư xác nhận thanh toán chỉ kèm mã vé còn hiệu lực.

## Kiểm tra

1. Tạo đơn riêng cho mỗi tình huống. Backend tính lại giá từng dòng và kiểm tra chiết khấu đã ghi nhận trên đơn. Áp mã voucher mới cần nguồn voucher phía server.
2. Thanh toán bằng thẻ thử nghiệm NCB. Đối chiếu trạng thái từ API `GET /api/v1/payments/vnpay/status/:transactionRef` với merchant. Dùng API QueryDR khi giao dịch còn chờ xác nhận.
3. Thử giao dịch thất bại và callback lặp. Với IPN muộn, kiểm tra cấp lại vé khi còn kho hoặc tạo hoàn tiền đầy đủ khi mất kho.
4. Thử hoàn tiền trên đơn đã thanh toán. Sau kết quả không xác định, worker chỉ gọi QueryDR. Sau ba lượt không xác minh được, xem `VNPAY_REFUND_MANUAL_REVIEW` và đối chiếu merchant. Không xóa dấu vết giao dịch hoặc đặt yêu cầu về PENDING để gửi lại khi chưa biết tiền đã hoàn hay chưa.
5. Xác nhận người mua nhận email. Bằng chứng được lưu với thời điểm, mã tham chiếu và số tiền. Che chữ ký, khóa, số thẻ và OTP.

Bộ kiểm thử HTTP cục bộ dùng PostgreSQL thật và VNPay mô phỏng. Nghiệm thu Sandbox thật cần merchant, URL IPN công khai và kết nối được tới VNPay.
