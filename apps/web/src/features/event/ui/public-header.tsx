"use client";

import { Suspense, useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { HeaderActions } from "@/features/identity";
import { SiteHeader } from "@/shared/ui/site-header";
import { cn } from "@/shared/lib/utils";
import { fetchPublicEvent } from "../api/public-events";
import { categoryCode, type CategoryCode } from "../domain/event-discovery";
import { HeaderSearch } from "./header-search";

// Lớp nền mờ dần phía sau viên thuốc: tiệp nền tối khi nằm trên hero, chuyển sang nền trang khi cuộn xuống.
const SCRIM_BASE =
  "before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:-bottom-5 before:-z-10 before:bg-linear-to-b before:from-60% before:to-transparent";
const SCRIM_DARK = `${SCRIM_BASE} before:from-surface-dark`;
const SCRIM_LIGHT = `${SCRIM_BASE} before:from-checkout-page`;

const NAV_CATEGORIES: { code: CategoryCode; label: string }[] = [
  { code: "CONCERT", label: "Hòa nhạc" },
  { code: "SPORT", label: "Thể thao" },
  { code: "THEATER", label: "Sân khấu" },
];

export function PublicHeader() {
  return (
    <Suspense fallback={null}>
      <PublicHeaderInner />
    </Suspense>
  );
}

function PublicHeaderInner() {
  const pathname = usePathname();
  const categoryParam = useSearchParams().get("category");
  const eventId = pathname.startsWith("/events/")
    ? pathname.split("/")[2]
    : undefined;
  // Thể loại của sự kiện đang xem; lỗi tải thì không đánh dấu mục nào.
  const [viewed, setViewed] = useState<{
    id: string;
    category: CategoryCode | null;
  } | null>(null);
  const [pastHero, setPastHero] = useState(false);

  useEffect(() => {
    if (!eventId) return;
    let ignore = false;
    fetchPublicEvent(eventId)
      .then((event) => {
        if (ignore || !event) return;
        setViewed({ id: eventId, category: categoryCode(event.category) });
      })
      .catch(() => undefined);
    return () => {
      ignore = true;
    };
  }, [eventId]);

  const isHome = pathname === "/";
  const hasHeroScrim = isHome || Boolean(eventId);

  useEffect(() => {
    if (!hasHeroScrim) return;
    const heroId = eventId ? "event-stage-hero" : "home-spotlight-hero";
    const sync = () => {
      const hero = document.getElementById(heroId);
      setPastHero(!hero || hero.getBoundingClientRect().bottom <= 88);
    };
    sync();
    window.addEventListener("scroll", sync, { passive: true });
    window.addEventListener("resize", sync, { passive: true });
    return () => {
      window.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
    };
  }, [hasHeroScrim, eventId]);

  const activeCategory: string | null =
    pathname === "/"
      ? categoryParam
      : eventId && viewed?.id === eventId
        ? viewed.category
        : null;

  const scrimClass = hasHeroScrim
    ? pastHero
      ? SCRIM_LIGHT
      : SCRIM_DARK
    : undefined;

  return (
    <SiteHeader
      // Nổi trên hero; hai bên viên thuốc vẫn bấm xuyên xuống trang.
      className={cn(
        "pointer-events-none sticky top-0 z-30 -mb-[68px] *:pointer-events-auto",
        // Trang chủ và trang chi tiết dùng lớp mờ dần: tiệp nền tối hero rồi chuyển theo nền trang khi cuộn qua.
        scrimClass,
      )}
      center={
        <nav
          aria-label="Danh mục chính"
          className="hidden justify-center gap-5 md:flex lg:absolute lg:top-1/2 lg:left-1/2 lg:-translate-x-1/2 lg:-translate-y-1/2"
        >
          {NAV_CATEGORIES.map((c) => (
            <Link
              key={c.code}
              href={`/?category=${c.code}#events-list`}
              aria-current={activeCategory === c.code ? "page" : undefined}
              className="flex min-h-11 items-center text-[15px] whitespace-nowrap text-foreground decoration-2 underline-offset-8 transition-colors hover:underline aria-[current=page]:font-semibold aria-[current=page]:underline motion-reduce:transition-none"
            >
              {c.label}
            </Link>
          ))}
        </nav>
      }
      actions={
        <>
          <HeaderSearch />
          <HeaderActions />
        </>
      }
    />
  );
}
