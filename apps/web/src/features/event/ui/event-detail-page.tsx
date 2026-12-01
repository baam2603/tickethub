import Link from "next/link";
import { ChevronDown } from "lucide-react";
import type { PublicEvent } from "@tickethub/shared";
import { EventPoster } from "./event-poster";
import { EventTicketsSection } from "./event-tickets-section";
import { FavoriteEventButton } from "./favorite-event-button";
import { formatVnd } from "@/shared/lib/format-vi";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import {
  formatEventDateTime,
  saleState,
  type SaleState,
} from "../domain/event-format";
import { eventMapKey } from "../domain/ticket-listings";

const SALE: Record<SaleState, { button: string; note: string }> = {
  open: {
    button: "Mua vé ngay",
    note: "Giữ chỗ 5 phút khi thanh toán. Vé chính thức từ Ban tổ chức.",
  },
  sold_out: { button: "Đã hết vé", note: "Hãy xem các sự kiện khác." },
  unannounced: {
    button: "Chưa mở bán",
    note: "Hạng vé sẽ được công bố sau.",
  },
};

const CARD = "rounded-3xl bg-background p-6 shadow-sheet";
const HEADING = "text-[17px] font-semibold";

// Chừa chỗ cho thanh mua vé khi trình duyệt cuộn tới phần tử đang trỏ.
const ABOVE_BUY_BAR = "max-lg:scroll-mb-28";

const TERMS = [
  "Mỗi giao dịch mua tối đa 6 vé.",
  "Chỗ ngồi được hệ thống phân bổ tự động, ưu tiên các ghế liền kề nhau trong cùng một hàng.",
  "Chỗ được giữ trong 5 phút kể từ khi bạn bắt đầu thanh toán. Hết thời gian, chỗ sẽ được trả lại cho người khác.",
  "Vé điện tử dùng mã QR đổi mỗi 30 giây, không dùng ảnh chụp màn hình hoặc bản in.",
  "Chính sách hủy và hoàn vé do Ban tổ chức quy định cho từng sự kiện. Sự kiện bị hủy sẽ được hoàn tiền đầy đủ.",
];

/** Nút đặt vé: chỉ là liên kết khi còn mua được. */
function BuyControl({
  state,
  href,
  className,
}: {
  state: SaleState;
  href: string;
  className?: string;
}) {
  if (state !== "open") {
    return (
      <Button
        size="lg"
        variant="secondary"
        disabled
        className={cn("disabled:opacity-100", className)}
      >
        {SALE[state].button}
      </Button>
    );
  }
  return (
    <Button asChild size="lg" className={className}>
      <Link href={href}>{SALE.open.button}</Link>
    </Button>
  );
}

