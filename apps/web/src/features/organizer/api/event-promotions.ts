import {
  BoostPromotionRequestSchema,
  CreatePromotionPaymentResponseSchema,
  CreatePromotionRequestSchema,
  OrganizerPromotionsListResponseSchema,
  PromotionQuoteQuerySchema,
  PromotionQuoteResponseSchema,
  type BoostPromotionRequest,
  type CreatePromotionPaymentResponse,
  type CreatePromotionRequest,
  type PromotionCampaign,
  type PromotionQuoteQuery,
  type PromotionQuoteResponse,
} from "@tickethub/shared";
import { apiClient } from "@/shared/api/client";

export async function fetchPromotionQuote(
  query: PromotionQuoteQuery,
  signal?: AbortSignal,
): Promise<PromotionQuoteResponse> {
  const valid = PromotionQuoteQuerySchema.parse(query);
  const params = new URLSearchParams({
    eventId: valid.eventId,
    placement: valid.placement,
    durationDays: String(valid.durationDays),
  });
  if (valid.startsAt) params.set("startsAt", valid.startsAt);
  const data = await apiClient<unknown>(
    `/organizer/promotions/quote?${params.toString()}`,
    { signal },
  );
  return PromotionQuoteResponseSchema.parse(data);
}

export async function fetchOrganizerPromotions(
  eventId?: string,
  signal?: AbortSignal,
): Promise<PromotionCampaign[]> {
  const path = eventId
    ? `/organizer/promotions?eventId=${encodeURIComponent(eventId)}`
    : "/organizer/promotions";
  const data = await apiClient<unknown>(path, { signal });
  return OrganizerPromotionsListResponseSchema.parse(data).items;
}

export async function createEventPromotion(
  input: CreatePromotionRequest,
): Promise<CreatePromotionPaymentResponse> {
  const valid = CreatePromotionRequestSchema.parse(input);
  const data = await apiClient<unknown>("/organizer/promotions", {
    method: "POST",
    body: JSON.stringify(valid),
  });
  return CreatePromotionPaymentResponseSchema.parse(data);
}

export async function boostEventPromotion(
  promotionId: string,
  input: BoostPromotionRequest,
): Promise<CreatePromotionPaymentResponse> {
  const valid = BoostPromotionRequestSchema.parse(input);
  const data = await apiClient<unknown>(
    `/organizer/promotions/${encodeURIComponent(promotionId)}/boost`,
    {
      method: "POST",
      body: JSON.stringify(valid),
    },
  );
  return CreatePromotionPaymentResponseSchema.parse(data);
}
