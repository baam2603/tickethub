# UC06-E2 - Hoàn tiền khi hủy hoặc dời sự kiện

## Quy tắc nghiệp vụ

- Ban tổ chức đã xác minh chỉ thao tác trên sự kiện của mình. Admin có thể hủy chính thức một sự kiện đã đình chỉ sau khi xác nhận vi phạm.
- Dừng bán ngay khi chấp nhận thay đổi. Hủy các đơn đang giữ hoặc đã hết hạn, trả ghế giữ và số lượng vé đứng đang giữ. Nếu VNPay báo thu tiền muộn cho đơn đã hủy, luồng IPN hiện có tạo yêu cầu hoàn riêng và không cấp vé cho lịch mới.
- Với đơn có tiền đã thu, thu hồi vé cũ và hoàn 100% số tiền thực thu còn lại. Chiết khấu đã được trừ khi tính giá thực thu. Quy tắc này áp dụng cả khi chính sách tự hủy của sự kiện là NO_REFUND.
- Chờ khoản hoàn trước có kết quả trước khi tính số dư. Khoản đã hoàn thành được trừ khỏi số tiền thực thu. Khoản từ chối dứt khoát không được tính là tiền đã hoàn. Giao dịch thu tiền không xác minh được hoặc khoản hoàn trước có kết quả chưa rõ cần đối soát thủ công.
- Dời lịch đưa sự kiện về SUSPENDED và dịch cửa sổ bán theo lịch mới. Admin mở bán lại qua API resume sau khi mọi tác vụ thu hồi vé và ghi yêu cầu theo đơn đã hoàn tất. Tiền có thể tiếp tục được VNPay xử lý sau khi mở bán. Dữ liệu quyết toán chỉ được duyệt khi các khoản hoàn thuộc lô đã giải quyết.
- Gửi lại cùng yêu cầu và version để lấy lại mã lô. Tác vụ thu hồi có thể tiếp tục sau khi tiến trình API khởi động lại. Worker gửi tiền dùng quy tắc đối soát hiện có khi kết quả gửi chưa rõ.

## Chạy trên Sandbox

1. Chạy API với PostgreSQL và Redis của môi trường test. Dùng đơn Sandbox đã được xác nhận thanh toán. Ghi lại số tiền thực thu và các khoản đã hoàn trước đó.
2. Xác nhận quyền API hoàn tiền của merchant, đặt `VNPAY_REFUND_IP` và bật `ENABLE_VNPAY_REFUND_PROCESSING=true`. Chạy tiến trình riêng từ thư mục gốc.

   ```powershell
   pnpm --filter @tickethub/api start:refund-processor --watch
   ```

   Có thể bỏ `--watch` để chạy một lượt. Khi triển khai, tiến trình theo dõi cần được giám sát và khởi động lại cùng ứng dụng.

3. Dùng access token của chủ sự kiện hoặc admin gọi API tạo lô theo [hợp đồng API](../API_CONTRACT.md). Phản hồi HTTP 202 có `batchId`. Dùng API theo dõi lô và Chi tiết đơn để đối chiếu.
4. Xác nhận mọi vé cũ hết hiệu lực. Khi các khoản hoàn đã được VNPay xác nhận, `paymentJobs` chỉ còn `COMPLETED`. Đối chiếu số tiền từng khoản trong Merchant Admin Sandbox. Nếu ca dời lịch, xác nhận admin có thể mở bán theo lịch mới và giữ chỗ tạo một đơn mới.
5. Nếu có `FAILED` hoặc lệnh thanh toán kẹt ở `PROCESSING`, xem audit `EVENT_REFUND_MANUAL_REVIEW` hoặc `VNPAY_REFUND_MANUAL_REVIEW` và tra giao dịch trong Merchant Admin. Sau khi đối soát và xử lý dữ liệu nguồn, admin có thể dùng API recheck cho tác vụ đơn đã lỗi. Lệnh VNPay đã gửi được giữ nguyên để tránh hoàn trùng trong lúc kết quả chưa rõ.

## Ma trận kiểm thử

| Ca                                                       | Kết quả mong đợi                                                                            |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Hủy sự kiện đang bán, đơn có cả ghế và vé đứng           | Vé bị thu hồi, ghế và số lượng được trả. Hoàn toàn giao dịch bằng lệnh `02`.                |
| Dời lịch, lô vẫn đang xử lý                              | Lịch và cửa sổ bán đổi, sự kiện tạm dừng. Gọi resume khi tác vụ thu hồi còn chờ trả về 409. |
| Đơn đã hủy hết vé theo chính sách 50%                    | Lô vẫn tìm thấy đơn và hoàn phần thiếu qua lệnh `03`.                                       |
| Đơn có voucher và số tiền lẻ                             | Hoàn đúng số tiền đã thu, trừ khoản hoàn thành công trước đó.                               |
| Khoản hoàn trước đang chờ kết quả                        | Tác vụ đơn hoãn và tính lại số dư khi khoản trước có kết quả.                               |
| Giao dịch gốc thiếu hoặc dữ liệu sai                     | Tác vụ đơn ghi audit và chuyển xử lý thủ công.                                              |
| Yêu cầu gửi lặp hoặc hai worker cùng chạy                | Cùng mã lô, không tạo hai yêu cầu hoàn cho cùng tác vụ đơn.                                 |
| Giao dịch VNPay thành công sau khi đơn giữ chỗ đã bị hủy | IPN tạo hoàn tiền muộn và không cấp vé cũ.                                                  |
| Đơn đã hoàn đủ hoặc chưa thanh toán                      | Không phát sinh lệnh hoàn mới từ lô.                                                        |
| Nhiều hơn một trang đơn                                  | Lô duyệt tiếp từ đơn cuối đã ghi nhận.                                                      |

Kiểm thử HTTP `apps/api/test/uc06-e2-event-refunds.integration.test.ts` dùng cơ sở dữ liệu test riêng và máy chủ VNPay mô phỏng. Nghiệm thu Sandbox thật cần merchant và IP hoàn tiền hợp lệ.
