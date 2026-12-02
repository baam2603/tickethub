"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useSession } from "@/features/identity";
import {
  formatBpsPercent,
  formatDateTimeVi,
  formatDateVi,
  formatVndCurrency,
} from "@/shared/lib/format-vi";
import { cn } from "@/shared/lib/utils";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { organizerOperationsApi as api } from "../api/organizer-operations-api";
import type { OrganizerPayoutRow } from "../domain/operations";
import { QueryMessage, panelClass } from "./operations-shared";

type StatusFilter = "ALL" | OrganizerPayoutRow["status"];

const statusLabels: Record<OrganizerPayoutRow["status"], string> = {
  PENDING: "Chờ phê duyệt",
  HOLD: "Đang tạm giữ",
  PAID_OUT: "Đã chi trả",
};

const statusVariants: Record<
  OrganizerPayoutRow["status"],
  "warning" | "success"
> = {
  PENDING: "warning",
  HOLD: "warning",
  PAID_OUT: "success",
};

export function PayoutHistoryView() {
  const { user } = useSession();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [query, setQuery] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const payouts = useQuery({
    queryKey: ["organizer", user?.id, "payouts"],
    queryFn: ({ signal }) => api.payouts(1, 50, signal),
    retry: false,
  });

  const items = useMemo(() => payouts.data?.items ?? [], [payouts.data]);

  const totals = useMemo(() => {
    let paidOut = 0;
    let paidCount = 0;
    let pending = 0;
    let pendingCount = 0;
    let hold = 0;
    let holdCount = 0;
    for (const row of items) {
      if (row.status === "PAID_OUT") {
        paidOut += row.netPayout;
        paidCount += 1;
      } else if (row.status === "HOLD") {
        hold += row.netPayout;
        holdCount += 1;
      } else {
        pending += row.netPayout;
        pendingCount += 1;
      }
    }
    return { paidOut, paidCount, pending, pendingCount, hold, holdCount };
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((row) => {
      if (statusFilter !== "ALL" && row.status !== statusFilter) return false;
      if (q && !row.eventTitle.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, statusFilter, query]);

  const chips: { key: StatusFilter; label: string }[] = [
    { key: "ALL", label: `Tất cả (${items.length})` },
    { key: "PENDING", label: "Chờ phê duyệt" },
    { key: "HOLD", label: "Đang tạm giữ" },
    { key: "PAID_OUT", label: "Đã chi trả" },
  ];

  return (
    <div className="space-y-4">
      <QueryMessage
        loading={payouts.isPending}
        error={payouts.error}
        retry={() => void payouts.refetch()}
      />

      {payouts.data && (
        <>
          <section className={panelClass} aria-label="Tổng quan quyết toán">
            <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="min-w-0">
                <dt className="text-[13px] text-muted-foreground">
                  Đã chi trả
                </dt>
                <dd className="mt-0.5 text-[28px] font-semibold tracking-tight text-success tabular-nums">
                  {formatVndCurrency(totals.paidOut)}
                </dd>
                <dd className="text-[13px] text-muted-foreground">
                  {totals.paidCount} sự kiện đã hoàn tất
                </dd>
              </div>
              <div className="min-w-0 border-t border-border pt-3 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4">
                <dt className="text-[13px] text-muted-foreground">
                  Chờ phê duyệt
                </dt>
                <dd className="mt-0.5 text-[28px] font-semibold tracking-tight text-foreground tabular-nums">
                  {formatVndCurrency(totals.pending)}
                </dd>
                <dd className="text-[13px] text-muted-foreground">
                  {totals.pendingCount} sự kiện đã đối soát xong
                </dd>
              </div>
              <div className="min-w-0 border-t border-border pt-3 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4">
                <dt className="text-[13px] text-muted-foreground">
                  Đang tạm giữ
                </dt>
                <dd className="mt-0.5 text-[28px] font-semibold tracking-tight text-warning tabular-nums">
                  {formatVndCurrency(totals.hold)}
                </dd>
                <dd className="text-[13px] text-muted-foreground">
                  {totals.holdCount} sự kiện cần kiểm tra bổ sung
                </dd>
              </div>
            </dl>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label="Lọc trạng thái quyết toán"
              className="flex flex-wrap gap-2"
            >
              {chips.map((chip) => {
                const active = statusFilter === chip.key;
                return (
                  <Button
                    key={chip.key}
                    type="button"
                    variant="surface"
                    aria-pressed={active}
                    onClick={() => setStatusFilter(chip.key)}
                    className={cn(
                      active &&
                        "bg-foreground text-background ring-0 hover:bg-foreground",
                    )}
                  >
                    {chip.label}
                  </Button>
                );
              })}
            </div>

            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm tên sự kiện..."
              aria-label="Tìm tên sự kiện quyết toán"
              className="w-full sm:w-72"
            />
          </div>

          <section
            className={cn(panelClass, "space-y-2")}
            aria-label="Danh sách lệnh quyết toán"
          >
            <div className="hidden grid-cols-[2.3fr_1fr_1fr_1fr_176px] gap-3 border-b border-border px-2 pb-2 text-[13px] font-semibold text-muted-foreground lg:grid">
              <span>Sự kiện</span>
              <span className="text-right">Tổng thu</span>
              <span className="text-right">Hoàn &amp; phí</span>
              <span className="text-right">Thực nhận</span>
              <span className="text-right">Trạng thái</span>
            </div>

            {filtered.length === 0 ? (
              <p className="py-4 text-[15px] text-muted-foreground">
                Không có lệnh quyết toán phù hợp.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {filtered.map((row) => {
                  const open = expandedId === row.id;
                  const totalDeduction =
                    row.refundDeduction + row.platformFee + row.gatewayFee;
                  const subtitle = row.holdReason
                    ? `Lý do tạm giữ: ${row.holdReason}`
                    : row.paidOutAt
                      ? `Đã chuyển khoản lúc ${formatDateTimeVi(row.paidOutAt)}`
                      : `Tạo lệnh ngày ${formatDateVi(row.createdAt)}`;

                  return (
                    <li key={row.id} className="py-1 first:pt-0 last:pb-0">
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => setExpandedId(open ? null : row.id)}
                        className="grid min-h-14 w-full cursor-pointer grid-cols-1 items-center gap-2 rounded-2xl p-2 text-left transition-colors hover:bg-muted motion-reduce:transition-none lg:grid-cols-[2.3fr_1fr_1fr_1fr_176px] lg:gap-3"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[15px] font-semibold text-foreground">
                            {row.eventTitle}
                          </div>
                          <p className="truncate text-[13px] text-muted-foreground">
                            {subtitle}
                          </p>
                        </div>

                        <div className="flex items-center justify-between text-[15px] tabular-nums lg:block lg:text-right">
                          <span className="text-[13px] text-muted-foreground lg:hidden">
                            Tổng thu
                          </span>
                          <span>{formatVndCurrency(row.totalRevenue)}</span>
                        </div>

                        <div className="flex items-center justify-between text-[15px] tabular-nums lg:block lg:text-right">
                          <span className="text-[13px] text-muted-foreground lg:hidden">
                            Hoàn &amp; phí
                          </span>
                          <span className="text-muted-foreground">
                            - {formatVndCurrency(totalDeduction)}
                          </span>
                        </div>

                        <div className="flex items-center justify-between text-[15px] font-semibold tabular-nums lg:block lg:text-right">
                          <span className="text-[13px] font-normal text-muted-foreground lg:hidden">
                            Thực nhận
                          </span>
                          <span className="text-success">
                            {formatVndCurrency(row.netPayout)}
                          </span>
                        </div>

                        <div className="flex items-center justify-end gap-2">
                          <Badge variant={statusVariants[row.status]}>
                            {statusLabels[row.status]}
                          </Badge>
                          {open ? (
                            <ChevronDown
                              aria-hidden="true"
                              className="size-4 text-muted-foreground"
                            />
                          ) : (
                            <ChevronRight
                              aria-hidden="true"
                              className="size-4 text-muted-foreground"
                            />
                          )}
                        </div>
                      </button>

                      {open && (
                        <div className="mx-2 mb-3 space-y-2 rounded-2xl bg-muted p-4 text-[15px]">
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="text-muted-foreground">
                              Tổng tiền vé đã thu
                            </span>
                            <strong className="font-semibold tabular-nums">
                              {formatVndCurrency(row.totalRevenue)}
                            </strong>
                          </div>
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="text-muted-foreground">
                              Hoàn vé đã xử lý
                            </span>
                            <strong className="font-semibold tabular-nums">
                              - {formatVndCurrency(row.refundDeduction)}
                            </strong>
                          </div>
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="text-muted-foreground">
                              Phí nền tảng TicketHub (
                              {formatBpsPercent(row.platformFeeRateBps)})
                            </span>
                            <strong className="font-semibold tabular-nums">
                              - {formatVndCurrency(row.platformFee)}
                            </strong>
                          </div>
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="text-muted-foreground">
                              Phí cổng thanh toán VNPay (
                              {formatBpsPercent(row.gatewayFeeRateBps)})
                            </span>
                            <strong className="font-semibold tabular-nums">
                              - {formatVndCurrency(row.gatewayFee)}
                            </strong>
                          </div>
                          <div className="flex items-baseline justify-between gap-3 border-t border-border pt-2">
                            <strong className="font-semibold">
                              Số tiền thực nhận
                            </strong>
                            <strong className="font-semibold text-success tabular-nums">
                              {formatVndCurrency(row.netPayout)}
                            </strong>
                          </div>
                          <div className="pt-1">
                            <Link
                              href={`/organizer/dashboard?eventId=${row.eventId}`}
                              className="inline-flex min-h-11 items-center gap-1 text-[13px] font-semibold text-primary hover:underline"
                            >
                              <span>Xem doanh thu sự kiện</span>
                              <ChevronRight
                                aria-hidden="true"
                                className="size-4"
                              />
                            </Link>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
