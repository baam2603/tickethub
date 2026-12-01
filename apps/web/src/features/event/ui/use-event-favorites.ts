"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { UserRole } from "@tickethub/shared";
import { useSession } from "@/features/identity";
import { ApiError } from "@/shared/api/client";
import {
  addFavoriteEvent,
  fetchFavoriteEventIds,
  removeFavoriteEvent,
} from "../api/event-favorites";
import { toggleFavoriteId } from "../domain/event-discovery";

const EMPTY_IDS: string[] = [];

export function useEventFavorites() {
  const { user, isLoading } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isBuyer = user?.role === UserRole.BUYER;
  const canFavorite = !user || isBuyer;
  const queryKey = useMemo(
    () => ["buyer-favorites", user?.id] as const,
    [user?.id],
  );

  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => fetchFavoriteEventIds(signal),
    enabled: !isLoading && isBuyer,
    staleTime: 30_000,
    retry: false,
  });

  const savedIds = isBuyer ? (query.data ?? EMPTY_IDS) : EMPTY_IDS;
  const savedSet = useMemo(() => new Set(savedIds), [savedIds]);

  const redirectToLogin = () => {
    const search = typeof window !== "undefined" ? window.location.search : "";
    const redirect = `${pathname}${search}`;
    router.push(`/auth?redirect=${encodeURIComponent(redirect)}`);
  };

  const mutation = useMutation({
    mutationFn: ({
      eventId,
      nextSaved,
    }: {
      eventId: string;
      nextSaved: boolean;
    }) =>
      nextSaved ? addFavoriteEvent(eventId) : removeFavoriteEvent(eventId),
    onMutate: async ({ eventId, nextSaved }) => {
      setErrorMessage(null);
      setPendingIds((prev) =>
        prev.includes(eventId) ? prev : [...prev, eventId],
      );
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<string[]>(queryKey);
      queryClient.setQueryData<string[]>(queryKey, (current = []) =>
        nextSaved
          ? current.includes(eventId)
            ? current
            : [eventId, ...current]
          : current.filter((id) => id !== eventId),
      );
      return { previous };
    },
    onError: (err, _variables, context) => {
      if (context?.previous !== undefined) {
        queryClient.setQueryData(queryKey, context.previous);
      } else {
        queryClient.setQueryData<string[]>(queryKey, (current = []) =>
          toggleFavoriteId(current, _variables.eventId),
        );
      }
      if (err instanceof ApiError && err.status === 401) {
        redirectToLogin();
        return;
      }
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Không thể cập nhật danh sách yêu thích.",
      );
    },
    onSettled: (_data, _err, { eventId }) => {
      setPendingIds((prev) => prev.filter((id) => id !== eventId));
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  const toggleFavorite = (eventId: string) => {
    if (!user) {
      redirectToLogin();
      return;
    }
    if (!isBuyer || pendingIds.includes(eventId)) return;
    mutation.mutate({ eventId, nextSaved: !savedSet.has(eventId) });
  };

  return {
    savedIds,
    savedSet,
    canFavorite,
    isBuyer,
    isPendingFor: (eventId: string) => pendingIds.includes(eventId),
    toggleFavorite,
    error: errorMessage,
  };
}
