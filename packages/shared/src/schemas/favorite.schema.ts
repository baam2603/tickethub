import { z } from "zod";

export const FavoriteEventIdsResponseSchema = z.object({
  eventIds: z.array(z.string().uuid()),
});
export type FavoriteEventIdsResponse = z.infer<
  typeof FavoriteEventIdsResponseSchema
>;

export const FavoriteMutationResponseSchema = z.object({
  eventId: z.string().uuid(),
  isFavorite: z.boolean(),
});
export type FavoriteMutationResponse = z.infer<
  typeof FavoriteMutationResponseSchema
>;
