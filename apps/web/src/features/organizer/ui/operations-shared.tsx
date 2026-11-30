"use client";

import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils";
import { formatDateVi } from "@/shared/lib/format-vi";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/shared/ui/dialog";
import { operationsError } from "../api/organizer-operations-api";
import type { PageMeta } from "../domain/operations";

export const panelClass =
  "min-w-0 rounded-3xl bg-background p-4 shadow-sm sm:p-6";
export const sectionTitleClass = "text-[17px] font-semibold tracking-tight";

export const clock = (value: string) =>
  new Intl.DateTimeFormat("vi-VN", {
    timeStyle: "medium",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(value));

export const vietnamDate = (value: string) =>
  new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(value));

export function QueryMessage({
  loading,
  error,
  retry,
}: {
  loading: boolean;
  error: unknown;
  retry: () => void;
}) {
  if (loading)
    return (
      <p
        role="status"
        className={`${panelClass} text-[15px] text-muted-foreground`}
      >
        Đang tải dữ liệu...
      </p>
    );
  if (!error) return null;
  return (
    <div role="alert" className={cn(panelClass, "space-y-4")}>
      <p className="text-[15px] text-destructive">{operationsError(error)}</p>
      <Button variant="outline" onClick={retry}>
        Thử lại
      </Button>
    </div>
  );
}

export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="grid min-w-0 gap-2 text-[13px] font-semibold">
      {label}
      {children}
    </label>
  );
}

/** Cho DatePicker, CustomSelect: bọc bằng <label> sẽ bấm lại nút bên trong. */
export function PickerField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="grid min-w-0 gap-2 text-[13px] font-semibold">
      <span aria-hidden="true">{label}</span>
      {children}
    </div>
  );
}

export const day = (isoDate: string) => formatDateVi(`${isoDate}T00:00:00`);

/** Hộp thoại cuộn được trên màn thấp và không đóng khi Esc đang dành cho ô chọn. */
export function OperationsDialog({
  title,
  description,
  busy = false,
  onClose,
  children,
}: {
  title: string;
  description?: string;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        {...(description ? {} : { "aria-describedby": undefined })}
        onEscapeKeyDown={(event) => {
          const content = event.target as Element | null;
          if (
            content
              ?.closest('[data-slot="dialog-content"]')
              ?.querySelector('[aria-expanded="true"]')
          )
            event.preventDefault();
        }}
      >
        <DialogTitle>{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
        {children}
        <Button variant="link" disabled={busy} onClick={onClose}>
          Đóng
        </Button>
      </DialogContent>
    </Dialog>
  );
}

export function Pagination({
  meta,
  busy,
  onPage,
}: {
  meta: PageMeta;
  busy: boolean;
  onPage: (page: number) => void;
}) {
  if (meta.page === 1 && !meta.hasMore) return null;

  return (
    <nav
      aria-label="Phân trang"
      className="mt-4 flex flex-wrap items-center justify-between gap-x-2 text-[13px]"
    >
      <Button
        variant="link"
        className="px-2"
        disabled={busy || meta.page <= 1}
        onClick={() => onPage(meta.page - 1)}
      >
        Trang trước
      </Button>
      <span>Trang {meta.page}</span>
      <Button
        variant="link"
        className="px-2"
        disabled={busy || !meta.hasMore}
        onClick={() => onPage(meta.page + 1)}
      >
        Trang sau
      </Button>
    </nav>
  );
}
