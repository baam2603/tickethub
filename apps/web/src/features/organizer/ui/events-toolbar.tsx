"use client";

import { Search, X } from "lucide-react";
import { formatDateVi } from "@/shared/lib/format-vi";
import { CustomSelect } from "@/shared/ui/custom-select";
import { DateRangePopover } from "@/shared/ui/date-range-popover";
import { Input } from "@/shared/ui/input";
import type { OrganizerEventsScreen } from "./use-organizer-events-screen";
import {
  STATUS_SELECT_OPTIONS,
  CITY_SELECT_OPTIONS,
  SORT_SELECT_OPTIONS,
} from "./organizer-events-content-helpers";

/** Khoi giao dien: toolbar. */
export function EventsToolbar({ vm }: { vm: OrganizerEventsScreen }) {
  const {
    searchInput,
    setSearchInput,
    selectedStatus,
    setSelectedStatus,
    selectedCity,
    setSelectedCity,
    selectedSort,
    setSelectedSort,
    fromDate,
    setFromDate,
    toDate,
    setToDate,
    setCurrentPage,
    updateUrlParams,
    filteredEvents,
    handleClearFilters,
    hasActiveFilters,
  } = vm;

  return (
    <div className="space-y-3 rounded-3xl bg-background p-4 shadow-sheet">
      <div className="flex flex-wrap items-center gap-2.5 xl:flex-nowrap">
        {/* Search Input (flexible) */}
        <div className="relative min-w-[220px] flex-1">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm sự kiện, địa điểm..."
            className="pr-10 pl-10"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput("")}
              aria-label="Xóa từ khóa tìm kiếm"
              className="absolute top-1/2 right-2 flex size-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-fill hover:text-foreground motion-reduce:transition-none"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Status Filter (CustomSelect) */}
        <div className="w-[185px] shrink-0">
          <CustomSelect
            value={selectedStatus}
            onChange={(val) => {
              setSelectedStatus(val);
              setCurrentPage(1);
              updateUrlParams({ status: val, page: 1 });
            }}
            options={STATUS_SELECT_OPTIONS}
            ariaLabel="Lọc theo trạng thái"
          />
        </div>

        {/* City Filter (CustomSelect) */}
        <div className="w-[195px] shrink-0">
          <CustomSelect
            value={selectedCity}
            onChange={(val) => {
              setSelectedCity(val);
              setCurrentPage(1);
              updateUrlParams({ city: val, page: 1 });
            }}
            options={CITY_SELECT_OPTIONS}
            ariaLabel="Lọc theo thành phố"
          />
        </div>

        {/* Date Range Popover */}
        <div className="w-[190px] shrink-0">
          <DateRangePopover
            fromDate={fromDate}
            toDate={toDate}
            onChange={(f, t) => {
              setFromDate(f);
              setToDate(t);
              setCurrentPage(1);
              updateUrlParams({ from: f, to: t, page: 1 });
            }}
          />
        </div>

        {/* Sort Selection (CustomSelect) */}
        <div className="w-[255px] shrink-0">
          <CustomSelect
            value={selectedSort}
            onChange={(val) => {
              setSelectedSort(val);
              updateUrlParams({ sort: val });
            }}
            options={SORT_SELECT_OPTIONS}
            ariaLabel="Sắp xếp danh sách"
          />
        </div>
      </div>

      {/* Active Filter Chips & Matching Count */}
      {hasActiveFilters && (
        <div className="flex flex-wrap items-center gap-2 border-t border-checkout-border pt-3 text-[13px]">
          <span className="font-semibold text-foreground/75">
            {filteredEvents.length} sự kiện:
          </span>

          {searchInput && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-fill px-3 py-1 text-[13px] leading-[normal] text-foreground">
              &quot;{searchInput}&quot;
              <button
                type="button"
                onClick={() => setSearchInput("")}
                aria-label="Xóa từ khóa"
                className="cursor-pointer hover:text-destructive"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </span>
          )}

          {selectedStatus !== "ALL" && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-fill px-3 py-1 text-[13px] leading-[normal] text-foreground">
              {selectedStatus === "ACTION_REQUIRED"
                ? "Cần xử lý"
                : STATUS_SELECT_OPTIONS.find((s) => s.value === selectedStatus)
                    ?.label || selectedStatus}
              <button
                type="button"
                onClick={() => {
                  setSelectedStatus("ALL");
                  updateUrlParams({ status: null });
                }}
                aria-label="Xóa lọc trạng thái"
                className="cursor-pointer hover:text-destructive"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </span>
          )}

          {selectedCity !== "ALL" && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-fill px-3 py-1 text-[13px] leading-[normal] text-foreground">
              {selectedCity}
              <button
                type="button"
                onClick={() => {
                  setSelectedCity("ALL");
                  updateUrlParams({ city: null });
                }}
                aria-label="Xóa lọc thành phố"
                className="cursor-pointer hover:text-destructive"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </span>
          )}

          {(fromDate || toDate) && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-fill px-3 py-1 text-[13px] leading-[normal] text-foreground">
              {fromDate ? formatDateVi(fromDate) : "..."} -{" "}
              {toDate ? formatDateVi(toDate) : "..."}
              <button
                type="button"
                onClick={() => {
                  setFromDate("");
                  setToDate("");
                  updateUrlParams({ from: null, to: null });
                }}
                aria-label="Xóa lọc ngày"
                className="cursor-pointer hover:text-destructive"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </span>
          )}

          <button
            type="button"
            onClick={handleClearFilters}
            className="ml-1 cursor-pointer font-semibold text-primary hover:underline"
          >
            Xóa bộ lọc
          </button>
        </div>
      )}
    </div>
  );
}
