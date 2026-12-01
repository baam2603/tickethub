"use client";

import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { formatEventDateTime } from "@/features/event";
import { HeaderActions } from "@/features/identity";
import { SiteHeader } from "@/shared/ui/site-header";
import type { BookingScreen } from "./use-booking-screen";

// Lớp nền mờ dần phía sau viên thuốc theo chuẩn giao diện.
const HEADER_SCRIM =
  "relative z-30 shrink-0 pb-3 before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:-bottom-5 before:-z-10 before:bg-linear-to-b before:from-checkout-page before:from-60% before:to-transparent";

/** Header đặt vé: quay lại trang sự kiện, tên sự kiện ở giữa. */
export function BookingHeader({ vm }: { vm: BookingScreen }) {
  const { event } = vm;

  return (
    <SiteHeader
      className={HEADER_SCRIM}
      leading={
        <Link
          href={`/events/${event.slug}`}
          aria-label="Quay lại"
          className="-ml-3 flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-fill sm:-ml-4"
        >
          <ChevronLeft aria-hidden="true" className="size-5" />
        </Link>
      }
      // Màn hẹp dành chỗ cho tên sự kiện.
      logoClassName="max-md:hidden"
      center={
        <div className="min-w-0 text-center leading-tight">
          <h1 className="truncate text-[15px] font-semibold">{event.title}</h1>
          <p className="truncate text-[13px] text-muted-foreground">
            {formatEventDateTime(event.startTime)}
            <span className="max-sm:hidden">, {event.city}</span>
          </p>
        </div>
      }
      actions={<HeaderActions ticketsClassName="max-sm:hidden" />}
    />
  );
}
