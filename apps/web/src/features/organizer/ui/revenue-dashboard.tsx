"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { useSession } from "@/features/identity";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { cn } from "@/shared/lib/utils";
import {
  formatBpsPercent,
  formatDateTimeVi,
  formatNumberVi,
  formatVndCurrency,
} from "@/shared/lib/format-vi";
import { organizerOperationsApi as api } from "../api/organizer-operations-api";
import {
  periodPreset,
  salesGroups,
  type PeriodPreset,
  type ReportPeriod,
} from "../domain/operations";
import {
  panelClass,
  sectionTitleClass,
  QueryMessage,
  day,
} from "./operations-shared";
import { ReportExports } from "./report-exports";
import { ReportFilterDialog } from "./report-filter-dialog";

const presets: [PeriodPreset, string][] = [
  ["week", "7 ngày"],
  ["month", "Tháng này"],
  ["all", "Từ đầu"],
];
const CHART_DAYS = 14;
const chip = (active: boolean) =>
  cn(active && "bg-foreground text-background ring-0 hover:bg-foreground");

function pct1(val: number): string {
  return `${val.toFixed(1).replace(".", ",")}%`;
}

export function RevenueDashboard({ eventId }: { eventId: string }) {
  const { user } = useSession();
  const [filter, setFilter] = useState<{
    preset: PeriodPreset | "custom";
    period: ReportPeriod;
  }>({ preset: "all", period: periodPreset("all") });
  const [filtering, setFiltering] = useState(false);
  const [wfOpen, setWfOpen] = useState(false);
  const [activeDayDate, setActiveDayDate] = useState<string | null>(null);
  const { period } = filter;

  const report = useQuery({
    queryKey: ["organizer", user?.id, eventId, "report", period],
    queryFn: ({ signal }) => api.report(eventId, period, signal),
    retry: false,
  });
  const types = useQuery({
    queryKey: ["organizer", user?.id, eventId, "ticket-types"],
    queryFn: ({ signal }) => api.ticketTypes(eventId, signal),
    retry: false,
  });

  const data = report.data;
  const summary = data?.summary;
  const feeEstimate =
    filter.preset === "all" ? (data?.analytics?.feeEstimate ?? null) : null;
  const groups = salesGroups(data?.sales || []);
  const days = groups.daily.slice(-CHART_DAYS);
  const maxRevenue = Math.max(1, ...days.map((sale) => sale.revenue));
  const selectedDay =
    days.find((d) => d.date === activeDayDate) ?? days.at(-1) ?? null;

  const filterNote = [
    period.from ? `${day(period.from)} đến ${day(period.to)}` : "",
    period.ticketTypeId
      ? `Hạng vé: ${types.data?.find((type) => type.id === period.ticketTypeId)?.name || "Đã chọn"}`
      : "",
    period.voucherCode ? `Voucher: ${period.voucherCode}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const tierTotal = groups.ticketTypes.reduce(
    (sum, item) => sum + Math.max(0, item.revenue),
    0,
  );

  const totalFee = feeEstimate
    ? feeEstimate.platformFee + feeEstimate.gatewayFee
    : 0;
  const totalFeeBps = feeEstimate
    ? feeEstimate.platformFeeRateBps + feeEstimate.gatewayFeeRateBps
    : 0;
  const wfDenom =
    feeEstimate && summary
      ? Math.max(
          1,
          summary.paid_revenue,
          feeEstimate.netPayout + totalFee + summary.total_refunded_amount,
        )
      : 1;
  const netPct = feeEstimate
    ? Math.max(0, (feeEstimate.netPayout * 100) / wfDenom)
    : 0;
  const feePct = feeEstimate ? Math.max(0, (totalFee * 100) / wfDenom) : 0;
  const refPct =
    feeEstimate && summary && summary.total_refunded_amount > 0
      ? Math.max(0, 100 - netPct - feePct)
      : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Kỳ báo cáo"
          className="flex flex-wrap gap-2"
        >
          {presets.map(([preset, label]) => (
            <Button
              key={preset}
              variant="surface"
              aria-pressed={filter.preset === preset}
              className={chip(filter.preset === preset)}
              onClick={() =>
                setFilter({ preset, period: periodPreset(preset) })
              }
            >
              {label}
            </Button>
          ))}
          <Button
            variant="surface"
            aria-pressed={filter.preset === "custom"}
            className={chip(filter.preset === "custom")}
            onClick={() => setFiltering(true)}
          >
            Tùy chọn
          </Button>
        </div>

        <ReportExports
          eventId={eventId}
          period={period}
          ticketTypes={types.data || []}
        />
      </div>

      {filter.preset === "custom" && filterNote && (
        <p className="text-[13px] text-muted-foreground">
          Đang lọc: {filterNote}
        </p>
      )}

      {filtering && (
        <ReportFilterDialog
          period={period}
          ticketTypes={types.data}
          typesFailed={Boolean(types.error)}
          retryTypes={() => void types.refetch()}
          onApply={(next) => {
            setFilter({ preset: "custom", period: next });
            setFiltering(false);
          }}
          onClose={() => setFiltering(false)}
        />
      )}

      <QueryMessage
        loading={report.isPending}
        error={report.error}
        retry={() => void report.refetch()}
      />

      {data && !summary && (
        <p className={panelClass}>
          Chưa có dữ liệu tổng hợp cho sự kiện. Vui lòng chờ tiến trình báo cáo
          cập nhật.
        </p>
      )}

      {summary && (
        <>
          {/* 1. The KPI 4 cot ngang + Thanh phan tach phi thu gon */}
          <section
            className={`${panelClass} space-y-4`}
            aria-label="Tổng quan doanh thu"
          >
            {feeEstimate ? (
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-[1.35fr_1fr_1fr_0.85fr]">
                <div className="min-w-0">
                  <dt className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
                    <span>
                      {feeEstimate.status === "FINALIZED"
                        ? "Thực nhận đã chốt"
                        : "Thực nhận dự kiến"}
                    </span>
                    <Badge
                      variant={
                        feeEstimate.status === "FINALIZED"
                          ? "success"
                          : "neutral"
                      }
                      className={cn(
                        feeEstimate.status !== "FINALIZED" &&
                          "bg-accent text-accent-foreground",
                      )}
                    >
                      {feeEstimate.status === "FINALIZED"
                        ? "Đã chốt"
                        : "Dự toán"}
                    </Badge>
                  </dt>
                  <dd className="mt-1 text-[28px] leading-tight font-semibold tracking-tight text-success wrap-anywhere tabular-nums">
                    {formatVndCurrency(feeEstimate.netPayout)}
                  </dd>
                  <dd className="mt-0.5 text-[13px] text-muted-foreground">
                    Đã trừ hoàn vé và phí {formatBpsPercent(totalFeeBps)}
                  </dd>
                </div>

                <div className="min-w-0 border-t border-border pt-3 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4">
                  <dt className="text-[13px] text-muted-foreground">
                    Doanh thu sau hoàn tiền
                  </dt>
                  <dd className="mt-1 text-[17px] font-semibold tracking-tight text-foreground wrap-anywhere tabular-nums">
                    {formatVndCurrency(summary.net_revenue)}
                  </dd>
                  <dd className="mt-0.5 text-[13px] text-muted-foreground">
                    Đã trừ {formatVndCurrency(summary.total_refunded_amount)}{" "}
                    hoàn cho khách
                  </dd>
                </div>

                <div className="min-w-0 border-t border-border pt-3 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-4">
                  <dt className="text-[13px] text-muted-foreground">
                    Phí nền tảng &amp; VNPay
                  </dt>
                  <dd className="mt-1 text-[17px] font-semibold tracking-tight text-foreground wrap-anywhere tabular-nums">
                    {formatVndCurrency(totalFee)}
                  </dd>
                  <dd className="mt-0.5 text-[13px] text-muted-foreground">
                    {formatBpsPercent(feeEstimate.platformFeeRateBps)} sàn ·{" "}
                    {formatBpsPercent(feeEstimate.gatewayFeeRateBps)} VNPay
                  </dd>
                </div>

                <div className="min-w-0 border-t border-border pt-3 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4">
                  <dt className="text-[13px] text-muted-foreground">
                    Vé đã bán
                  </dt>
                  <dd className="mt-1 text-[17px] font-semibold tracking-tight text-foreground tabular-nums">
                    {formatNumberVi(summary.total_sold_tickets)} vé
                  </dd>
                  <dd className="mt-0.5 text-[13px] text-muted-foreground">
                    {formatNumberVi(summary.total_cancelled_tickets)} vé đã hủy
                  </dd>
                </div>
              </dl>
            ) : (
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="min-w-0">
                  <dt className="text-[13px] text-muted-foreground">
                    Doanh thu sau hoàn tiền
                  </dt>
                  <dd className="mt-1 text-[28px] leading-tight font-semibold tracking-tight text-foreground wrap-anywhere tabular-nums">
                    {formatVndCurrency(summary.net_revenue)}
                  </dd>
                  <dd className="mt-0.5 text-[13px] text-muted-foreground">
                    Đã trừ {formatVndCurrency(summary.total_refunded_amount)}{" "}
                    hoàn cho khách
                  </dd>
                </div>

                <div className="min-w-0 border-t border-border pt-3 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4">
                  <dt className="text-[13px] text-muted-foreground">
                    Phí nền tảng &amp; VNPay
                  </dt>
                  <dd className="mt-1 text-[17px] font-semibold tracking-tight text-foreground">
                    Chưa tính
                  </dd>
                  <dd className="mt-0.5 text-[13px] text-muted-foreground">
                    Chọn Từ đầu để xem thực nhận sau phí
                  </dd>
                </div>

                <div className="min-w-0 border-t border-border pt-3 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4">
                  <dt className="text-[13px] text-muted-foreground">
                    Vé đã bán
                  </dt>
                  <dd className="mt-1 text-[17px] font-semibold tracking-tight text-foreground tabular-nums">
                    {formatNumberVi(summary.total_sold_tickets)} vé
                  </dd>
                  <dd className="mt-0.5 text-[13px] text-muted-foreground">
                    {formatNumberVi(summary.total_cancelled_tickets)} vé đã hủy
                  </dd>
                </div>
              </dl>
            )}

            {feeEstimate && (
              <div className="space-y-3 rounded-2xl bg-muted px-4 py-3">
                <div
                  className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-fill"
                  aria-hidden="true"
                >
                  <div
                    className="h-full bg-success"
                    style={{ width: `${netPct.toFixed(1)}%` }}
                  />
                  <div
                    className="h-full bg-primary"
                    style={{ width: `${feePct.toFixed(1)}%` }}
                  />
                  <div
                    className="h-full bg-control-border"
                    style={{ width: `${refPct.toFixed(1)}%` }}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-4 text-[13px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block size-2 rounded-full bg-success"
                        aria-hidden="true"
                      />
                      Thực nhận {pct1(netPct)}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block size-2 rounded-full bg-primary"
                        aria-hidden="true"
                      />
                      Phí sàn &amp; VNPay {pct1(feePct)}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block size-2 rounded-full bg-control-border"
                        aria-hidden="true"
                      />
                      Hoàn vé {pct1(refPct)}
                    </span>
                  </div>

                  <button
                    type="button"
                    aria-expanded={wfOpen}
                    onClick={() => setWfOpen((prev) => !prev)}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full bg-background px-4 text-[13px] font-semibold text-foreground shadow-sm transition-colors hover:bg-fill motion-reduce:transition-none"
                  >
                    <span>{wfOpen ? "Thu gọn" : "Xem phân tách chi tiết"}</span>
                    <ChevronDown
                      aria-hidden="true"
                      className={cn(
                        "size-4 transition-transform duration-150 motion-reduce:transition-none",
                        wfOpen && "rotate-180",
                      )}
                    />
                  </button>
                </div>

                {wfOpen && (
                  <div className="grid grid-cols-1 gap-x-8 gap-y-2 border-t border-border pt-3 text-[15px] sm:grid-cols-2">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-muted-foreground">
                        Tổng tiền vé đã thu
                      </span>
                      <strong className="font-semibold tabular-nums">
                        {formatVndCurrency(summary.paid_revenue)}
                      </strong>
                    </div>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-muted-foreground">
                        Phí nền tảng TicketHub (
                        {formatBpsPercent(feeEstimate.platformFeeRateBps)})
                      </span>
                      <strong className="font-semibold tabular-nums">
                        - {formatVndCurrency(feeEstimate.platformFee)}
                      </strong>
                    </div>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-muted-foreground">
                        Hoàn vé đã xử lý
                      </span>
                      <strong className="font-semibold tabular-nums">
                        - {formatVndCurrency(summary.total_refunded_amount)}
                      </strong>
                    </div>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-muted-foreground">
                        Phí cổng thanh toán VNPay (
                        {formatBpsPercent(feeEstimate.gatewayFeeRateBps)})
                      </span>
                      <strong className="font-semibold tabular-nums">
                        - {formatVndCurrency(feeEstimate.gatewayFee)}
                      </strong>
                    </div>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-muted-foreground">
                        Doanh thu sau hoàn tiền
                      </span>
                      <strong className="font-semibold tabular-nums">
                        {formatVndCurrency(summary.net_revenue)}
                      </strong>
                    </div>
                    <div className="flex items-baseline justify-between gap-3">
                      <strong className="font-semibold text-success">
                        {feeEstimate.status === "FINALIZED"
                          ? "Thực nhận đã chốt"
                          : "Thực nhận dự kiến"}
                      </strong>
                      <strong className="font-semibold text-success tabular-nums">
                        {formatVndCurrency(feeEstimate.netPayout)}
                      </strong>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 2. Luoi 2 cot (7:5): Nhieu hang ve ben trai + Bieu do theo ngay ben phai */}
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
            <section
              className={`${panelClass} space-y-3 lg:col-span-7`}
              aria-label="Theo hạng vé"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 className={sectionTitleClass}>
                    Theo hạng vé ({groups.ticketTypes.length} khu vực)
                  </h2>
                  <p className="text-[13px] text-muted-foreground">
                    Chưa trừ hoàn tiền
                  </p>
                </div>
                {groups.ticketTypes.length > 0 && (
                  <span className="text-[13px] text-muted-foreground tabular-nums">
                    Tổng: {formatVndCurrency(tierTotal)}
                  </span>
                )}
              </div>

              {data.salesTooLarge ? (
                <p className="text-[15px] text-muted-foreground">
                  Kỳ này có quá nhiều dữ liệu để hiển thị chi tiết. Chọn kỳ ngắn
                  hơn hoặc xuất báo cáo.
                </p>
              ) : groups.ticketTypes.length === 0 ? (
                <p className="text-[15px] text-muted-foreground">
                  Chưa có doanh thu theo hạng vé trong khoảng thời gian này.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-[15px]">
                    <thead>
                      <tr className="border-b border-border text-left text-[13px] font-semibold text-muted-foreground">
                        <th className="px-2 pb-2">Hạng vé</th>
                        <th className="hidden px-2 pb-2 text-right sm:table-cell">
                          Đã bán
                        </th>
                        <th className="hidden px-2 pb-2 sm:table-cell">
                          Tỷ trọng
                        </th>
                        <th className="px-2 pb-2 text-right">Doanh thu</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {groups.ticketTypes.map((item) => {
                        const share =
                          tierTotal > 0
                            ? Math.round(
                                (Math.max(0, item.revenue) * 100) / tierTotal,
                              )
                            : 0;
                        return (
                          <tr key={item.id}>
                            <td className="h-12 px-2 py-2 align-middle">
                              <span className="font-semibold text-foreground">
                                {item.name}
                              </span>
                              <div className="text-[13px] text-muted-foreground sm:hidden">
                                {formatNumberVi(item.sold)} vé · {share}%
                              </div>
                            </td>
                            <td className="hidden h-12 px-2 py-2 text-right align-middle tabular-nums sm:table-cell">
                              {formatNumberVi(item.sold)}
                            </td>
                            <td className="hidden h-12 px-2 py-2 align-middle sm:table-cell">
                              <div className="flex min-w-28 items-center gap-2">
                                <div
                                  className="h-1.5 flex-1 overflow-hidden rounded-full bg-field"
                                  aria-hidden="true"
                                >
                                  <div
                                    className="h-full rounded-full bg-primary"
                                    style={{ width: `${share}%` }}
                                  />
                                </div>
                                <span className="w-9 text-right text-[13px] text-muted-foreground tabular-nums">
                                  {share}%
                                </span>
                              </div>
                            </td>
                            <td className="h-12 px-2 py-2 text-right align-middle font-semibold whitespace-nowrap tabular-nums">
                              {formatVndCurrency(item.revenue)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section
              className={`${panelClass} space-y-4 lg:col-span-5`}
              aria-label="Doanh thu theo ngày"
            >
              <div>
                <h2 className={sectionTitleClass}>Doanh thu theo ngày</h2>
                <p className="text-[13px] text-muted-foreground">
                  {groups.daily.length > CHART_DAYS
                    ? `${CHART_DAYS} ngày có doanh thu gần nhất`
                    : "Chỉ các ngày có doanh thu"}{" "}
                  · chưa trừ hoàn tiền
                </p>
                {selectedDay && (
                  <p className="mt-1 text-[15px] font-semibold text-primary tabular-nums">
                    {day(selectedDay.date)}:{" "}
                    {formatVndCurrency(selectedDay.revenue)}
                  </p>
                )}
              </div>

              {data.salesTooLarge ? (
                <p className="text-[15px] text-muted-foreground">
                  Kỳ này có quá nhiều dữ liệu để vẽ biểu đồ. Chọn kỳ ngắn hơn
                  hoặc xuất báo cáo.
                </p>
              ) : !days.length ? (
                <p className="text-[15px] text-muted-foreground">
                  Chưa có khoản thu trong khoảng thời gian này.
                </p>
              ) : (
                <>
                  <div
                    role="img"
                    aria-label={`Doanh thu theo ngày, chưa trừ hoàn tiền. ${days.map((sale) => `${day(sale.date)}: ${formatVndCurrency(sale.revenue)}`).join("; ")}`}
                    className="flex h-44 items-end gap-1.5"
                  >
                    {days.map((sale) => {
                      const active = selectedDay?.date === sale.date;
                      const hPct =
                        sale.revenue > 0
                          ? Math.max(
                              10,
                              Math.round(
                                (Math.max(0, sale.revenue) / maxRevenue) * 100,
                              ),
                            )
                          : 0;
                      return (
                        <div
                          key={sale.date}
                          title={`${day(sale.date)}: ${formatVndCurrency(sale.revenue)}`}
                          onClick={() => setActiveDayDate(sale.date)}
                          className={cn(
                            "max-w-16 flex-1 cursor-pointer rounded-t-lg transition-colors motion-reduce:transition-none",
                            sale.revenue > 0 && "min-h-2",
                            active
                              ? "bg-primary"
                              : "bg-primary/35 hover:bg-primary",
                          )}
                          style={{ height: `${hPct}%` }}
                        />
                      );
                    })}
                  </div>
                  <p className="flex justify-between gap-4 text-[13px] text-muted-foreground">
                    <span>{day(days[0]!.date)}</span>
                    {days.length > 1 && <span>{day(days.at(-1)!.date)}</span>}
                  </p>
                  <details className="group">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-full text-[15px] font-semibold hover:underline focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                      Xem số tiền từng ngày
                      <ChevronDown
                        aria-hidden="true"
                        className="size-4 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
                      />
                    </summary>
                    <ul className="divide-y divide-border">
                      {days.map((sale) => (
                        <li
                          key={sale.date}
                          className="flex justify-between gap-4 py-2 tabular-nums"
                        >
                          <span>{day(sale.date)}</span>
                          <span>{formatVndCurrency(sale.revenue)}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                </>
              )}

              <p className="text-[13px] text-muted-foreground">
                Cập nhật lúc {formatDateTimeVi(summary.refreshed_at)}
              </p>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
