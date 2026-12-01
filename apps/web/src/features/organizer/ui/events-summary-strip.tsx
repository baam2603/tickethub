"use client";

import {
  formatVndCurrency as formatVnd,
  formatNumberVi,
} from "@/shared/lib/format-vi";
import { cn } from "@/shared/lib/utils";
import type { OrganizerEventsScreen } from "./use-organizer-events-screen";

/** Dải 4 chỉ số 1 dòng siêu gọn, bấm trực tiếp để lọc nhanh. */
export function EventsSummaryStrip({ vm }: { vm: OrganizerEventsScreen }) {
  const { selectedStatus, selectedSort, metrics, handleSummaryStripClick } = vm;

  const items = [
    {
      key: "SOLD" as const,
      label: "Vé đã bán",
      value: formatNumberVi(metrics.totalSold),
      valueClass: "text-foreground",
      active: selectedStatus === "PUBLISHED" && selectedSort !== "revenue_desc",
    },
    {
      key: "REVENUE" as const,
      label: "Doanh thu",
      value: formatVnd(metrics.totalRevenue),
      valueClass: "text-primary",
      active: selectedSort === "revenue_desc",
    },
    {
      key: "UPCOMING" as const,
      label: "Sắp diễn ra",
      value: `${metrics.upcomingCount} sự kiện`,
      valueClass: "text-foreground",
      active: selectedStatus === "PUBLISHED" && selectedSort === "date_asc",
    },
    {
      key: "ACTION" as const,
      label: "Cần xử lý",
      value: `${metrics.actionRequiredCount} sự kiện`,
      valueClass:
        metrics.actionRequiredCount > 0 ? "text-warning" : "text-foreground",
      active: selectedStatus === "ACTION_REQUIRED",
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-1 rounded-3xl bg-background p-1.5 shadow-sheet md:flex md:items-center md:rounded-full">
      {items.map((item, idx) => (
        <div
          key={item.key}
          className="flex min-w-0 flex-1 items-center md:gap-1"
        >
          {idx > 0 && (
            <span
              aria-hidden="true"
              className="hidden h-5 w-px shrink-0 bg-checkout-border md:block"
            />
          )}
          <button
            type="button"
            onClick={() => handleSummaryStripClick(item.key)}
            className={cn(
              "flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-2xl px-4 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary md:rounded-full motion-reduce:transition-none",
              item.active ? "bg-accent" : "hover:bg-muted",
            )}
          >
            <span className="truncate text-[13px] text-foreground/75">
              {item.label}
            </span>
            <span
              className={cn(
                "shrink-0 text-[15px] font-semibold tabular-nums",
                item.valueClass,
              )}
            >
              {item.value}
            </span>
          </button>
        </div>
      ))}
    </div>
  );
}