/** Trang giới thiệu sự kiện (landing page SEO), render phía máy chủ. */
export function EventDetailPage({ event }: { event: PublicEvent }) {
  const ticketTypes = [...event.ticketTypes].sort((a, b) => b.price - a.price);
  const cheapest = ticketTypes.at(-1)?.price;
  const price = cheapest === undefined ? "Chưa công bố" : formatVnd(cheapest);
  const state = saleState(ticketTypes);
  const bookingHref = `/events/${event.id}/booking`;
  const mapKey = eventMapKey(event);
  const venueQuery = encodeURIComponent(
    `${event.venueName}, ${event.venueAddress}`,
  );
  const mapSrc = `https://maps.google.com/maps?q=${venueQuery}&output=embed`;
  const mapsUrl = `https://maps.google.com/?q=${venueQuery}`;

  return (
    <article className="bg-checkout-page pb-8">
      {/* Dải đầu trang tối màu, giữ ảnh poster nhỏ gọn sắc nét để không vỡ hạt */}
      <section
        id="event-stage-hero"
        className="bg-surface-dark pt-24 pb-8 text-background sm:pt-26 sm:pb-10"
      >
        <div className="mx-auto grid max-w-252 grid-cols-[minmax(0,1fr)] items-center gap-6 px-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-8">
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="inline-flex h-6 items-center rounded-full bg-background/12 px-3 text-[13px] leading-[normal] font-semibold text-background/90">
                {event.category} · {event.city}
              </span>
              <FavoriteEventButton eventId={event.id} />
            </div>
            <h1 className="mt-3 text-[28px] leading-tight font-semibold tracking-tight">
              {event.title}
            </h1>

            <div className="mt-5 grid gap-4 border-t border-background/12 pt-5 sm:grid-cols-2">
              <div className="min-w-0">
                <p className="text-[13px] text-background/60">Thời gian</p>
                <p className="mt-0.5 font-semibold">
                  {formatEventDateTime(event.startTime)}
                </p>
                <p className="text-[13px] text-background/70">
                  Mở cửa {formatEventDateTime(event.gateOpeningTime)}
                </p>
              </div>
              <div className="min-w-0">
                <p className="text-[13px] text-background/60">Địa điểm</p>
                <p className="mt-0.5 font-semibold">{event.venueName}</p>
                <p className="text-[13px] text-background/70">
                  {event.venueAddress}, {event.city}
                </p>
              </div>
            </div>
          </div>

          <div className="relative order-first aspect-[16/10] w-full overflow-hidden rounded-2xl bg-background/10 ring-1 ring-background/15 lg:order-last lg:aspect-[5/4]">
            <EventPoster
              event={event}
              sizes="(min-width: 1024px) 340px, 100vw"
              labeled
              eager
            />
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-252 px-4 pt-6 sm:px-6">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="flex min-w-0 flex-col gap-4">
            <EventTicketsSection
              eventId={event.id}
              ticketTypes={ticketTypes}
              mapKey={mapKey}
            />

            {event.description && (
              <section className={cn(CARD, "break-words")}>
                <p className="whitespace-pre-line">{event.description}</p>
              </section>
            )}

            <section
              aria-labelledby="venue"
              className={cn(CARD, "[overflow-wrap:anywhere]")}
            >
              <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
                <div className="min-w-0 max-w-full [overflow-wrap:anywhere]">
                  <h2 id="venue" className={HEADING}>
                    Địa điểm
                  </h2>
                  <p className="mt-1 font-semibold">{event.venueName}</p>
                  <p className="text-[13px] text-muted-foreground">
                    {event.venueAddress}, {event.city}
                  </p>
                </div>
                <a
                  href={mapsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[13px] font-semibold text-primary underline underline-offset-4"
                >
                  Mở Google Maps
                </a>
              </div>
              <iframe
                title={`Bản đồ ${event.venueName}`}
                src={mapSrc}
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                className="h-72 w-full rounded-2xl border-0 bg-muted"
              />
            </section>

            <details className={cn(CARD, "group py-4")}>
              <summary
                className={cn(
                  ABOVE_BUY_BAR,
                  "flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 rounded-2xl focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-solid [&::-webkit-details-marker]:hidden",
                )}
              >
                <span className={HEADING}>Điều khoản và lưu ý</span>
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-fill">
                  <ChevronDown
                    aria-hidden="true"
                    className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none"
                  />
                </span>
              </summary>
              <ul className="mt-2">
                {TERMS.map((term) => (
                  <li key={term} className="border-t border-border py-3">
                    {term}
                  </li>
                ))}
              </ul>
              <Link
                href="/faq?tab=refund"
                className={cn(
                  ABOVE_BUY_BAR,
                  "inline-flex min-h-11 items-center font-semibold underline underline-offset-4",
                )}
              >
                Xem chính sách hoàn vé
              </Link>
            </details>
          </div>

          <aside className={cn(CARD, "sticky top-24 hidden h-fit lg:block")}>
            <p className="text-[13px] text-muted-foreground">Giá vé từ</p>
            <p className="mb-4 text-[28px] leading-tight font-semibold tabular-nums">
              {price}
            </p>
            <BuyControl state={state} href={bookingHref} className="w-full" />
            <p className="mt-4 text-center text-[13px] text-muted-foreground">
              {SALE[state].note}
            </p>
          </aside>
        </div>

        {/* Màn hẹp: thanh bám đáy, dừng trước chân trang; mép trùng nội dung thẻ. */}
        <div
          data-testid="buy-bar"
          className="sticky bottom-3 z-20 mx-6 mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-4xl bg-foreground py-2 pr-2 pl-5 shadow-sheet max-[389px]:pl-4 lg:hidden"
        >
          <p className="flex flex-col text-[13px] text-background/75">
            Giá vé từ
            <strong className="text-[17px] font-semibold whitespace-nowrap text-background tabular-nums max-[389px]:text-[15px]">
              {price}
            </strong>
          </p>
          <BuyControl
            state={state}
            href={bookingHref}
            className="focus-visible:ring-background disabled:bg-background/20 disabled:text-background ml-auto disabled:opacity-100 max-[389px]:px-4"
          />
        </div>
      </div>
    </article>
  );
}
