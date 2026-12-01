"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { PublicTicketType } from "@tickethub/shared";
import { VENUE_SVG, type VenueMapKey } from "@/features/venue";
import { formatVnd } from "@/shared/lib/format-vi";
import { cn } from "@/shared/lib/utils";
import { Badge } from "@/shared/ui/badge";
import {
  availabilityLabel,
  remainingTickets,
  type AvailabilityLabel,
} from "../domain/event-format";

const AVAILABILITY_TONE: Record<
  AvailabilityLabel,
  "success" | "warning" | "neutral"
> = { "Còn vé": "success", "Sắp hết": "warning", "Hết vé": "neutral" };

const ARENA_STYLE = "event-zone-map block h-64 w-full select-none sm:h-72";

export function EventTicketsSection({
  eventId,
  ticketTypes,
  mapKey,
}: {
  eventId: string;
  ticketTypes: PublicTicketType[];
  mapKey: VenueMapKey | null;
}) {
  const router = useRouter();
  const [activeZone, setActiveZone] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const mapData = mapKey ? VENUE_SVG[mapKey] : null;
  const svgHtml = useMemo(
    () => (mapData ? { __html: mapData.markup } : undefined),
    [mapData],
  );

  const zoneState = useMemo(() => {
    const byZone = new Map<string, { available: number }>();
    for (const t of ticketTypes) {
      if (!t.mapZone) continue;
      const prev = byZone.get(t.mapZone)?.available ?? 0;
      byZone.set(t.mapZone, { available: prev + remainingTickets(t) });
    }
    return byZone;
  }, [ticketTypes]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    svg.querySelectorAll<SVGGElement>("g[data-zone]").forEach((node) => {
      const zone = node.getAttribute("data-zone") ?? "";
      const info = zoneState.get(zone);
      const isMapped = Boolean(info && info.available > 0);
      const isSoldOut = Boolean(info && info.available <= 0);
      const isHit = Boolean(activeZone && zone === activeZone);
      const isDim = Boolean(activeZone && zone !== activeZone);
      node.toggleAttribute("data-zone-mapped", isMapped);
      node.toggleAttribute("data-zone-soldout", isSoldOut);
      node.toggleAttribute("data-zone-active", isHit);
      node.toggleAttribute("data-zone-dim", isDim);
    });
  }, [activeZone, zoneState, mapKey]);

  const jumpToZone = (zone: string | null) => {
    if (!zone) return;
    const info = zoneState.get(zone);
    if (!info || info.available <= 0) return;
    router.push(`/events/${eventId}/booking?zone=${encodeURIComponent(zone)}`);
  };

  return (
    <section
      aria-labelledby="tickets"
      className="rounded-3xl bg-background p-6 shadow-sheet"
    >
      <h2 id="tickets" className="text-[17px] font-semibold">
        Hạng vé
      </h2>
      <p className="text-[13px] text-muted-foreground">
        Chọn khu vực và số lượng ở bước đặt vé, hệ thống tự xếp chỗ.
      </p>

      {mapData && svgHtml && zoneState.size > 0 && (
        <div className="mt-4 rounded-2xl bg-muted p-4">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-[13px] font-semibold">
              Sơ đồ phân khu sân khấu
            </span>
            <span className="text-[13px] text-muted-foreground">
              Rê chuột đối chiếu hoặc bấm vào khu vực để đặt vé
            </span>
          </div>
          <svg
            ref={svgRef}
            viewBox={mapData.viewBox}
            preserveAspectRatio="xMidYMid meet"
            role="img"
            aria-label="Sơ đồ phân khu sân khấu"
            className={ARENA_STYLE}
            onPointerMove={(e) => {
              const group = (e.target as Element).closest("g[data-zone]");
              const zone = group?.getAttribute("data-zone") ?? null;
              setActiveZone(zone && zoneState.has(zone) ? zone : null);
            }}
            onPointerLeave={() => setActiveZone(null)}
            onClick={(e) => {
              const group = (e.target as Element).closest("g[data-zone]");
              jumpToZone(group?.getAttribute("data-zone") ?? null);
            }}
            dangerouslySetInnerHTML={svgHtml}
          />
        </div>
      )}

      <div data-testid="ticket-types" className="mt-2">
        {ticketTypes.length === 0 && (
          <p className="border-t border-border pt-4">
            Chưa có hạng vé được công bố.
          </p>
        )}
        <ul>
          {ticketTypes.map((type) => {
            const rem = remainingTickets(type);
            const label = availabilityLabel(rem);
            const zone = type.mapZone ?? null;
            const highlighted = Boolean(activeZone && zone === activeZone);
            const clickable = Boolean(zone && rem > 0);
            return (
              <li
                key={type.id}
                onPointerEnter={() => {
                  if (zone) setActiveZone(zone);
                }}
                onPointerLeave={() => setActiveZone(null)}
                onClick={() => {
                  if (clickable) jumpToZone(zone);
                }}
                className={cn(
                  "flex items-center justify-between gap-4 border-t border-border py-4 transition-colors first:border-t-0 motion-reduce:transition-none",
                  zone && "-mx-3 rounded-2xl px-3 hover:bg-accent",
                  clickable && "cursor-pointer",
                  highlighted && "bg-accent",
                )}
              >
                <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="min-w-0 max-w-full font-semibold [overflow-wrap:anywhere]">
                      {type.name}
                    </p>
                    <Badge variant={AVAILABILITY_TONE[label]}>{label}</Badge>
                  </div>
                  <p className="mt-0.5 text-[13px] text-muted-foreground">
                    {type.isSeated ? "Ghế ngồi" : "Vé đứng"}
                  </p>
                </div>
                <p className="shrink-0 text-[17px] font-semibold tabular-nums">
                  {formatVnd(type.price)}
                </p>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
