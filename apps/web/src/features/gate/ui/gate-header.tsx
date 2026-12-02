"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { HeaderActions } from "@/features/identity";
import { cn } from "@/shared/lib/utils";
import { SiteHeader } from "@/shared/ui/site-header";

const LINKS = [
  { href: "/gate/scanner", label: "Quét mã QR" },
  { href: "/gate/lookup", label: "Tra cứu thủ công" },
];

/** Header dung chung cho cong soat ve: dieu huong bang chu tron gach chan theo chuan giao dien. */
export function GateHeader() {
  const pathname = usePathname();

  return (
    <SiteHeader
      className="sticky top-0 z-30 pb-2 before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:-bottom-5 before:-z-10 before:bg-linear-to-b before:from-checkout-page before:from-60% before:to-transparent"
      logoClassName="max-[359px]:text-[17px]"
      center={
        <div className="flex items-center justify-end gap-4 pr-2 max-[359px]:gap-3 max-[359px]:pr-1 sm:gap-5">
          {LINKS.map((link) => {
            const active = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-11 items-center text-[13px] leading-[normal] whitespace-nowrap decoration-2 underline-offset-8 transition-colors focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none sm:text-[15px]",
                  active
                    ? "font-semibold text-foreground underline"
                    : "text-muted-foreground hover:text-foreground hover:underline",
                )}
              >
                {link.label}
              </Link>
            );
          })}
        </div>
      }
      actions={<HeaderActions />}
    />
  );
}
