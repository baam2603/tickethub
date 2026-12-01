import type { ReactNode } from "react";
import Link from "next/link";
import { Ticket } from "lucide-react";
import { cn } from "@/shared/lib/utils";
import { Logo } from "./logo";

/** Header chung: một viên thuốc, logo bên trái, nội dung do trang ghép vào. */
export function SiteHeader({
  className,
  leading,
  logoClassName,
  center,
  actions,
}: {
  className?: string;
  /** Đứng trước logo, ví dụ nút Quay lại. */
  leading?: ReactNode;
  logoClassName?: string;
  center?: ReactNode;
  actions: ReactNode;
}) {
  return (
    <header className={cn("px-4 pt-3 sm:px-6", className)}>
      <nav
        aria-label="Điều hướng chính"
        className="relative mx-auto flex h-14 max-w-[1200px] items-center justify-between gap-4 rounded-full bg-background pr-1.5 pl-4 shadow-sheet max-[359px]:gap-1 max-[359px]:pl-3 sm:pl-6"
      >
        <div className="flex shrink-0 items-center gap-2">
          {leading}
          <Logo className={logoClassName} />
        </div>
        {center && <div className="min-w-0 flex-1">{center}</div>}
        <div className="flex shrink-0 items-center gap-2 max-[359px]:gap-0">
          {actions}
        </div>
      </nav>
    </header>
  );
}

export function MyTicketsLink({
  current = false,
  className,
}: {
  current?: boolean;
  className?: string;
}) {
  return (
    <Link
      href="/buyer/orders"
      aria-label="Vé của tôi"
      aria-current={current ? "page" : undefined}
      className={cn(
        "flex size-11 items-center justify-center gap-1.5 rounded-full text-[15px] whitespace-nowrap decoration-2 underline-offset-8 transition-colors hover:text-foreground max-sm:hover:bg-fill sm:w-auto sm:rounded-none sm:px-2 sm:hover:underline motion-reduce:transition-none",
        current
          ? "font-semibold text-foreground sm:underline"
          : "text-muted-foreground",
        className,
      )}
    >
      <Ticket aria-hidden="true" className="size-4.5 shrink-0" />
      <span className="hidden sm:inline">Vé của tôi</span>
    </Link>
  );
}
