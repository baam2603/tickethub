"use client";

import { Heart } from "lucide-react";
import { cn } from "@/shared/lib/utils";
import { useEventFavorites } from "./use-event-favorites";

export function FavoriteEventButton({ eventId }: { eventId: string }) {
  const { canFavorite, savedSet, isPendingFor, toggleFavorite } =
    useEventFavorites();

  if (!canFavorite) return null;

  const isSaved = savedSet.has(eventId);
  const pending = isPendingFor(eventId);

  return (
    <button
      type="button"
      onClick={() => toggleFavorite(eventId)}
      disabled={pending}
      aria-pressed={isSaved}
      aria-label={isSaved ? "Bỏ lưu sự kiện" : "Lưu sự kiện"}
      className={cn(
        "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-4 text-[15px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60 motion-reduce:transition-none",
        isSaved
          ? "bg-primary text-primary-foreground hover:bg-primary-strong"
          : "bg-background/12 text-background hover:bg-background/20",
      )}
    >
      <Heart
        aria-hidden="true"
        className={cn("size-4 shrink-0", isSaved && "fill-current")}
      />
      <span className="leading-none translate-y-px">
        {isSaved ? "Đã lưu" : "Lưu sự kiện"}
      </span>
    </button>
  );
}
