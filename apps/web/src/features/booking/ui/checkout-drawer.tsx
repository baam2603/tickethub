"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertCircle, ArrowRight, ShieldCheck, X } from "lucide-react";
import { formatVnd } from "@/shared/lib/format-vi";
import type { TicketListing } from "@/features/event";
import type { BookingScreen } from "./use-booking-screen";

/** Hop thoai xac nhan dat ve truoc khi giu cho va chuyen sang trang thanh toan. */
export function CheckoutDrawer({
  vm,
  selectedListing,
}: {
  vm: BookingScreen;
  selectedListing: TicketListing;
}) {
  const {
    isAdmin,
    cannotBuyTickets,
    ticketQuantity,
    isHoldingTicket,
    holdErrorMessage,
    handleCloseConfirmation,
    handleConfirmHold,
  } = vm;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleCloseConfirmation();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleCloseConfirmation]);

  const totalAmount = selectedListing.price * ticketQuantity;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-confirm-title"
      onClick={handleCloseConfirmation}
      className="fixed inset-0 z-50 flex items-end justify-center bg-foreground/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-t-3xl bg-background p-5 shadow-sheet sm:rounded-3xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] text-muted-foreground">Xác nhận đặt vé</p>
            <h2
              id="booking-confirm-title"
              className="truncate text-[17px] font-semibold text-foreground"
            >
              {selectedListing.zoneName}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleCloseConfirmation}
            disabled={isHoldingTicket}
            aria-label="Đóng cửa sổ đặt vé"
            className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-fill text-foreground transition-colors hover:bg-fill-hover disabled:opacity-50 motion-reduce:transition-none"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {/* Summary */}
        <div className="mt-4 space-y-2 rounded-2xl bg-muted px-4 py-3 text-[15px]">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[13px] text-muted-foreground">Số lượng</span>
            <span className="text-[15px] font-semibold text-foreground">
              {ticketQuantity} vé{" "}
              <span className="text-[13px] font-normal text-muted-foreground">
                ({selectedListing.isStanding ? "vé đứng" : "ngồi cạnh nhau"})
              </span>
            </span>
          </div>

          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[13px] text-muted-foreground">Đơn giá</span>
            <span className="tabular-nums text-[15px] text-foreground">
              {formatVnd(selectedListing.price)}
            </span>
          </div>

          <div className="flex items-baseline justify-between gap-3 border-t border-checkout-border pt-2.5">
            <span className="text-[15px] font-semibold text-foreground">
              Tổng tạm tính
            </span>
            <span className="tabular-nums text-[17px] font-semibold text-primary">
              {formatVnd(totalAmount)}
            </span>
          </div>
        </div>

        {/* Short note */}
        <p className="mt-3 flex items-center gap-2 text-[13px] text-muted-foreground">
          <ShieldCheck
            className="size-4 shrink-0 text-success"
            aria-hidden="true"
          />
          <span>Giữ chỗ 5 phút khi chuyển sang thanh toán.</span>
        </p>

        {/* Error banner */}
        {holdErrorMessage && (
          <div
            role="alert"
            className="mt-3 flex items-start gap-2 rounded-2xl bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive"
          >
            <AlertCircle
              className="mt-0.5 size-4 shrink-0"
              aria-hidden="true"
            />
            <span>{holdErrorMessage}</span>
          </div>
        )}

        {/* Actions */}
        {cannotBuyTickets ? (
          <div className="mt-4 space-y-2.5 rounded-2xl bg-warning-soft p-3.5 text-[13px] text-warning">
            <p className="font-semibold">
              {isAdmin
                ? "Tài khoản Quản trị viên không thể mua vé."
                : "Tài khoản Ban tổ chức không thể mua vé."}
            </p>
            <div className="flex gap-2">
              <Link
                href={isAdmin ? "/admin" : "/organizer/events"}
                className="flex min-h-11 flex-1 items-center justify-center rounded-full bg-foreground px-4 text-[13px] leading-[normal] font-semibold text-background transition-colors hover:bg-foreground/90 motion-reduce:transition-none"
              >
                {isAdmin ? "Về Quản trị" : "Về Sự kiện"}
              </Link>
              <button
                type="button"
                onClick={handleCloseConfirmation}
                className="flex min-h-11 cursor-pointer items-center justify-center rounded-full bg-background px-4 text-[13px] font-semibold text-foreground transition-colors hover:bg-fill motion-reduce:transition-none"
              >
                Đóng
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4 flex flex-col gap-2">
            <button
              type="button"
              disabled={isHoldingTicket}
              onClick={() => void handleConfirmHold()}
              className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors hover:bg-primary-strong disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none"
            >
              <span>
                {isHoldingTicket ? "Đang giữ chỗ..." : "Tiếp tục thanh toán"}
              </span>
              {!isHoldingTicket && (
                <ArrowRight className="size-4" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              disabled={isHoldingTicket}
              onClick={handleCloseConfirmation}
              className="flex min-h-11 w-full cursor-pointer items-center justify-center rounded-full bg-fill px-5 text-[15px] font-semibold text-foreground transition-colors hover:bg-fill-hover disabled:opacity-50 motion-reduce:transition-none"
            >
              Chọn khu vực khác
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
