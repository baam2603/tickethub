import {
  FavoriteEventIdsResponseSchema,
  FavoriteMutationResponseSchema,
  type FavoriteMutationResponse,
} from "@tickethub/shared";
import { apiClient } from "@/shared/api/client";

export async function fetchFavoriteEventIds(
  signal?: AbortSignal,
): Promise<string[]> {
  const data = await apiClient<unknown>("/buyer/favorites", { signal });
  return FavoriteEventIdsResponseSchema.parse(data).eventIds;
}

export async function addFavoriteEvent(
  eventId: string,
): Promise<FavoriteMutationResponse> {
  const data = await apiClient<unknown>(
    `/buyer/favorites/${encodeURIComponent(eventId)}`,
    { method: "POST" },
  );
  return FavoriteMutationResponseSchema.parse(data);
}

export async function removeFavoriteEvent(
  eventId: string,
): Promise<FavoriteMutationResponse> {
  const data = await apiClient<unknown>(
    `/buyer/favorites/${encodeURIComponent(eventId)}`,
    { method: "DELETE" },
  );
  return FavoriteMutationResponseSchema.parse(data);
}
