"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { useSession } from "@/features/identity";
import { Button } from "@/shared/ui/button";
import { cn } from "@/shared/lib/utils";
import {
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
  cn(
    active &&
      "bg-foreground text-background ring-foreground hover:bg-foreground",
  );

export function RevenueDashboard({ eventId }: { eventId: string }) {
  const { user } = useSession();
  const [filter, setFilter] = useState<{
    preset: PeriodPreset | "custom";
    period: ReportPeriod;
  }>({ preset: "all", period: periodPreset("all") });
  const [filtering, setFiltering] = useState(false);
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
  const groups = salesGroups(data?.sales || []);
  const days = groups.daily.slice(-CHART_DAYS);
  const maxRevenue = Math.max(1, ...days.map((sale) => sale.revenue));
  const filterNote = [
    period.from ? `${day(period.from)} đến ${day(period.to)}` : "",
    period.ticketTypeId
      ? `Hạng vé: ${types.data?.find((type) => type.id === period.ticketTypeId)?.name || "Đã chọn"}`
      : "",
    period.voucherCode ? `Voucher: ${period.voucherCode}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="space-y-4">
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
            onClick={() => setFilter({ preset, period: periodPreset(preset) })}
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
          <section
            className={`${panelClass} space-y-6`}
            aria-label="Tổng quan doanh thu"
          >
            <dl className="grid gap-4 sm:grid-cols-2">
              {[
                {
                  label: "Doanh thu sau hoàn tiền",
                  value: formatVndCurrency(summary.net_revenue),
                  note: `Đã trừ ${formatVndCurrency(summary.total_refunded_amount)} hoàn cho khách`,
                },
                {
                  label: "Vé đã bán",
                  value: `${formatNumberVi(summary.total_sold_tickets)} vé`,
                  note: `${formatNumberVi(summary.total_cancelled_tickets)} vé đã hủy`,
                },
              ].map((item) => (
                <div key={item.label} className="min-w-0">
                  <dt className="text-[13px] text-muted-foreground">
                    {item.label}
                  </dt>
                  <dd className="text-[28px] font-semibold tracking-tight wrap-anywhere tabular-nums">
                    {item.value}
                  </dd>
                  <dd className="text-[13px] text-muted-foreground">
                    {item.note}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="space-y-4">
              <div>
                <h2 className={sectionTitleClass}>Doanh thu theo ngày</h2>
                <p className="text-[13px] text-muted-foreground">
                  {groups.daily.length > CHART_DAYS
                    ? `${CHART_DAYS} ngày có doanh thu gần nhất`
                    : "Chỉ các ngày có doanh thu"}{" "}
                  · chưa trừ hoàn tiền
                </p>
              </div>
              {data.salesTooLarge ? (
                <p className="text-[15px] text-muted-foreground">
                  Kỳ này có quá nhiều dữ liệu để vẽ biểu đồ và chia theo hạng
                  vé. Chọn kỳ ngắn hơn hoặc xuất báo cáo.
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
                    className="flex h-32 items-end gap-2"
                  >
                    {days.map((sale) => (
                      <div
                        key={sale.date}
                        title={`${day(sale.date)}: ${formatVndCurrency(sale.revenue)}`}
                        className={cn(
                          "max-w-16 flex-1 rounded-t-lg bg-primary",
                          sale.revenue > 0 && "min-h-2",
                        )}
                        style={{
                          height: `${(Math.max(0, sale.revenue) / maxRevenue) * 100}%`,
                        }}
                      />
                    ))}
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
            </div>
            <p className="text-[13px] text-muted-foreground">
              Cập nhật lúc {formatDateTimeVi(summary.refreshed_at)}
            </p>
          </section>
          {Boolean(groups.ticketTypes.length) && (
            <section className={panelClass} aria-label="Theo hạng vé">
              <h2 className={sectionTitleClass}>Theo hạng vé</h2>
              <p className="text-[13px] text-muted-foreground">
                Chưa trừ hoàn tiền
              </p>
              <ul className="divide-y divide-border">
                {groups.ticketTypes.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-4 py-4"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold">{item.name}</p>
                      <p className="text-[13px] text-muted-foreground">
                        {formatNumberVi(item.sold)} vé
                      </p>
                    </div>
                    <p className="font-semibold tabular-nums">
                      {formatVndCurrency(item.revenue)}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      <ReportExports
        eventId={eventId}
        period={period}
        ticketTypes={types.data || []}
      />
    </div>
  );
}
