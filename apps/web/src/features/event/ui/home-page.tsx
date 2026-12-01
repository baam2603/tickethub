"use client";

import { Suspense, useEffect, useRef, useState, useMemo } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Heart, MapPin, Calendar, Navigation, X } from "lucide-react";
import type { PublicEvent } from "@tickethub/shared";
import { formatVnd } from "@/shared/lib/format-vi";
import { CustomSelect, type SelectOption } from "@/shared/ui/custom-select";
import {
  trackPromotionClick,
  trackPromotionImpression,
} from "../api/public-events";
import {
  dateFilterOptions,
  filterEventCards,
  toEventCards,
  toOrderedEventCards,
  type CategoryCode,
  type DateFilter,
  type EventCard,
} from "../domain/event-discovery";
import { formatEventDateTime } from "../domain/event-format";
import { EventPoster } from "./event-poster";
import { SpotlightHero } from "./spotlight-hero";
import { useEventFavorites } from "./use-event-favorites";

const POPULAR_CATEGORIES = [
  {
    title: "Hòa nhạc",
    category: "CONCERT" as CategoryCode,
    image: "/images/events/cat-concerts.jpeg",
  },
  {
    title: "Bóng đá & V.League",
    category: "SPORT" as CategoryCode,
    image: "/images/events/cat-soccer.jpeg",
  },
  {
    title: "Nhạc kịch & Sân khấu",
    category: "THEATER" as CategoryCode,
    image: "/images/events/cat-theater.jpeg",
  },
  {
    title: "Bóng rổ VBA",
    category: "SPORT" as CategoryCode,
    image: "/images/events/cat-basketball.jpeg",
  },
];

/**
 * Translucent favorite heart icon with subtle dark fill and white outline
 */
function FavoriteHeartIcon({ isSaved }: { isSaved: boolean }) {
  return (
    <svg
      viewBox="0 0 20 20"
      width="20"
      height="20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="transition-transform duration-150 hover:scale-110"
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="m8.869 4.893.754.867a.5.5 0 0 0 .754 0l.754-.867c.46-.528 1.944-1.932 3.992-1.16A3.616 3.616 0 0 1 17.1 8.789c-.948 1.874-2.965 4.466-7.101 7.39-4.136-2.924-6.154-5.517-7.101-7.39a3.617 3.617 0 0 1 1.979-5.055c2.047-.772 3.53.632 3.99 1.16"
        fill={isSaved ? "var(--primary)" : "#000"}
        fillOpacity={isSaved ? 1 : 0.38}
      />
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M4.348 2.33C1.383 3.447.202 6.778 1.56 9.465 2.714 11.745 5.14 14.737 10 18c4.86-3.264 7.286-6.255 8.44-8.535 1.358-2.687.177-6.018-2.788-7.135-1.947-.735-3.52-.11-4.53.584A6 6 0 0 0 10 3.908a6 6 0 0 0-1.123-.994c-1.01-.694-2.582-1.319-4.529-.584m4.52 2.563.755.867a.5.5 0 0 0 .754 0l.754-.867c.46-.528 1.944-1.932 3.992-1.16A3.616 3.616 0 0 1 17.1 8.789c-.948 1.874-2.965 4.466-7.101 7.39-4.136-2.924-6.154-5.517-7.101-7.39a3.617 3.617 0 0 1 1.979-5.055c2.048-.772 3.53.632 3.99 1.16"
        fill="#fff"
      />
    </svg>
  );
}

/**
 * Standard 5:4 landscape event card with title, date range, and starting price
 */
