"use client";

import { useRef } from "react";
import {
  AlertTriangle,
  Camera,
  CameraOff,
  ChevronDown,
  QrCode,
  RefreshCw,
  Search,
} from "lucide-react";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/ui/card";
import { CustomSelect } from "@/shared/ui/custom-select";
import { Input } from "@/shared/ui/input";
import { GateFeedbackBanner } from "./gate-feedback-banner";
import { type GateMode, useGateScanner } from "./use-gate-scanner";

/** Giao dien cong soat ve gon 1 cot cho ca che do quet QR (/gate/scanner) va tra cuu (/gate/lookup). */
export function GateScannerPage({
  initialMode = "QR",
}: {
  initialMode?: GateMode;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const vm = useGateScanner(initialMode, videoRef);
  const eventOptions = vm.events.map((event) => ({
    value: event.id,
    label: event.title,
  }));

  return (
    <div className="mx-auto max-w-[720px] space-y-6">
      <div className="space-y-1">
        <h1 className="text-[28px] leading-tight font-semibold tracking-tight text-foreground">
          {vm.mode === "QR" ? "Quét vé tại cổng" : "Tra cứu vé thủ công"}
        </h1>
        <p className="text-[15px] leading-relaxed text-muted-foreground">
          {vm.mode === "QR"
            ? "Dùng camera hoặc đầu đọc cầm tay để kiểm tra mã QR động 30 giây."
            : "Xác minh khi điện thoại khách hết pin, hỏng màn hình hoặc mất kết nối."}
        </p>
      </div>

      {vm.mode === "QR" ? (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <CardTitle>Quét mã QR động</CardTitle>
                <CardDescription>
                  Hệ thống tự nhận cổng được phân công cho tài khoản của bạn.
                </CardDescription>
              </div>
              {vm.cameraActive ? (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={vm.stopCamera}
                >
                  <CameraOff aria-hidden="true" className="size-4" />
                  Tắt camera
                </Button>
              ) : (
                <Button type="button" onClick={() => void vm.startCamera()}>
                  <Camera aria-hidden="true" className="size-4" />
                  Bật camera quét
                </Button>
              )}
            </div>
          </CardHeader>

          <CardContent className="space-y-6">
            <div className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-2xl bg-surface-dark">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`size-full object-cover ${vm.cameraActive ? "block" : "hidden"}`}
              />
              {!vm.cameraActive && (
                <div className="max-w-sm space-y-2 p-6 text-center text-primary-foreground">
                  <QrCode
                    aria-hidden="true"
                    className="mx-auto size-10 opacity-80"
                  />
                  <p className="text-[15px] font-semibold">Camera đang tắt</p>
                  <p className="text-[13px] leading-relaxed opacity-80">
                    Bấm Bật camera quét hoặc quét bằng đầu đọc cầm tay vào ô bên
                    dưới.
                  </p>
                </div>
              )}
            </div>

            {vm.cameraNotice && (
              <div
                role="status"
                className="flex items-start gap-3 rounded-2xl bg-warning-soft p-4 text-[13px] leading-relaxed text-warning"
              >
                <AlertTriangle
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0"
                />
                <p>{vm.cameraNotice}</p>
              </div>
            )}

            {vm.cameraError && (
              <p
                role="alert"
                className="rounded-2xl bg-destructive/10 p-4 text-[13px] font-semibold text-destructive"
              >
                {vm.cameraError}
              </p>
            )}

            <form
              onSubmit={(event) => {
                event.preventDefault();
                void vm.submitQr(vm.qrInput, "INPUT");
              }}
              className="flex flex-col gap-3 sm:flex-row"
            >
              <Input
                type="text"
                value={vm.qrInput}
                onChange={(event) => vm.setQrInput(event.target.value)}
                placeholder="Dán chuỗi QR hoặc quét từ đầu đọc cầm tay..."
                aria-label="Chuỗi mã QR"
                className="flex-1 tabular-nums"
              />
              <Button
                type="submit"
                size="lg"
                variant="secondary"
                disabled={vm.isSubmitting || !vm.qrInput.trim()}
              >
                {vm.isSubmitting ? "Đang kiểm tra..." : "Kiểm tra mã"}
              </Button>
            </form>

            {vm.feedback && (
              <GateFeedbackBanner
                feedback={vm.feedback}
                onClear={vm.clearFeedback}
              />
            )}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Xác minh vé dự phòng</CardTitle>
            <CardDescription>
              Đối chiếu mã vé 32 ký tự trong email xác nhận cùng thông tin chủ
              vé. Mọi lượt tra cứu đều được lưu nhật ký kiểm toán.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-6">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void vm.submitManualLookup();
              }}
              className="space-y-4"
            >
              <div className="space-y-2">
                <label
                  htmlFor="gate-event-select"
                  className="block text-[13px] font-semibold text-foreground"
                >
                  Sự kiện đang trực
                </label>
                {vm.eventsError ? (
                  <div className="flex items-center justify-between gap-2 rounded-2xl bg-destructive/10 px-4 py-3 text-[13px] text-destructive">
                    <span>Không tải được danh sách sự kiện.</span>
                    <Button
                      type="button"
                      variant="surface"
                      onClick={vm.reloadEvents}
                    >
                      <RefreshCw aria-hidden="true" className="size-4" />
                      Thử lại
                    </Button>
                  </div>
                ) : (
                  <CustomSelect
                    id="gate-event-select"
                    ariaLabel="Sự kiện đang trực"
                    value={vm.selectedEventId}
                    onChange={vm.setSelectedEventId}
                    options={eventOptions}
                    disabled={vm.eventsLoading || eventOptions.length === 0}
                    placeholder={
                      vm.eventsLoading
                        ? "Đang tải sự kiện..."
                        : "Chưa có sự kiện đang mở"
                    }
                    className="w-full"
                  />
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <label
                    htmlFor="manual-ticket-code"
                    className="block text-[13px] font-semibold text-foreground"
                  >
                    Mã vé tĩnh
                  </label>
                  <Input
                    id="manual-ticket-code"
                    type="text"
                    value={vm.ticketCode}
                    onChange={(event) => vm.setTicketCode(event.target.value)}
                    placeholder="Nhập mã vé trong email xác nhận"
                    className="tabular-nums"
                  />
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="manual-contact"
                    className="block text-[13px] font-semibold text-foreground"
                  >
                    4 ký tự cuối SĐT hoặc email
                  </label>
                  <Input
                    id="manual-contact"
                    type="text"
                    value={vm.contact}
                    onChange={(event) => vm.setContact(event.target.value)}
                    placeholder="Ví dụ: 6868 hoặc buyer@email.com"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="manual-reason"
                  className="block text-[13px] font-semibold text-foreground"
                >
                  Lý do hỗ trợ tại cổng
                </label>
                <Input
                  id="manual-reason"
                  type="text"
                  value={vm.reason}
                  onChange={(event) => vm.setReason(event.target.value)}
                  placeholder="Ghi ngắn gọn tình huống cần hỗ trợ..."
                />
              </div>

              {vm.manualError && (
                <p
                  role="alert"
                  className="text-[13px] font-semibold text-destructive"
                >
                  {vm.manualError}
                </p>
              )}

              <Button type="submit" size="lg" disabled={vm.isSubmitting}>
                <Search aria-hidden="true" className="size-4" />
                {vm.isSubmitting
                  ? "Đang xác minh..."
                  : "Xác minh và cho qua cổng"}
              </Button>
            </form>

            {vm.feedback && (
              <GateFeedbackBanner
                feedback={vm.feedback}
                onClear={vm.clearFeedback}
              />
            )}
          </CardContent>
        </Card>
      )}

      <details
        open={vm.showAdvancedGate}
        onToggle={(event) => vm.setShowAdvancedGate(event.currentTarget.open)}
        className="group rounded-3xl bg-card px-6 py-4 shadow-sheet"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-semibold text-foreground [&::-webkit-details-marker]:hidden">
          <span>Tùy chọn nâng cao: chỉ định mã cổng</span>
          <ChevronDown
            aria-hidden="true"
            className="size-5 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div className="space-y-2 pt-4 pb-2">
          <label
            htmlFor="gate-id-override"
            className="block text-[13px] font-semibold text-foreground"
          >
            Mã cổng (UUID, dành cho ca trực nhiều cổng hoặc Quản trị viên)
          </label>
          <Input
            id="gate-id-override"
            type="text"
            value={vm.gateIdInput}
            onChange={(event) => vm.setGateIdInput(event.target.value)}
            placeholder="Để trống nếu tài khoản đã được phân công cổng mặc định"
            className="tabular-nums"
          />
        </div>
      </details>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>Lịch sử soát vé ca này</CardTitle>
            <div className="flex items-center gap-2">
              <Badge variant="success">Hợp lệ: {vm.validCount}</Badge>
              <Badge variant="destructive">Từ chối: {vm.rejectedCount}</Badge>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {vm.history.length === 0 ? (
            <p className="py-4 text-center text-[15px] text-muted-foreground">
              Chưa có lượt soát vé nào trong ca trực này.
            </p>
          ) : (
            <div className="divide-y divide-border">
              {vm.history.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-4 py-4"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="truncate text-[15px] font-semibold text-foreground">
                      {item.ticketCode || "Mã quét"}
                      {item.buyerName ? ` - ${item.buyerName}` : ""}
                    </p>
                    <p className="truncate text-[13px] text-muted-foreground">
                      {item.scannedAt} -{" "}
                      {item.mode === "QR" ? "Quét QR" : "Tra cứu thủ công"} -{" "}
                      {item.detail}
                    </p>
                  </div>
                  <Badge
                    variant={
                      item.verdict === "VALID"
                        ? "success"
                        : item.verdict === "DUPLICATE" ||
                            item.verdict === "EXPIRED"
                          ? "warning"
                          : "destructive"
                    }
                  >
                    {item.verdict === "VALID"
                      ? "Hợp lệ"
                      : item.verdict === "DUPLICATE"
                        ? "Quét trùng"
                        : item.verdict === "EXPIRED"
                          ? "Hết hạn"
                          : "Từ chối"}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
