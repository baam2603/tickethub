"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import { formatBpsPercent, formatDateTimeVi } from "@/shared/lib/format-vi";
import {
  getAdminFeeSettings,
  updateEventFeeRates,
  updateOrganizerFeeRates,
  updatePlatformFeeSettings,
} from "../api/settlement-api";
import {
  bpsToPercentInput,
  validateDefaultFeeForm,
  validateEventFeeForm,
  validateOrganizerFeeForm,
} from "../domain/fee-config";
import type {
  EventFeeOverrideRow,
  OrganizerFeeOverrideRow,
  PlatformFeeSettingsView,
} from "../domain/settlement.types";

const eventStatusLabel: Record<string, string> = {
  DRAFT: "Bản nháp",
  PENDING_APPROVAL: "Chờ duyệt",
  PUBLISHED: "Đang mở bán",
  SUSPENDED: "Tạm dừng",
  COMPLETED: "Đã kết thúc",
  CANCELLED: "Đã hủy",
};

const payoutStatusLabel: Record<string, string> = {
  PENDING: "Chờ phê duyệt",
  HOLD: "Đang tạm giữ",
  PAID_OUT: "Đã chi trả",
};

export function FeeSettingsView() {
  const queryClient = useQueryClient();
  const [orgQuery, setOrgQuery] = useState("");
  const [eventQuery, setEventQuery] = useState("");
  const [editingDefault, setEditingDefault] = useState(false);
  const [editingOrganizer, setEditingOrganizer] =
    useState<OrganizerFeeOverrideRow | null>(null);
  const [editingEvent, setEditingEvent] = useState<EventFeeOverrideRow | null>(
    null,
  );
  const [notice, setNotice] = useState<string | null>(null);

  const overview = useQuery({
    queryKey: ["adminFeeSettings"],
    queryFn: ({ signal }) => getAdminFeeSettings(signal),
    retry: false,
  });

  const invalidateFees = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["adminFeeSettings"] }),
      queryClient.invalidateQueries({ queryKey: ["adminPayouts"] }),
    ]);
  };

  const organizers = useMemo(() => {
    const items = overview.data?.organizers ?? [];
    const q = orgQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.organizationName.toLowerCase().includes(q) ||
        item.email.toLowerCase().includes(q),
    );
  }, [overview.data, orgQuery]);

  const events = useMemo(() => {
    const items = overview.data?.events ?? [];
    const q = eventQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.organizationName.toLowerCase().includes(q),
    );
  }, [overview.data, eventQuery]);

  if (overview.isPending) {
    return (
      <div className="rounded-3xl bg-background p-6 shadow-sheet">
        <p role="status" className="text-[15px] text-muted-foreground">
          Đang tải cấu hình mức phí...
        </p>
      </div>
    );
  }

  if (overview.isError) {
    return (
      <div
        role="alert"
        className="space-y-4 rounded-3xl bg-background p-6 shadow-sheet"
      >
        <p className="text-[15px] text-destructive">{overview.error.message}</p>
        <Button variant="secondary" onClick={() => void overview.refetch()}>
          Thử lại
        </Button>
      </div>
    );
  }

  const data = overview.data;
  if (!data) return null;

  return (
    <div className="space-y-6">
      {notice && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-success-soft px-6 py-4 text-[15px] font-semibold text-success"
        >
          <span>{notice}</span>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setNotice(null)}
          >
            Đóng
          </Button>
        </div>
      )}

      {/* 1. Muc phi mac dinh toan san */}
      <section
        aria-labelledby="default-fee-title"
        className="space-y-4 rounded-3xl bg-background p-6 shadow-sheet"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl space-y-1">
            <h2
              id="default-fee-title"
              className="text-[17px] font-semibold tracking-tight text-foreground"
            >
              Mức phí mặc định toàn sàn
            </h2>
            <p className="text-[13px] text-muted-foreground">
              Áp dụng cho sự kiện tạo mới khi ban tổ chức không có mức ưu đãi
              riêng. Sự kiện đã tạo vẫn giữ nguyên mức phí ban đầu.
            </p>
          </div>
          <Button type="button" onClick={() => setEditingDefault(true)}>
            Đổi mức phí mặc định
          </Button>
        </div>

        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1 rounded-2xl bg-muted p-4">
            <dt className="text-[13px] text-muted-foreground">
              Phí nền tảng mặc định
            </dt>
            <dd className="text-[28px] font-semibold tracking-tight tabular-nums text-foreground">
              {formatBpsPercent(data.settings.defaultPlatformFeeRateBps)}
            </dd>
            <dd className="text-[13px] text-muted-foreground">
              Khấu trừ trên doanh thu vé sau hoàn tiền
            </dd>
          </div>
          <div className="space-y-1 rounded-2xl bg-muted p-4">
            <dt className="text-[13px] text-muted-foreground">
              Phí cổng thanh toán VNPay mặc định
            </dt>
            <dd className="text-[28px] font-semibold tracking-tight tabular-nums text-foreground">
              {formatBpsPercent(data.settings.defaultGatewayFeeRateBps)}
            </dd>
            <dd className="text-[13px] text-muted-foreground">
              Tính trên tổng tiền giao dịch qua VNPay
            </dd>
          </div>
        </dl>

        <p className="text-[13px] text-muted-foreground">
          Cập nhật lần cuối: {formatDateTimeVi(data.settings.updatedAt)}
        </p>
      </section>

      {/* 2. Uu dai theo ban to chuc */}
      <section
        aria-labelledby="org-fee-title"
        className="space-y-4 rounded-3xl bg-background p-6 shadow-sheet"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2
              id="org-fee-title"
              className="text-[17px] font-semibold tracking-tight text-foreground"
            >
              Ưu đãi theo ban tổ chức
            </h2>
            <p className="text-[13px] text-muted-foreground">
              Thiết lập tỷ lệ riêng cho đối tác chiến lược. Để trống để dùng mức
              mặc định toàn sàn.
            </p>
          </div>
          <Input
            type="search"
            value={orgQuery}
            onChange={(e) => setOrgQuery(e.target.value)}
            placeholder="Tìm tên ban tổ chức hoặc email..."
            aria-label="Tìm ban tổ chức"
            className="w-full sm:w-72"
          />
        </div>

        {organizers.length === 0 ? (
          <p className="py-4 text-[15px] text-muted-foreground">
            Không có ban tổ chức phù hợp.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {organizers.map((org) => {
              const isCustom =
                org.customPlatformFeeRateBps !== null ||
                org.customGatewayFeeRateBps !== null;
              return (
                <li
                  key={org.organizerId}
                  className="flex flex-wrap items-center justify-between gap-4 py-4 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[15px] font-semibold text-foreground">
                        {org.organizationName}
                      </span>
                      <Badge
                        variant="neutral"
                        className={
                          isCustom
                            ? "bg-accent text-accent-foreground"
                            : "bg-secondary text-foreground"
                        }
                      >
                        {isCustom ? "Ưu đãi riêng" : "Mặc định"}
                      </Badge>
                    </div>
                    <p className="truncate text-[13px] text-muted-foreground">
                      {org.email}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-4">
                    <div className="text-right tabular-nums">
                      <p className="text-[15px] font-semibold text-foreground">
                        {formatBpsPercent(org.effectivePlatformFeeRateBps)} sàn
                        · {formatBpsPercent(org.effectiveGatewayFeeRateBps)}{" "}
                        VNPay
                      </p>
                      <p className="text-[13px] text-muted-foreground">
                        Áp dụng cho sự kiện tạo mới
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setEditingOrganizer(org)}
                    >
                      {isCustom ? "Chỉnh sửa" : "Thiết lập"}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* 3. Muc phi tung su kien */}
      <section
        aria-labelledby="event-fee-title"
        className="space-y-4 rounded-3xl bg-background p-6 shadow-sheet"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2
              id="event-fee-title"
              className="text-[17px] font-semibold tracking-tight text-foreground"
            >
              Mức phí từng sự kiện
            </h2>
            <p className="text-[13px] text-muted-foreground">
              Mỗi sự kiện lưu mức phí riêng. Chỉ sự kiện chưa chi trả mới có thể
              điều chỉnh trực tiếp.
            </p>
          </div>
          <Input
            type="search"
            value={eventQuery}
            onChange={(e) => setEventQuery(e.target.value)}
            placeholder="Tìm tên sự kiện hoặc ban tổ chức..."
            aria-label="Tìm sự kiện cấu hình phí"
            className="w-full sm:w-72"
          />
        </div>

        {events.length === 0 ? (
          <p className="py-4 text-[15px] text-muted-foreground">
            Không có sự kiện phù hợp.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {events.map((ev) => {
              const locked = ev.payoutStatus === "PAID_OUT";
              const payoutLabel = ev.payoutStatus
                ? (payoutStatusLabel[ev.payoutStatus] ?? ev.payoutStatus)
                : (eventStatusLabel[ev.status] ?? ev.status);
              return (
                <li
                  key={ev.eventId}
                  className="flex flex-wrap items-center justify-between gap-4 py-4 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[15px] font-semibold text-foreground">
                        {ev.title}
                      </span>
                      <Badge
                        variant={
                          locked
                            ? "success"
                            : ev.payoutStatus === "PENDING" ||
                                ev.payoutStatus === "HOLD"
                              ? "warning"
                              : "neutral"
                        }
                      >
                        {payoutLabel}
                      </Badge>
                    </div>
                    <p className="truncate text-[13px] text-muted-foreground">
                      {ev.organizationName}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-4">
                    <div className="text-right tabular-nums">
                      <p className="text-[15px] font-semibold text-foreground">
                        {formatBpsPercent(ev.platformFeeRateBps)} sàn ·{" "}
                        {formatBpsPercent(ev.gatewayFeeRateBps)} VNPay
                      </p>
                      <p className="text-[13px] text-muted-foreground">
                        Cập nhật: {formatDateTimeVi(ev.updatedAt)}
                      </p>
                    </div>
                    {locked ? (
                      <span className="inline-flex min-h-11 items-center rounded-full bg-muted px-4 text-[13px] font-semibold text-muted-foreground">
                        Đã khóa sau chi trả
                      </span>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setEditingEvent(ev)}
                      >
                        Điều chỉnh
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {editingDefault && (
        <DefaultFeeDialog
          settings={data.settings}
          onClose={() => setEditingDefault(false)}
          onSaved={async () => {
            setEditingDefault(false);
            setNotice("Đã lưu mức phí mặc định toàn sàn.");
            await invalidateFees();
          }}
        />
      )}

      {editingOrganizer && (
        <OrganizerFeeDialog
          organizer={editingOrganizer}
          defaults={data.settings}
          onClose={() => setEditingOrganizer(null)}
          onSaved={async (orgName) => {
            setEditingOrganizer(null);
            setNotice(`Đã cập nhật mức phí cho ${orgName}.`);
            await invalidateFees();
          }}
        />
      )}

      {editingEvent && (
        <EventFeeDialog
          event={editingEvent}
          onClose={() => setEditingEvent(null)}
          onSaved={async (eventTitle) => {
            setEditingEvent(null);
            setNotice(`Đã điều chỉnh mức phí cho "${eventTitle}".`);
            await invalidateFees();
          }}
        />
      )}
    </div>
  );
}

function DefaultFeeDialog({
  settings,
  onClose,
  onSaved,
}: {
  settings: PlatformFeeSettingsView;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [platformPercent, setPlatformPercent] = useState(() =>
    bpsToPercentInput(settings.defaultPlatformFeeRateBps),
  );
  const [gatewayPercent, setGatewayPercent] = useState(() =>
    bpsToPercentInput(settings.defaultGatewayFeeRateBps),
  );
  const [reason, setReason] = useState("");
  const [clientError, setClientError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: updatePlatformFeeSettings,
    onSuccess: onSaved,
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mutation.isPending) return;
    const validated = validateDefaultFeeForm({
      platformPercent,
      gatewayPercent,
      reason,
    });
    if (!validated.ok) {
      setClientError(validated.error);
      return;
    }
    setClientError(null);
    mutation.mutate(validated.data);
  };

  const error = clientError || mutation.error?.message;

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !mutation.isPending && onClose()}
    >
      <DialogContent showCloseButton={false} className="sm:max-w-lg">
        <DialogTitle>Đổi mức phí mặc định toàn sàn</DialogTitle>
        <DialogDescription>
          Chỉ áp dụng cho sự kiện khởi tạo sau khi lưu. Sự kiện đã tạo vẫn giữ
          nguyên mức phí ban đầu.
        </DialogDescription>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="grid gap-1.5 text-[13px] font-semibold">
              Phí nền tảng (% · tối đa 30%)
              <Input
                type="text"
                inputMode="decimal"
                value={platformPercent}
                onChange={(e) => setPlatformPercent(e.target.value)}
                placeholder="5"
              />
            </label>
            <label className="grid gap-1.5 text-[13px] font-semibold">
              Phí VNPay (% · tối đa 10%)
              <Input
                type="text"
                inputMode="decimal"
                value={gatewayPercent}
                onChange={(e) => setGatewayPercent(e.target.value)}
                placeholder="1.5"
              />
            </label>
          </div>
          <label className="grid gap-1.5 text-[13px] font-semibold">
            Lý do thay đổi
            <Input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ví dụ: Điều chỉnh chính sách quý IV"
            />
          </label>
          {error && (
            <p
              role="alert"
              className="text-[13px] font-semibold text-destructive"
            >
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={mutation.isPending}
              onClick={onClose}
            >
              Hủy
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? "Đang lưu..." : "Lưu cấu hình"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function OrganizerFeeDialog({
  organizer,
  defaults,
  onClose,
  onSaved,
}: {
  organizer: OrganizerFeeOverrideRow;
  defaults: PlatformFeeSettingsView;
  onClose: () => void;
  onSaved: (organizationName: string) => Promise<void>;
}) {
  const [platformPercent, setPlatformPercent] = useState(() =>
    organizer.customPlatformFeeRateBps !== null
      ? bpsToPercentInput(organizer.customPlatformFeeRateBps)
      : "",
  );
  const [gatewayPercent, setGatewayPercent] = useState(() =>
    organizer.customGatewayFeeRateBps !== null
      ? bpsToPercentInput(organizer.customGatewayFeeRateBps)
      : "",
  );
  const [reason, setReason] = useState("");
  const [clientError, setClientError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (dto: Parameters<typeof updateOrganizerFeeRates>[1]) =>
      updateOrganizerFeeRates(organizer.organizerId, dto),
    onSuccess: () => onSaved(organizer.organizationName),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mutation.isPending) return;
    const validated = validateOrganizerFeeForm({
      platformPercent,
      gatewayPercent,
      reason,
    });
    if (!validated.ok) {
      setClientError(validated.error);
      return;
    }
    setClientError(null);
    mutation.mutate(validated.data);
  };

  const error = clientError || mutation.error?.message;

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !mutation.isPending && onClose()}
    >
      <DialogContent showCloseButton={false} className="sm:max-w-lg">
        <DialogTitle>Mức phí ưu đãi cho ban tổ chức</DialogTitle>
        <DialogDescription>
          {organizer.organizationName}. Để trống cả hai ô hoặc bấm Đưa về mặc
          định để áp dụng biểu phí toàn sàn (
          {formatBpsPercent(defaults.defaultPlatformFeeRateBps)} sàn ·{" "}
          {formatBpsPercent(defaults.defaultGatewayFeeRateBps)} VNPay).
        </DialogDescription>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="grid gap-1.5 text-[13px] font-semibold">
              Phí nền tảng riêng (% · 0-30%)
              <Input
                type="text"
                inputMode="decimal"
                value={platformPercent}
                onChange={(e) => setPlatformPercent(e.target.value)}
                placeholder={`Mặc định (${bpsToPercentInput(defaults.defaultPlatformFeeRateBps)}%)`}
              />
            </label>
            <label className="grid gap-1.5 text-[13px] font-semibold">
              Phí VNPay riêng (% · 0-10%)
              <Input
                type="text"
                inputMode="decimal"
                value={gatewayPercent}
                onChange={(e) => setGatewayPercent(e.target.value)}
                placeholder={`Mặc định (${bpsToPercentInput(defaults.defaultGatewayFeeRateBps)}%)`}
              />
            </label>
          </div>
          <label className="grid gap-1.5 text-[13px] font-semibold">
            Lý do thay đổi
            <Input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ví dụ: Hợp đồng đối tác chiến lược 2026"
            />
          </label>
          {error && (
            <p
              role="alert"
              className="text-[13px] font-semibold text-destructive"
            >
              {error}
            </p>
          )}
          <DialogFooter className="sm:justify-between">
            <Button
              type="button"
              variant="ghost"
              disabled={mutation.isPending}
              onClick={() => {
                setPlatformPercent("");
                setGatewayPercent("");
              }}
            >
              Đưa về mặc định
            </Button>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button
                type="button"
                variant="secondary"
                disabled={mutation.isPending}
                onClick={onClose}
              >
                Hủy
              </Button>
              <Button type="submit" disabled={mutation.isPending}>
                {mutation.isPending ? "Đang lưu..." : "Lưu ưu đãi"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EventFeeDialog({
  event,
  onClose,
  onSaved,
}: {
  event: EventFeeOverrideRow;
  onClose: () => void;
  onSaved: (eventTitle: string) => Promise<void>;
}) {
  const [platformPercent, setPlatformPercent] = useState(() =>
    bpsToPercentInput(event.platformFeeRateBps),
  );
  const [gatewayPercent, setGatewayPercent] = useState(() =>
    bpsToPercentInput(event.gatewayFeeRateBps),
  );
  const [reason, setReason] = useState("");
  const [clientError, setClientError] = useState<string | null>(null);

  const hasOpenPayout =
    event.payoutStatus === "PENDING" || event.payoutStatus === "HOLD";

  const mutation = useMutation({
    mutationFn: (dto: Parameters<typeof updateEventFeeRates>[1]) =>
      updateEventFeeRates(event.eventId, dto),
    onSuccess: () => onSaved(event.title),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mutation.isPending) return;
    const validated = validateEventFeeForm({
      platformPercent,
      gatewayPercent,
      reason,
    });
    if (!validated.ok) {
      setClientError(validated.error);
      return;
    }
    setClientError(null);
    mutation.mutate(validated.data);
  };

  const error = clientError || mutation.error?.message;

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !mutation.isPending && onClose()}
    >
      <DialogContent showCloseButton={false} className="sm:max-w-lg">
        <DialogTitle>Điều chỉnh mức phí sự kiện</DialogTitle>
        <DialogDescription>
          {event.title} · {event.organizationName}
        </DialogDescription>
        <form onSubmit={handleSubmit} className="space-y-4">
          {hasOpenPayout && (
            <p className="rounded-2xl bg-warning-soft p-4 text-[13px] font-semibold text-warning">
              Sự kiện này đã có lệnh chi trả đang chờ. Sau khi lưu mức phí mới,
              hãy chọn Tính lại ở tab Chi trả trước khi phê duyệt.
            </p>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="grid gap-1.5 text-[13px] font-semibold">
              Phí nền tảng (% · tối đa 30%)
              <Input
                type="text"
                inputMode="decimal"
                value={platformPercent}
                onChange={(e) => setPlatformPercent(e.target.value)}
              />
            </label>
            <label className="grid gap-1.5 text-[13px] font-semibold">
              Phí VNPay (% · tối đa 10%)
              <Input
                type="text"
                inputMode="decimal"
                value={gatewayPercent}
                onChange={(e) => setGatewayPercent(e.target.value)}
              />
            </label>
          </div>
          <label className="grid gap-1.5 text-[13px] font-semibold">
            Lý do điều chỉnh
            <Input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ví dụ: Hỗ trợ giảm phí cho sự kiện thiện nguyện"
            />
          </label>
          {error && (
            <p
              role="alert"
              className="text-[13px] font-semibold text-destructive"
            >
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={mutation.isPending}
              onClick={onClose}
            >
              Hủy
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? "Đang lưu..." : "Lưu điều chỉnh"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