function EventGridCard({
  event,
  canFavorite,
  isSaved,
  pending,
  onToggleSave,
  showBadge = false,
}: {
  event: EventCard;
  canFavorite: boolean;
  isSaved: boolean;
  pending: boolean;
  onToggleSave: (id: string) => void;
  showBadge?: boolean;
}) {
  const promoId = showBadge ? (event.featuredPromotionId ?? null) : null;
  const trackedRef = useRef(false);

  useEffect(() => {
    if (!promoId || trackedRef.current) return;
    trackedRef.current = true;
    trackPromotionImpression(promoId);
  }, [promoId]);

  const cardBadge = promoId
    ? { label: "Tài trợ", cls: "bg-primary text-primary-foreground" }
    : showBadge && event.isHot
      ? {
          label: "Đang hot",
          cls: "bg-surface-dark/80 text-white backdrop-blur-sm",
        }
      : null;

  const handleCardClick = () => {
    if (promoId) trackPromotionClick(promoId);
  };

  return (
    <div className="group relative flex flex-col">
      <div className="relative aspect-[5/4] w-full overflow-hidden rounded-[16px] bg-[#eff1f2]">
        <Link
          href={`/events/${event.slug}`}
          prefetch={false}
          aria-label={event.title}
          onClick={handleCardClick}
          className="block h-full w-full"
        >
          <EventPoster
            event={event}
            sizes="(min-width: 1200px) 276px, (min-width: 640px) 25vw, 50vw"
            labeled
          />
        </Link>

        {cardBadge && (
          <span
            className={`pointer-events-none absolute top-3 left-3 inline-flex h-6 items-center rounded-full px-2.5 text-[11px] leading-[normal] font-semibold ${cardBadge.cls}`}
          >
            {cardBadge.label}
          </span>
        )}

        {canFavorite && (
          <button
            type="button"
            onClick={() => onToggleSave(event.id)}
            disabled={pending}
            aria-pressed={isSaved}
            aria-label={isSaved ? "Bỏ lưu" : "Lưu vào yêu thích"}
            className="absolute top-3 right-3 cursor-pointer p-1 disabled:opacity-60"
          >
            <FavoriteHeartIcon isSaved={isSaved} />
          </button>
        )}
      </div>

      <Link
        href={`/events/${event.slug}`}
        prefetch={false}
        onClick={handleCardClick}
        className="pt-2 flex flex-col"
      >
        <h3 className="text-[14px] font-bold leading-[1.35] text-[#141d23] truncate group-hover:text-primary transition-colors">
          {event.title}
        </h3>
        <p className="text-[12px] leading-[1.4] text-[#606970] truncate">
          {formatEventDateTime(event.startTime)}
        </p>
        {event.minPrice !== null && (
          <p className="text-[14px] font-bold leading-[1.4] text-[#141d23] pt-0.5">
            {formatVnd(event.minPrice)}+
          </p>
        )}
      </Link>
    </div>
  );
}

const CATEGORY_CODES: CategoryCode[] = ["CONCERT", "SPORT", "THEATER"];

/** null la toan quoc. */
const CITIES = [null, "TP. Hồ Chí Minh", "Hà Nội", "Đà Nẵng"] as const;

const HERO_COUNT = 5;

function dateLabel(filter: DateFilter, now: number): string {
  if (filter === "ALL") return "Tất cả ngày";
  if (filter === "WEEKEND") return "Cuối tuần này";
  const [year, month] = filter.split("-").map(Number);
  const suffix = year === new Date(now).getFullYear() ? "" : `/${year}`;
  return `Tháng ${month}${suffix}`;
}

export function HomePage({
  events,
  spotlight,
  featured,
}: {
  events: PublicEvent[];
  spotlight?: PublicEvent[];
  featured?: PublicEvent[];
}) {
  const [now] = useState(() => Date.now());
  const cards = useMemo(() => toEventCards(events, now), [events, now]);
  const spotlightCards = useMemo(
    () =>
      spotlight?.length
        ? toOrderedEventCards(spotlight, now)
        : cards.slice(0, HERO_COUNT),
    [spotlight, cards, now],
  );
  const featuredCards = useMemo(
    () =>
      featured?.length ? toOrderedEventCards(featured, now).slice(0, 4) : [],
    [featured, now],
  );

  return (
    <div className="bg-checkout-page pb-14">
      <SpotlightHero events={spotlightCards} />
      <Suspense fallback={<div className="min-h-56" />}>
        <HomeContent cards={cards} featuredCards={featuredCards} now={now} />
      </Suspense>
    </div>
  );
}

