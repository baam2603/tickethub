"use client";

import Link from "next/link";
import { Plus } from "lucide-react";

/** Khoi giao dien: header. */
export function EventsHeader() {
  return (
    <div className="flex items-center justify-between gap-4">
      <h1 className="text-[28px] font-semibold tracking-tight text-foreground">
        Sự kiện
      </h1>
      <Link
        href="/organizer/events/new"
        className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-primary px-5 text-[15px] leading-[normal] font-semibold whitespace-nowrap text-primary-foreground transition-colors hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none"
      >
        <Plus aria-hidden="true" className="size-4" />
        <span>Tạo sự kiện</span>
      </Link>
    </div>
  );
}
