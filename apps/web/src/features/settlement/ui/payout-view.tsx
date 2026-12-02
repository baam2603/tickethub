"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  GeneratePayoutSchema,
  HoldPayoutSchema,
  PayoutFilterQuerySchema,
  type PayoutStatus,
} from "@tickethub/shared";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/shared/ui/dialog";
import { PageNavigation } from "@/shared/ui/page-navigation";
import {
  formatBpsPercent,
  formatDateTimeVi,
  formatVndCurrency,
} from "@/shared/lib/format-vi";
import {
  generatePayout,
  getPayouts,
  updatePayout,
} from "../api/settlement-api";
import type { PayoutRow } from "../domain/settlement.types";

type PayoutAction = "approve" | "hold" | "recalculate";
type Selection = { row: PayoutRow; action: PayoutAction };

const statusLabels: Record<PayoutStatus, string> = {
  PENDING: "Chờ phê duyệt",
  HOLD: "Đang tạm giữ",
  PAID_OUT: "Đã chi trả",
};
const statusVariants: Record<PayoutStatus, "warning" | "success"> = {
  PENDING: "warning",
  HOLD: "warning",
  PAID_OUT: "success",
};
const actions: Record<PayoutAction, string> = {
  approve: "Phê duyệt chi trả",
  hold: "Tạm giữ",
  recalculate: "Tính lại",
};

