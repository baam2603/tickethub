"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Plus } from "lucide-react";
import { HeaderActions } from "@/features/identity";
import { cn } from "@/shared/lib/utils";
import { SiteHeader } from "@/shared/ui/site-header";

export function OrganizerHeader() {
  const pathname = usePathname();
  const isOperations =
    /^\/organizer\/(dashboard|staff|gate-monitor)(?:\/|$)/.test(pathname) ||
    /^\/organizer\/events\/[^/]+\/stats$/.test(pathname);
  const isCreate = pathname.startsWith("/organizer/events/new");
  const links = [
    {
      href: "/organizer/events",
      label: "Sự kiện",
      active: pathname.startsWith("/organizer/events") && !isOperations,
    },
    {
      href: "/organizer/dashboard",
      label: "Vận hành",
      active: isOperations,
    },
  ];

  return (
    <SiteHeader
      className="sticky top-0 z-30 pb-2 before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:-bottom-5 before:-z-10 before:bg-linear-to-b before:from-checkout-page before:from-60% before:to-transparent"
      logoClassName="max-[359px]:text-[17px]"
      center={
        <div className="flex items-center sm:gap-2">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={link.active ? "page" : undefined}
              className={cn(
                "flex h-11 items-center rounded-full px-2 text-[13px] font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-ring sm:px-4 sm:text-[15px]",
                link.active ? "bg-foreground text-background" : "hover:bg-fill",
              )}
            >
              {link.label}
            </Link>
          ))}
        </div>
      }
      actions={
        <>
          {!isOperations && !isCreate && (
            <Link
              href="/organizer/events/new"
              aria-label="Tạo sự kiện"
              className="flex size-11 items-center justify-center rounded-full bg-primary text-[15px] font-semibold whitespace-nowrap text-primary-foreground hover:bg-primary-strong sm:w-auto sm:px-6"
            >
              <Plus aria-hidden="true" className="size-4 sm:hidden" />
              <span className="hidden sm:inline">Tạo sự kiện</span>
            </Link>
          )}
          <HeaderActions />
        </>
      }
    />
  );
}
