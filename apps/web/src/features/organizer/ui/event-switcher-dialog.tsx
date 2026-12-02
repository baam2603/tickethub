"use client";

import { useMemo, useState } from "react";
import { Check } from "lucide-react";
import { cn } from "@/shared/lib/utils";
import { formatDateVi, formatNumberVi } from "@/shared/lib/format-vi";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import type { OperationEvent } from "../domain/operations";

export function eventStatusMeta(status?: string | null): {
  label: string;
  variant: "success" | "warning" | "destructive" | "neutral";
} {
  switch (status) {
    case "PUBLISHED":
      return { label: "Đang mở bán", variant: "success" };
    case "COMPLETED":
      return { label: "Đã kết thúc", variant: "neutral" };
    case "PENDING_APPROVAL":
      return { label: "Chờ duyệt", variant: "warning" };
    case "SUSPENDED":
      return { label: "Tạm dừng", variant: "warning" };
    case "CANCELLED":
      return { label: "Đã hủy", variant: "destructive" };
    case "DRAFT":
      return { label: "Bản nháp", variant: "neutral" };
    default:
      return { label: "Sự kiện", variant: "neutral" };
  }
}

type FilterKey = "ALL" | "PUBLISHED" | "COMPLETED";

export function EventSwitcherDialog({
  events,
  activeEventId,
  onSelect,
  onClose,
}: {
  events: OperationEvent[];
  activeEventId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<FilterKey>("ALL");

  const counts = useMemo(() => {
    let onSale = 0;
    let ended = 0;
    for (const ev of events) {
      if (ev.status === "PUBLISHED") onSale += 1;
      else if (ev.status === "COMPLETED") ended += 1;
    }
    return { all: events.length, onSale, ended };
  }, [events]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return events.filter((ev) => {
      if (statusFilter !== "ALL" && ev.status !== statusFilter) return false;
      if (!q) return true;
      return (
        ev.title.toLowerCase().includes(q) ||
        (ev.city ?? "").toLowerCase().includes(q)
      );
    });
  }, [events, query, statusFilter]);

  const filterChips: { key: FilterKey; label: string; count: number }[] = [
    { key: "ALL", label: "Tất cả", count: counts.all },
    { key: "PUBLISHED", label: "Đang mở bán", count: counts.onSale },
    { key: "COMPLETED", label: "Đã kết thúc", count: counts.ended },
  ];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[85vh] flex-col gap-4 overflow-hidden sm:max-w-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <DialogTitle>Chọn sự kiện vận hành</DialogTitle>
            <DialogDescription>
              Tìm theo tên sự kiện, thành phố hoặc lọc theo trạng thái
            </DialogDescription>
          </div>
          <Button type="button" variant="secondary" onClick={onClose}>
            Đóng
          </Button>
        </div>

        <Input
          autoFocus
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Tìm tên sự kiện hoặc thành phố..."
          aria-label="Tìm tên sự kiện hoặc thành phố"
        />

        <div
          role="group"
          aria-label="Lọc trạng thái sự kiện"
          className="flex flex-wrap gap-2"
        >
          {filterChips.map((chip) => {
            const active = statusFilter === chip.key;
            return (
              <Button
                key={chip.key}
                type="button"
                variant="surface"
                aria-pressed={active}
                onClick={() => setStatusFilter(chip.key)}
                className={cn(
                  "text-[13px]",
                  active &&
                    "bg-foreground text-background ring-0 hover:bg-foreground",
                )}
              >
                {chip.label} ({chip.count})
              </Button>
            );
          })}
        </div>

        <div className="-mx-2 flex-1 space-y-1 overflow-y-auto px-2">
          {filtered.length === 0 ? (
            <p className="px-2 py-4 text-[13px] text-muted-foreground">
              Không tìm thấy sự kiện phù hợp.
            </p>
          ) : (
            filtered.map((ev) => {
              const active = ev.id === activeEventId;
              const meta = eventStatusMeta(ev.status);
              const sold = (ev.ticketTypes ?? []).reduce(
                (sum, tt) => sum + (tt.soldCount ?? 0),
                0,
              );
              const subtitleParts = [
                ev.startTime ? formatDateVi(ev.startTime) : "",
                ev.city || "",
                ev.ticketTypes ? `${formatNumberVi(sold)} vé đã bán` : "",
              ].filter(Boolean);

              return (
                <button
                  key={ev.id}
                  type="button"
                  aria-current={active ? "true" : undefined}
                  onClick={() => onSelect(ev.id)}
                  className={cn(
                    "flex min-h-[52px] w-full cursor-pointer items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-left transition-colors motion-reduce:transition-none",
                    active ? "bg-accent" : "hover:bg-muted",
                  )}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="truncate text-[15px] font-semibold text-foreground">
                      {ev.title}
                    </div>
                    {subtitleParts.length > 0 && (
                      <p className="truncate text-[13px] text-muted-foreground">
                        {subtitleParts.join(" · ")}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {ev.status && (
                      <Badge variant={meta.variant}>{meta.label}</Badge>
                    )}
                    <span className="inline-flex w-5 justify-end text-primary">
                      {active && (
                        <Check aria-hidden="true" className="size-4" />
                      )}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