export function PayoutView() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState("");
  const [eventInput, setEventInput] = useState("");
  const [organizerInput, setOrganizerInput] = useState("");
  const [filters, setFilters] = useState<{
    eventId?: string;
    organizerId?: string;
  }>({});
  const [eventToGenerate, setEventToGenerate] = useState("");
  const [filterError, setFilterError] = useState("");
  const [generateError, setGenerateError] = useState("");
  const [page, setPage] = useState(1);
  const [selection, setSelection] = useState<Selection | null>(null);
  const payouts = useQuery({
    queryKey: ["adminPayouts", status, filters, page],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ page: String(page) });
      if (status) params.set("status", status);
      if (filters.eventId) params.set("eventId", filters.eventId);
      if (filters.organizerId) params.set("organizerId", filters.organizerId);
      return getPayouts(params, signal);
    },
    retry: false,
  });
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["adminPayouts"] });
  const generate = useMutation({
    mutationFn: generatePayout,
    onSuccess: async () => {
      setEventToGenerate("");
      setStatus("");
      setEventInput("");
      setOrganizerInput("");
      setFilters({});
      setFilterError("");
      setPage(1);
      await refresh();
    },
  });
  const update = useMutation({
    mutationFn: ({ row, action, reason }: Selection & { reason: string }) =>
      updatePayout(row.id, action, reason),
    onSuccess: async () => {
      setSelection(null);
      await refresh();
    },
    onError: refresh,
  });
  const busy = generate.isPending || update.isPending;

  return (
    <div className="space-y-6">
      <section className="space-y-4 rounded-3xl bg-background p-6 shadow-sheet">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[17px] font-semibold tracking-tight">
            Lệnh chi trả ban tổ chức
          </h2>
        </div>

        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const result = PayoutFilterQuerySchema.safeParse({
              eventId: eventInput.trim() || undefined,
              organizerId: organizerInput.trim() || undefined,
            });
            if (!result.success) {
              setFilterError(
                "Mã sự kiện và mã hồ sơ ban tổ chức phải là UUID hợp lệ.",
              );
              return;
            }
            const { eventId, organizerId } = result.data;
            setFilters({ eventId, organizerId });
            setFilterError("");
            setPage(1);
          }}
        >
          <label className="grid gap-1.5 text-[13px] font-semibold">
            Trạng thái chi trả
            <select
              value={status}
              className="h-12 rounded-full border border-transparent bg-field px-5 text-[15px] font-normal text-foreground outline-none focus-visible:border-primary"
              onChange={(event) => {
                setStatus(event.target.value);
                setPage(1);
              }}
            >
              <option value="">Tất cả</option>
              {(Object.keys(statusLabels) as PayoutStatus[]).map((value) => (
                <option key={value} value={value}>
                  {statusLabels[value]}
                </option>
              ))}
            </select>
          </label>
          <label className="grid min-w-56 flex-1 gap-1.5 text-[13px] font-semibold">
            Mã sự kiện (UUID)
            <Input
              value={eventInput}
              onChange={(event) => setEventInput(event.target.value)}
            />
          </label>
          <label className="grid min-w-56 flex-1 gap-1.5 text-[13px] font-semibold">
            Mã hồ sơ ban tổ chức (UUID)
            <Input
              value={organizerInput}
              onChange={(event) => setOrganizerInput(event.target.value)}
            />
          </label>
          <Button type="submit" variant="secondary">
            Áp dụng
          </Button>
          {(filters.eventId || filters.organizerId) && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setEventInput("");
                setOrganizerInput("");
                setFilters({});
                setPage(1);
                setFilterError("");
              }}
            >
              Xóa bộ lọc
            </Button>
          )}
        </form>
        {filterError && (
          <p
            className="text-[13px] font-semibold text-destructive"
            role="alert"
          >
            {filterError}
          </p>
        )}

        <form
          className="flex flex-wrap items-end gap-3 border-t border-border pt-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (busy) return;
            generate.reset();
            const result = GeneratePayoutSchema.safeParse({
              eventId: eventToGenerate.trim(),
            });
            if (!result.success) {
              setGenerateError(result.error.issues[0].message);
              return;
            }
            setGenerateError("");
            generate.mutate(result.data.eventId);
          }}
        >
          <label className="grid min-w-64 flex-1 gap-1.5 text-[13px] font-semibold">
            Mã sự kiện cần quyết toán
            <Input
              value={eventToGenerate}
              required
              onChange={(event) => {
                setEventToGenerate(event.target.value);
                setGenerateError("");
              }}
            />
          </label>
          <Button type="submit" disabled={busy}>
            {generate.isPending ? "Đang tính..." : "Tạo lệnh quyết toán"}
          </Button>
        </form>
        {(generateError || generate.isError) && (
          <p
            role="alert"
            className="text-[13px] font-semibold text-destructive"
          >
            {generateError || generate.error?.message}
          </p>
        )}
        {generate.isSuccess && (
          <p
            role="status"
            className="rounded-2xl bg-success-soft px-4 py-3 text-[15px] font-semibold text-success"
          >
            Đã cập nhật lệnh quyết toán.
          </p>
        )}
        {update.isSuccess && (
          <p
            role="status"
            className="rounded-2xl bg-success-soft px-4 py-3 text-[15px] font-semibold text-success"
          >
            Đã cập nhật lệnh chi trả.
          </p>
        )}
      </section>

      {payouts.isPending && (
        <div className="rounded-3xl bg-background p-6 shadow-sheet">
          <p role="status" className="text-[15px] text-muted-foreground">
            Đang tải lệnh chi trả...
          </p>
        </div>
      )}
      {payouts.isError && (
        <div
          role="alert"
          className="rounded-3xl bg-background p-6 shadow-sheet"
        >
          <p className="text-[15px] font-semibold text-destructive">
            {payouts.error.message}
          </p>
        </div>
      )}
      {payouts.data && (
        <>
          {payouts.data.items.length === 0 && (
            <div className="rounded-3xl bg-background p-6 shadow-sheet">
              <p className="text-[15px] text-muted-foreground">
                Không có lệnh chi trả phù hợp.
              </p>
            </div>
          )}
          <ul className="space-y-4">
            {payouts.data.items.map((row) => (
              <li
                key={row.id}
                className="space-y-4 rounded-3xl bg-background p-6 shadow-sheet"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <h3 className="text-[17px] font-semibold text-foreground">
                      {row.eventTitle}
                    </h3>
                    <p className="text-[13px] text-muted-foreground">
                      {row.organizationName}
                    </p>
                  </div>
                  <Badge variant={statusVariants[row.status]}>
                    {statusLabels[row.status]}
                  </Badge>
                </div>
                <dl className="grid grid-cols-2 gap-3 text-[15px] sm:grid-cols-3 xl:grid-cols-5">
                  {(
                    [
                      ["Doanh thu", row.totalRevenue, false],
                      ["Hoàn vé", row.refundDeduction, false],
                      [
                        row.platformFeeRateBps != null
                          ? `Phí nền tảng (${formatBpsPercent(row.platformFeeRateBps)})`
                          : "Phí nền tảng",
                        row.platformFee,
                        false,
                      ],
                      [
                        row.gatewayFeeRateBps != null
                          ? `Phí VNPay (${formatBpsPercent(row.gatewayFeeRateBps)})`
                          : "Phí VNPay",
                        row.gatewayFee,
                        false,
                      ],
                      ["Thực chi", row.netPayout, true],
                    ] as const
                  ).map(([label, amount, highlight]) => (
                    <div key={label} className="rounded-2xl bg-muted p-3">
                      <dt className="text-[13px] text-muted-foreground">
                        {label}
                      </dt>
                      <dd
                        className={
                          highlight
                            ? "mt-1 font-semibold text-success tabular-nums"
                            : "mt-1 font-semibold text-foreground tabular-nums"
                        }
                      >
                        {formatVndCurrency(amount)}
                      </dd>
                    </div>
                  ))}
                </dl>
                {row.holdReason && (
                  <p className="break-words text-[13px] font-semibold text-warning">
                    Lý do tạm giữ: {row.holdReason}
                  </p>
                )}
                {row.paidOutAt && (
                  <p className="text-[13px] text-muted-foreground">
                    Thời điểm xác nhận: {formatDateTimeVi(row.paidOutAt)}
                  </p>
                )}
                {row.status !== "PAID_OUT" && (
                  <div className="flex flex-wrap gap-2">
                    {(Object.keys(actions) as PayoutAction[]).map((action) => (
                      <Button
                        key={action}
                        type="button"
                        variant={action === "approve" ? "default" : "secondary"}
                        disabled={busy || payouts.isFetching}
                        onClick={() => {
                          update.reset();
                          setSelection({ row, action });
                        }}
                      >
                        {actions[action]}
                      </Button>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
          <PageNavigation
            page={page}
            hasMore={page < payouts.data.meta.totalPages}
            onChange={setPage}
          />
        </>
      )}
      {selection && (
        <PayoutConfirmation
          selection={selection}
          busy={update.isPending}
          error={update.error?.message}
          onClose={() => setSelection(null)}
          onConfirm={(reason) => update.mutate({ ...selection, reason })}
        />
      )}
    </div>
  );
}

function PayoutConfirmation({
  selection,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  selection: Selection;
  busy: boolean;
  error: string | undefined;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const { row, action } = selection;
  const holding = action === "hold";
  const description =
    action === "approve"
      ? `Xác nhận số tiền ${formatVndCurrency(row.netPayout)}. Hệ thống sẽ ghi nhận lệnh là đã chi trả.`
      : action === "recalculate"
        ? "Hệ thống sẽ cập nhật doanh thu, tiền hoàn và các khoản phí."
        : "Nhập lý do để lưu cùng lệnh chi trả.";

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent showCloseButton={false}>
        <DialogTitle>{actions[action]}</DialogTitle>
        <DialogDescription className="break-words">
          {row.eventTitle}. {description}
        </DialogDescription>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (busy) return;
            const trimmed = reason.trim();
            if (
              !holding ||
              HoldPayoutSchema.safeParse({ reason: trimmed }).success
            )
              onConfirm(trimmed);
          }}
        >
          {holding && (
            <label className="grid gap-1.5 text-[13px] font-semibold">
              Lý do tạm giữ
              <textarea
                required
                maxLength={500}
                rows={3}
                value={reason}
                className="rounded-2xl border border-transparent bg-field p-4 text-[15px] font-normal text-foreground outline-none focus-visible:border-primary"
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
          )}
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
              disabled={busy}
              onClick={onClose}
            >
              Hủy
            </Button>
            <Button
              type="submit"
              disabled={busy || (holding && !reason.trim())}
            >
              {busy ? "Đang xử lý..." : "Xác nhận"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
