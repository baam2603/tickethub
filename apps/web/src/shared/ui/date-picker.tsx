// apps/web/src/components/ui/date-picker.tsx
"use client";

import { useState, useRef, useEffect, useMemo, useId } from "react";
import { createPortal } from "react-dom";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  X,
} from "lucide-react";

// ==========================================
// 1. Single Date Picker (dd/mm/yyyy with Popover Calendar)
// ==========================================

interface DatePickerProps {
  value: string; // ISO date 'YYYY-MM-DD'
  onChange: (value: string) => void;
  minDate?: string; // 'YYYY-MM-DD'
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
  id?: string;
}

const VI_WEEKDAYS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

export function DatePicker({
  value,
  onChange,
  minDate,
  placeholder = "dd/mm/yyyy",
  ariaLabel,
  className = "",
  disabled = false,
  id: customId,
}: DatePickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [openUpward, setOpenUpward] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const autoId = useId();
  const id = customId || autoId;

  // User navigation override for month & year
  const [navMonthDate, setNavMonthDate] = useState<Date | null>(null);

  // Derived active view date
  const viewDate = useMemo(() => {
    if (navMonthDate) return navMonthDate;
    if (value) {
      const parts = value.split("-").map(Number);
      if (parts[0] && parts[1] && parts[2]) {
        return new Date(parts[0], parts[1] - 1, parts[2]);
      }
    }
    return new Date();
  }, [navMonthDate, value]);

  // Close calendar popover on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Esc đóng lịch dù tiêu điểm đang ở ô hay trong lịch.
  useEffect(() => {
    if (!isOpen) return;
    function handleEscape(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      const container = containerRef.current;
      if (container?.contains(document.activeElement))
        container.querySelector("button")?.focus();
      setIsOpen(false);
    }
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [isOpen]);

  // Format display as dd/mm/yyyy
  const displayValue = useMemo(() => {
    if (!value) return "";
    const parts = value.split("-");
    if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    return value;
  }, [value]);

  // Compute days in current view month
  const calendarDays = useMemo(() => {
    const year = viewDate.getFullYear();
    const month = viewDate.getMonth();

    const firstDayOfMonth = new Date(year, month, 1);
    const lastDayOfMonth = new Date(year, month + 1, 0);

    // Monday is index 0 in Vietnam (0 = Monday, 6 = Sunday)
    let startDayOfWeek = firstDayOfMonth.getDay() - 1;
    if (startDayOfWeek === -1) startDayOfWeek = 6;

    const totalDays = lastDayOfMonth.getDate();
    const days: Array<{
      day: number;
      dateString: string;
      isCurrentMonth: boolean;
    }> = [];

    // Previous month filler days
    const prevMonthLastDay = new Date(year, month, 0).getDate();
    for (let i = startDayOfWeek - 1; i >= 0; i--) {
      const d = prevMonthLastDay - i;
      const m = month === 0 ? 12 : month;
      const y = month === 0 ? year - 1 : year;
      days.push({
        day: d,
        dateString: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
        isCurrentMonth: false,
      });
    }

    // Current month days
    for (let d = 1; d <= totalDays; d++) {
      days.push({
        day: d,
        dateString: `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
        isCurrentMonth: true,
      });
    }

    // Next month filler days to complete grid
    const remaining = 42 - days.length;
    for (let d = 1; d <= remaining; d++) {
      const m = month === 11 ? 1 : month + 2;
      const y = month === 11 ? year + 1 : year;
      days.push({
        day: d,
        dateString: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
        isCurrentMonth: false,
      });
    }

    return days;
  }, [viewDate]);

  const handlePrevMonth = () => {
    setNavMonthDate(
      new Date(viewDate.getFullYear(), viewDate.getMonth() - 1, 1),
    );
  };

  const handleNextMonth = () => {
    setNavMonthDate(
      new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 1),
    );
  };

  const handleSelectDay = (dateStr: string) => {
    onChange(dateStr);
    setNavMonthDate(null);
    setIsOpen(false);
  };

  return (
    <div
      className={`relative inline-block w-full ${className}`}
      ref={containerRef}
    >
      <button
        ref={triggerRef}
        type="button"
        id={id}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setIsOpen((prev) => {
            if (!prev && triggerRef.current) {
              const rect = triggerRef.current.getBoundingClientRect();
              const spaceBelow = window.innerHeight - rect.bottom;
              setOpenUpward(spaceBelow < 380 && rect.top > spaceBelow);
              setAlignRight(rect.left + 320 > window.innerWidth - 16);
            }
            return !prev;
          });
        }}
        className={`flex h-12 w-full cursor-pointer items-center justify-between gap-2 rounded-full bg-field px-5 text-left text-[15px] text-foreground outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none ${
          isOpen ? "ring-2 ring-inset ring-primary" : ""
        }`}
      >
        <span className="truncate tabular-nums">
          {displayValue || (
            <span className="text-muted-foreground">{placeholder}</span>
          )}
        </span>
        <div className="flex items-center gap-1.5 shrink-0 text-muted-foreground">
          {value && !disabled && (
            <span
              role="button"
              tabIndex={0}
              aria-label="Xóa ngày"
              onClick={(e) => {
                e.stopPropagation();
                onChange("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.stopPropagation();
                  onChange("");
                }
              }}
              className="hover:text-foreground p-0.5 rounded cursor-pointer"
            >
              <X className="size-3.5" />
            </span>
          )}
          <CalendarIcon className="size-4" aria-hidden="true" />
        </div>
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Lịch chọn ngày"
          className={`absolute z-50 w-80 max-w-[calc(100vw-2rem)] rounded-3xl bg-popover p-4 text-popover-foreground shadow-sheet ring-1 ring-foreground/10 focus:outline-none ${
            openUpward ? "bottom-full mb-2" : "top-full mt-2"
          } ${alignRight ? "right-0" : "left-0"}`}
        >
          {/* Calendar Header */}
          <div className="mb-3 flex items-center justify-between">
            <button
              type="button"
              aria-label="Tháng trước"
              onClick={handlePrevMonth}
              className="flex size-9 cursor-pointer items-center justify-center rounded-full bg-fill text-foreground transition-colors hover:bg-fill-hover motion-reduce:transition-none"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
            </button>

            <span className="text-[15px] font-semibold text-foreground">
              Tháng {viewDate.getMonth() + 1}, {viewDate.getFullYear()}
            </span>

            <button
              type="button"
              aria-label="Tháng sau"
              onClick={handleNextMonth}
              className="flex size-9 cursor-pointer items-center justify-center rounded-full bg-fill text-foreground transition-colors hover:bg-fill-hover motion-reduce:transition-none"
            >
              <ChevronRight className="size-4" aria-hidden="true" />
            </button>
          </div>

          {/* Weekday headers */}
          <div className="grid grid-cols-7 gap-1 pb-2 text-center text-[13px] font-semibold text-muted-foreground">
            {VI_WEEKDAYS.map((wd) => (
              <span key={wd}>{wd}</span>
            ))}
          </div>

          {/* Day Grid */}
          <div className="grid grid-cols-7 gap-1 text-center">
            {calendarDays.map((item, idx) => {
              const isSelected = item.dateString === value;
              const isDisabled = Boolean(minDate && item.dateString < minDate);

              return (
                <button
                  key={`${item.dateString}-${idx}`}
                  type="button"
                  disabled={isDisabled}
                  onClick={() => handleSelectDay(item.dateString)}
                  className={`mx-auto flex size-9 cursor-pointer items-center justify-center rounded-full text-[13px] tabular-nums transition-colors motion-reduce:transition-none ${
                    isSelected
                      ? "bg-primary font-semibold text-primary-foreground"
                      : item.isCurrentMonth
                        ? "text-foreground hover:bg-fill"
                        : "text-muted-foreground/45 hover:bg-muted"
                  } ${
                    isDisabled
                      ? "pointer-events-none cursor-not-allowed opacity-30"
                      : ""
                  }`}
                >
                  {item.day}
                </button>
              );
            })}
          </div>

          {/* Bottom quick actions */}
          <div className="mt-3 flex items-center justify-between border-t border-checkout-border pt-3 text-[13px]">
            <button
              type="button"
              onClick={() => {
                const today = new Date();
                const str = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
                handleSelectDay(str);
              }}
              className="cursor-pointer rounded-full px-3 py-1 font-semibold text-primary transition-colors hover:bg-accent motion-reduce:transition-none"
            >
              Hôm nay
            </button>

            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="cursor-pointer rounded-full px-3 py-1 font-semibold text-muted-foreground transition-colors hover:bg-fill hover:text-foreground motion-reduce:transition-none"
            >
              Đóng
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ==========================================
// 2. 24h Time Picker (15-min intervals, strictly 24h)
// ==========================================

interface TimePickerProps {
  value: string; // 'HH:mm'
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
  id?: string;
}

// Generate 24h intervals in 15-minute steps
const TIME_OPTIONS_15MIN: string[] = [];
for (let h = 0; h < 24; h++) {
  const hh = String(h).padStart(2, "0");
  TIME_OPTIONS_15MIN.push(`${hh}:00`, `${hh}:15`, `${hh}:30`, `${hh}:45`);
}

export function TimePicker({
  value,
  onChange,
  placeholder = "HH:mm",
  ariaLabel,
  className = "",
  disabled = false,
  id: customId,
}: TimePickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [openUpward, setOpenUpward] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const autoId = useId();
  const id = customId || autoId;

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Scroll to current selected time when opened
  useEffect(() => {
    if (isOpen && listRef.current && value) {
      const selectedEl = listRef.current.querySelector<HTMLElement>(
        `[data-time="${value}"]`,
      );
      if (selectedEl) {
        selectedEl.scrollIntoView({ block: "center" });
      }
    }
  }, [isOpen, value]);

  return (
    <div
      className={`relative inline-block w-full ${className}`}
      ref={containerRef}
    >
      <button
        ref={triggerRef}
        type="button"
        id={id}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setIsOpen((prev) => {
            if (!prev && triggerRef.current) {
              const rect = triggerRef.current.getBoundingClientRect();
              const spaceBelow = window.innerHeight - rect.bottom;
              setOpenUpward(spaceBelow < 270 && rect.top > spaceBelow);
            }
            return !prev;
          });
        }}
        className={`flex h-12 w-full cursor-pointer items-center justify-between gap-2 rounded-full bg-field px-5 text-left text-[15px] text-foreground outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none ${
          isOpen ? "ring-2 ring-inset ring-primary" : ""
        }`}
      >
        <span className="truncate tabular-nums">
          {value || (
            <span className="text-muted-foreground">{placeholder}</span>
          )}
        </span>
        <div className="flex items-center gap-1.5 shrink-0 text-muted-foreground">
          {value && !disabled && (
            <span
              role="button"
              tabIndex={0}
              aria-label="Xóa giờ"
              onClick={(e) => {
                e.stopPropagation();
                onChange("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.stopPropagation();
                  onChange("");
                }
              }}
              className="hover:text-foreground p-0.5 rounded cursor-pointer"
            >
              <X className="size-3.5" />
            </span>
          )}
          <Clock className="size-4" aria-hidden="true" />
        </div>
      </button>

      {isOpen && (
        <div
          ref={listRef}
          role="listbox"
          aria-label="Chọn giờ theo định dạng 24h"
          className={`absolute left-0 z-50 max-h-64 w-full min-w-36 space-y-1 overflow-y-auto rounded-3xl bg-popover p-2 text-[15px] text-popover-foreground shadow-sheet ring-1 ring-foreground/10 focus:outline-none ${
            openUpward ? "bottom-full mb-2" : "top-full mt-2"
          }`}
        >
          {TIME_OPTIONS_15MIN.map((time) => {
            const isSelected = time === value;

            return (
              <div
                key={time}
                role="option"
                data-time={time}
                aria-selected={isSelected}
                onClick={() => {
                  onChange(time);
                  setIsOpen(false);
                }}
                className={`flex min-h-10 cursor-pointer items-center justify-between rounded-2xl px-4 py-1.5 tabular-nums transition-colors motion-reduce:transition-none ${
                  isSelected
                    ? "bg-accent font-semibold text-primary"
                    : "text-foreground hover:bg-fill"
                }`}
              >
                <span>{time}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ==========================================
// 3. Unified Vietnamese DateTime Picker (Calendar + Time side-by-side)
// ==========================================

interface DateTimePickerProps {
  value: string; // 'YYYY-MM-DDTHH:mm'
  onChange: (value: string) => void;
  minDate?: string; // 'YYYY-MM-DD'
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
}

const TIME_SLOTS_30MIN: string[] = [];
for (let h = 0; h < 24; h++) {
  for (const m of [0, 30]) {
    TIME_SLOTS_30MIN.push(
      `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`,
    );
  }
}

export function DateTimePicker({
  value,
  onChange,
  minDate,
  placeholder = "Chọn ngày và giờ",
  ariaLabel,
  className = "",
  disabled = false,
  invalid = false,
  id: customId,
}: DateTimePickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [navMonthDate, setNavMonthDate] = useState<Date | null>(null);
  const [popoverPos, setPopoverPos] = useState<{
    top: number;
    left: number;
    maxWidth: number;
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const timeListRef = useRef<HTMLDivElement>(null);
  const autoId = useId();
  const id = customId || autoId;

  const [datePart, timePart] = useMemo(() => {
    if (!value) return ["", ""];
    const [d = "", t = ""] = value.split("T");
    return [d, t.slice(0, 5)];
  }, [value]);

  const viewDate = useMemo(() => {
    if (navMonthDate) return navMonthDate;
    if (datePart) {
      const parts = datePart.split("-").map(Number);
      if (parts[0] && parts[1] && parts[2]) {
        return new Date(parts[0], parts[1] - 1, parts[2]);
      }
    }
    return new Date();
  }, [navMonthDate, datePart]);

  const todayStr = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  }, []);

  const displayValue = useMemo(() => {
    if (!datePart) return "";
    const parts = datePart.split("-");
    if (parts.length !== 3) return value;
    const dStr = `${parts[2]}/${parts[1]}/${parts[0]}`;
    return timePart ? `${dStr} · ${timePart}` : dStr;
  }, [datePart, timePart, value]);

  const calendarDays = useMemo(() => {
    const year = viewDate.getFullYear();
    const month = viewDate.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);

    let startDow = firstDay.getDay() - 1;
    if (startDow === -1) startDow = 6;

    const days: Array<{
      day: number;
      dateString: string;
      isCurrentMonth: boolean;
    }> = [];

    const prevLast = new Date(year, month, 0).getDate();
    for (let i = startDow - 1; i >= 0; i--) {
      const d = prevLast - i;
      const m = month === 0 ? 12 : month;
      const y = month === 0 ? year - 1 : year;
      days.push({
        day: d,
        dateString: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
        isCurrentMonth: false,
      });
    }

    for (let d = 1; d <= lastDay.getDate(); d++) {
      days.push({
        day: d,
        dateString: `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
        isCurrentMonth: true,
      });
    }

    const rem = 42 - days.length;
    for (let d = 1; d <= rem; d++) {
      const m = month === 11 ? 1 : month + 2;
      const y = month === 11 ? year + 1 : year;
      days.push({
        day: d,
        dateString: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
        isCurrentMonth: false,
      });
    }
    return days;
  }, [viewDate]);

  useEffect(() => {
    if (!isOpen) return;
    function onPointerDown(e: MouseEvent) {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    }
    function onViewportChange() {
      setIsOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onViewportChange);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onViewportChange);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !timeListRef.current) return;
    const target = timePart || "19:00";
    const el = timeListRef.current.querySelector(
      `[data-slot="${target}"]`,
    ) as HTMLElement | null;
    if (el) {
      timeListRef.current.scrollTop = Math.max(0, el.offsetTop - 96);
    }
  }, [isOpen, timePart]);

  const openPopover = () => {
    if (disabled) return;
    if (isOpen) {
      setIsOpen(false);
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const popWidth = Math.min(416, window.innerWidth - 16);
      const popHeight = 368;
      const spaceBelow = window.innerHeight - rect.bottom;
      const top =
        spaceBelow >= popHeight + 12
          ? rect.bottom + 8
          : Math.max(8, rect.top - popHeight - 8);
      const left = Math.max(
        8,
        Math.min(rect.left, window.innerWidth - popWidth - 8),
      );
      setPopoverPos({ top, left, maxWidth: popWidth });
    }
    setNavMonthDate(null);
    setIsOpen(true);
  };

  const handleSelectDate = (nextDate: string) => {
    if (minDate && nextDate < minDate) return;
    onChange(`${nextDate}T${timePart || "19:00"}`);
  };

  const handleSelectTime = (nextTime: string) => {
    const nextDate =
      datePart || (minDate && minDate > todayStr ? minDate : todayStr);
    onChange(`${nextDate}T${nextTime}`);
  };

  const viewMonthLabel = `Tháng ${viewDate.getMonth() + 1}, ${viewDate.getFullYear()}`;

  return (
    <div className={`relative w-full ${className}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        onClick={openPopover}
        className={`flex h-12 w-full cursor-pointer items-center justify-between gap-2 rounded-full border bg-field px-4 text-[15px] transition-colors focus-visible:border-foreground focus-visible:bg-background focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none ${
          invalid
            ? "border-destructive"
            : isOpen
              ? "border-foreground bg-background"
              : "border-control-border hover:border-foreground"
        }`}
      >
        <span
          className={`truncate tabular-nums ${
            displayValue
              ? "font-semibold text-foreground"
              : "text-muted-foreground"
          }`}
        >
          {displayValue || placeholder}
        </span>
        <span className="flex shrink-0 items-center gap-1 text-foreground/65">
          {value && !disabled && (
            <span
              role="button"
              tabIndex={0}
              aria-label="Xóa ngày giờ"
              onClick={(e) => {
                e.stopPropagation();
                onChange("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.stopPropagation();
                  onChange("");
                }
              }}
              className="rounded-full p-1 hover:bg-fill hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden="true" />
            </span>
          )}
          <CalendarIcon className="size-4" aria-hidden="true" />
        </span>
      </button>

      {isOpen &&
        popoverPos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={ariaLabel || "Chọn ngày và giờ"}
            style={{
              top: popoverPos.top,
              left: popoverPos.left,
              width: popoverPos.maxWidth,
            }}
            className="fixed z-50 overflow-hidden rounded-3xl border border-control-border bg-background shadow-sheet"
          >
            <div className="grid grid-cols-12">
              {/* Vietnamese Calendar */}
              <div className="col-span-8 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <button
                    type="button"
                    aria-label="Tháng trước"
                    onClick={() =>
                      setNavMonthDate(
                        new Date(
                          viewDate.getFullYear(),
                          viewDate.getMonth() - 1,
                          1,
                        ),
                      )
                    }
                    className="flex size-8 cursor-pointer items-center justify-center rounded-full text-foreground/80 hover:bg-fill hover:text-foreground"
                  >
                    <ChevronLeft className="size-4" aria-hidden="true" />
                  </button>
                  <span className="text-[15px] font-semibold text-foreground">
                    {viewMonthLabel}
                  </span>
                  <button
                    type="button"
                    aria-label="Tháng sau"
                    onClick={() =>
                      setNavMonthDate(
                        new Date(
                          viewDate.getFullYear(),
                          viewDate.getMonth() + 1,
                          1,
                        ),
                      )
                    }
                    className="flex size-8 cursor-pointer items-center justify-center rounded-full text-foreground/80 hover:bg-fill hover:text-foreground"
                  >
                    <ChevronRight className="size-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="mb-1.5 grid grid-cols-7 text-center text-[13px] font-semibold text-foreground/60">
                  {VI_WEEKDAYS.map((d) => (
                    <span key={d} className="py-1">
                      {d}
                    </span>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-0.5 text-center">
                  {calendarDays.map((item) => {
                    const isSelected = item.dateString === datePart;
                    const isToday = item.dateString === todayStr;
                    const isDisabled = Boolean(
                      minDate && item.dateString < minDate,
                    );
                    return (
                      <button
                        key={item.dateString}
                        type="button"
                        disabled={isDisabled}
                        onClick={() => handleSelectDate(item.dateString)}
                        className={`flex h-9 w-full items-center justify-center rounded-full text-[13px] tabular-nums transition-colors motion-reduce:transition-none ${
                          isDisabled
                            ? "cursor-not-allowed text-foreground/25"
                            : isSelected
                              ? "cursor-pointer bg-foreground font-semibold text-background"
                              : isToday
                                ? "cursor-pointer bg-accent font-semibold text-primary hover:bg-primary hover:text-primary-foreground"
                                : item.isCurrentMonth
                                  ? "cursor-pointer text-foreground hover:bg-fill"
                                  : "cursor-pointer text-foreground/35 hover:bg-fill"
                        }`}
                      >
                        {item.day}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Vietnamese 24h Time Column */}
              <div className="col-span-4 flex flex-col border-l border-checkout-border bg-checkout-page/40">
                <div className="border-b border-checkout-border px-3 py-3 text-center text-[13px] font-semibold text-foreground">
                  Giờ (24h)
                </div>
                <div
                  ref={timeListRef}
                  className="h-[262px] space-y-1 overflow-y-auto p-2"
                >
                  {TIME_SLOTS_30MIN.map((slot) => {
                    const isSelected = slot === timePart;
                    return (
                      <button
                        key={slot}
                        type="button"
                        data-slot={slot}
                        onClick={() => handleSelectTime(slot)}
                        className={`flex h-9 w-full cursor-pointer items-center justify-center rounded-full text-[13px] font-semibold tabular-nums transition-colors motion-reduce:transition-none ${
                          isSelected
                            ? "bg-foreground text-background"
                            : "text-foreground/80 hover:bg-fill hover:text-foreground"
                        }`}
                      >
                        {slot}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-checkout-border bg-background px-4 py-2.5">
              <button
                type="button"
                disabled={Boolean(minDate && todayStr < minDate)}
                onClick={() => handleSelectDate(todayStr)}
                className="cursor-pointer text-[13px] font-semibold text-primary hover:underline disabled:opacity-40"
              >
                Hôm nay
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="cursor-pointer rounded-full bg-foreground px-4 py-1.5 text-[13px] font-semibold text-background hover:bg-foreground/90"
              >
                Xong
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