function HomeContent({
  cards,
  featuredCards,
  now,
}: {
  cards: EventCard[];
  featuredCards: EventCard[];
  now: number;
}) {
  const searchParams = useSearchParams();
  const rawCategory = searchParams.get("category");
  // Tu khoa tim kiem nam tren URL (?q=) vi o tim kiem nam o header
  const searchQuery = searchParams.get("q") ?? "";
  const selectedCategory: CategoryCode = CATEGORY_CODES.includes(
    rawCategory as CategoryCode,
  )
    ? (rawCategory as CategoryCode)
    : "ALL";
  // Danh muc nam tren URL de header co the danh dau muc dang xem
  const buildHref = (code: CategoryCode, q: string) => {
    const params = new URLSearchParams();
    if (code !== "ALL") params.set("category", code);
    if (q) params.set("q", q);
    const qs = params.toString();
    return `${qs ? `/?${qs}` : "/"}#events-list`;
  };
  // Loc tai cho: chi doi URL (Next dong bo useSearchParams), khong goi lai may chu.
  const replaceUrl = (code: CategoryCode, q: string) => {
    window.history.replaceState(null, "", buildHref(code, q));
  };
  const setSelectedCategory = (code: CategoryCode) => {
    replaceUrl(code, searchParams.get("q") ?? "");
  };
  const [selectedCity, setSelectedCity] =
    useState<(typeof CITIES)[number]>(null);
  const [selectedDate, setSelectedDate] = useState<DateFilter>("ALL");

  const {
    savedIds,
    savedSet,
    canFavorite,
    isBuyer,
    isPendingFor,
    toggleFavorite,
    error: favoriteError,
  } = useEventFavorites();
  const [savedOnly, setSavedOnly] = useState(false);
  const [alertSubscribed, setAlertSubscribed] = useState(false);

  const cityOptions = useMemo<SelectOption[]>(
    () =>
      CITIES.map((city) => ({
        value: city ?? "",
        label: city ?? "Toàn quốc",
      })),
    [],
  );

  const dateOptions = useMemo<SelectOption[]>(
    () =>
      dateFilterOptions(cards).map((opt) => ({
        value: opt,
        label: dateLabel(opt, now),
      })),
    [cards, now],
  );

  const cityButtonLabel = selectedCity ?? "Toàn quốc";

  // Tap su kien sau bo loc, dung chung cho moi muc ben duoi.
  const filteredPool = useMemo(
    () =>
      filterEventCards(
        cards,
        {
          category: selectedCategory,
          city: selectedCity,
          date: selectedDate,
          query: searchQuery,
          savedOnly: isBuyer && savedOnly,
          savedIds: savedSet,
        },
        now,
      ),
    [
      cards,
      selectedCategory,
      selectedCity,
      selectedDate,
      searchQuery,
      isBuyer,
      savedOnly,
      savedSet,
      now,
    ],
  );

  const isDefaultView =
    selectedCategory === "ALL" &&
    selectedCity === null &&
    selectedDate === "ALL" &&
    !searchQuery.trim() &&
    !(isBuyer && savedOnly);

  const trendingEvents = useMemo(() => {
    if (isDefaultView && featuredCards.length > 0) {
      return featuredCards;
    }
    const onBanner = new Set(cards.slice(0, HERO_COUNT).map((c) => c.id));
    const next = filteredPool.filter((c) => !onBanner.has(c.id));
    return (next.length > 0 ? next : filteredPool).slice(0, 4);
  }, [isDefaultView, featuredCards, cards, filteredPool]);

  const byCategory = (category: CategoryCode) =>
    filteredPool.filter((c) => c.category === category).slice(0, 4);
  const concertEvents = byCategory("CONCERT");
  const sportEvents = byCategory("SPORT");
  const theaterEvents = byCategory("THEATER");

  return (
    <>
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6">
        {/* Khong co banner thi chua cho cho header noi */}
        <div className={cards.length > 0 ? "pt-8" : "pt-28"} />

        {searchQuery && (
          <div className="flex items-center gap-2 pb-3 text-[13px] text-muted-foreground">
            <span>
              Kết quả cho{" "}
              <strong className="text-foreground">
                &ldquo;{searchQuery}&rdquo;
              </strong>
            </span>
            <button
              type="button"
              onClick={() => replaceUrl(selectedCategory, "")}
              aria-label="Xóa tìm kiếm"
              className="inline-flex h-6 items-center gap-1 rounded-full border border-border px-2 text-xs leading-[normal] font-medium text-foreground hover:bg-muted cursor-pointer"
            >
              Xóa <X className="size-3" />
            </button>
          </div>
        )}

        {/* 3. Location, Date & Category Filter Bar */}
        <div
          id="events-list"
          className="scroll-mt-24 py-3 mb-7 flex flex-wrap items-center gap-2.5"
        >
          <button
            type="button"
            onClick={() => setSelectedCity("TP. Hồ Chí Minh")}
            aria-label="Vị trí của tôi"
            className="size-11 rounded-full bg-primary hover:bg-primary-strong text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            <Navigation className="size-4 fill-current" />
          </button>

          <CustomSelect
            value={selectedCity ?? ""}
            onChange={(val) =>
              setSelectedCity((val || null) as (typeof CITIES)[number])
            }
            options={cityOptions}
            leadingIcon={MapPin}
            ariaLabel="Lọc theo thành phố"
            testId="city-filter"
            surface
          />

          <CustomSelect
            value={selectedDate}
            onChange={(val) => setSelectedDate(val as DateFilter)}
            options={dateOptions}
            leadingIcon={Calendar}
            ariaLabel="Lọc theo ngày"
            surface
          />

          <span
            aria-hidden="true"
            className="h-5 w-px bg-checkout-border mx-1.5 hidden sm:inline-block"
          />

          {(
            [
              { code: "ALL", label: "Tất cả" },
              { code: "SPORT", label: "Thể thao" },
              { code: "CONCERT", label: "Hòa nhạc" },
              { code: "THEATER", label: "Sân khấu & Hài kịch" },
            ] as const
          ).map((genre) => {
            const isActive = selectedCategory === genre.code;
            return (
              <button
                key={genre.code}
                type="button"
                onClick={() => setSelectedCategory(genre.code)}
                className={`inline-flex h-11 items-center justify-center px-4 rounded-full text-[15px] leading-[normal] font-semibold outline-none transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary motion-reduce:transition-none ${
                  isActive
                    ? "bg-foreground text-background shadow-md"
                    : "bg-background text-foreground shadow-md ring-1 ring-inset ring-control-border hover:bg-muted"
                }`}
              >
                {genre.label}
              </button>
            );
          })}

          {isBuyer && (
            <button
              type="button"
              onClick={() => setSavedOnly((v) => !v)}
              aria-pressed={savedOnly}
              className={`h-11 px-4 rounded-full text-[15px] leading-[normal] font-semibold outline-none inline-flex items-center gap-1.5 transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary motion-reduce:transition-none ${
                savedOnly
                  ? "bg-foreground text-background shadow-md"
                  : "bg-background text-foreground shadow-md ring-1 ring-inset ring-control-border hover:bg-muted"
              }`}
            >
              <Heart
                aria-hidden="true"
                className={`size-4 ${savedOnly ? "fill-current" : ""}`}
              />
              <span>
                {savedIds.length > 0 ? `Đã lưu (${savedIds.length})` : "Đã lưu"}
              </span>
            </button>
          )}
        </div>

        {favoriteError && (
          <p role="alert" className="text-sm text-destructive mb-4">
            {favoriteError}
          </p>
        )}

        {/* 4. Trending Events Near Location */}
        <div className="space-y-12">
          {filteredPool.length === 0 && (
            <p role="status" className="text-sm text-muted-foreground">
              {isBuyer && savedOnly
                ? "Bạn chưa lưu sự kiện nào. Nhấn biểu tượng trái tim trên sự kiện để lưu lại xem sau."
                : "Không có sự kiện phù hợp với bộ lọc."}
            </p>
          )}

          {isBuyer && savedOnly && filteredPool.length > 0 ? (
            <section aria-labelledby="heading-saved">
              <div className="flex items-center justify-between mb-4">
                <h2
                  id="heading-saved"
                  className="text-[19px] font-bold tracking-[-0.01em] text-[#141d23]"
                >
                  Sự kiện đã lưu
                </h2>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {filteredPool.map((ev) => (
                  <EventGridCard
                    key={ev.id}
                    event={ev}
                    canFavorite={canFavorite}
                    isSaved={savedSet.has(ev.id)}
                    pending={isPendingFor(ev.id)}
                    onToggleSave={toggleFavorite}
                  />
                ))}
              </div>
            </section>
          ) : (
            <>
              {trendingEvents.length > 0 && (
                <section aria-labelledby="heading-trending">
                  <div className="flex items-center justify-between mb-4">
                    <h2
                      id="heading-trending"
                      className="text-[19px] font-bold tracking-[-0.01em] text-[#141d23]"
                    >
                      Sự kiện thịnh hành tại {cityButtonLabel}
                    </h2>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    {trendingEvents.map((ev) => (
                      <EventGridCard
                        key={ev.id}
                        event={ev}
                        canFavorite={canFavorite}
                        isSaved={savedSet.has(ev.id)}
                        pending={isPendingFor(ev.id)}
                        onToggleSave={toggleFavorite}
                        showBadge
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* 5. Popular Categories */}
              <section aria-labelledby="heading-categories">
                <h2
                  id="heading-categories"
                  className="text-[19px] font-bold tracking-[-0.01em] text-[#141d23] mb-4"
                >
                  Danh mục phổ biến
                </h2>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  {POPULAR_CATEGORIES.map((cat) => (
                    <button
                      key={cat.title}
                      type="button"
                      onClick={() => setSelectedCategory(cat.category)}
                      className="group relative aspect-[16/10] w-full overflow-hidden rounded-[14px] bg-[#141d23] text-left"
                    >
                      <Image
                        src={cat.image}
                        alt={cat.title}
                        fill
                        sizes="(min-width: 1200px) 276px, (min-width: 640px) 25vw, 50vw"
                        className="h-full w-full object-cover brightness-75 transition-transform duration-300 group-hover:scale-105"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
                      <span className="absolute bottom-3 left-3.5 text-[15px] font-bold text-white">
                        {cat.title}
                      </span>
                    </button>
                  ))}
                </div>
              </section>

              {/* 6. Concerts */}
              {concertEvents.length > 0 && (
                <section aria-labelledby="heading-concerts">
                  <div className="flex items-center justify-between mb-4">
                    <h2
                      id="heading-concerts"
                      className="text-[19px] font-bold tracking-[-0.01em] text-[#141d23]"
                    >
                      Hòa nhạc
                    </h2>
                    <button
                      type="button"
                      onClick={() => setSelectedCategory("CONCERT")}
                      className="text-[13px] font-medium text-primary hover:underline"
                    >
                      Khám phá Hòa nhạc
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    {concertEvents.map((ev) => (
                      <EventGridCard
                        key={ev.id}
                        event={ev}
                        canFavorite={canFavorite}
                        isSaved={savedSet.has(ev.id)}
                        pending={isPendingFor(ev.id)}
                        onToggleSave={toggleFavorite}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* 7. Sports */}
              {sportEvents.length > 0 && (
                <section aria-labelledby="heading-sports">
                  <div className="flex items-center justify-between mb-4">
                    <h2
                      id="heading-sports"
                      className="text-[19px] font-bold tracking-[-0.01em] text-[#141d23]"
                    >
                      Thể thao
                    </h2>
                    <button
                      type="button"
                      onClick={() => setSelectedCategory("SPORT")}
                      className="text-[13px] font-medium text-primary hover:underline"
                    >
                      Khám phá Thể thao
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    {sportEvents.map((ev) => (
                      <EventGridCard
                        key={ev.id}
                        event={ev}
                        canFavorite={canFavorite}
                        isSaved={savedSet.has(ev.id)}
                        pending={isPendingFor(ev.id)}
                        onToggleSave={toggleFavorite}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* 8. Theater & Comedy */}
              {theaterEvents.length > 0 && (
                <section aria-labelledby="heading-theater">
                  <div className="flex items-center justify-between mb-4">
                    <h2
                      id="heading-theater"
                      className="text-[19px] font-bold tracking-[-0.01em] text-[#141d23]"
                    >
                      Sân khấu &amp; Hài kịch
                    </h2>
                    <button
                      type="button"
                      onClick={() => setSelectedCategory("THEATER")}
                      className="text-[13px] font-medium text-primary hover:underline"
                    >
                      Khám phá Sân khấu
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    {theaterEvents.map((ev) => (
                      <EventGridCard
                        key={ev.id}
                        event={ev}
                        canFavorite={canFavorite}
                        isSaved={savedSet.has(ev.id)}
                        pending={isPendingFor(ev.id)}
                        onToggleSave={toggleFavorite}
                      />
                    ))}
                  </div>
                </section>
              )}
            </>
          )}

          {/* 9. Artist Tour Notification Banner */}
          <div className="rounded-[12px] border border-[#dfe3e5] bg-white px-6 py-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="flex items-center -space-x-3 shrink-0">
                <Image
                  src="/images/events/vn/ha-anh-tuan.jpg"
                  alt=""
                  width={44}
                  height={44}
                  className="size-11 rounded-full object-cover border-2 border-white"
                />
                <Image
                  src="/images/events/vn/my-tam.jpg"
                  alt=""
                  width={44}
                  height={44}
                  className="size-11 rounded-full object-cover border-2 border-white"
                />
                <Image
                  src="/images/events/vn/soobin.jpg"
                  alt=""
                  width={44}
                  height={44}
                  className="size-11 rounded-full object-cover border-2 border-white"
                />
              </div>
              <p className="text-[16px] sm:text-[17px] font-bold text-[#141d23]">
                Nhận thông báo ngay khi nghệ sĩ yêu thích của bạn mở bán vé
              </p>
            </div>

            <button
              type="button"
              onClick={() => setAlertSubscribed(true)}
              className="inline-flex items-center justify-center rounded-[8px] bg-[#141d23] hover:bg-[#2b343a] px-5 py-2.5 text-[13px] leading-[normal] font-semibold text-white transition-colors shrink-0"
            >
              {alertSubscribed ? "Đã đăng ký" : "Đăng ký nhận tin"}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
