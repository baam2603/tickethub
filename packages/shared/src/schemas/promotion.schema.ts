import { z } from "zod";

export const PromotionPlacement = {
  SPOTLIGHT_HERO: "SPOTLIGHT_HERO",
  HOMEPAGE_FEATURED: "HOMEPAGE_FEATURED",
} as const;

export type PromotionPlacement =
  (typeof PromotionPlacement)[keyof typeof PromotionPlacement];

export const PromotionPlacementSchema = z.enum([
  PromotionPlacement.SPOTLIGHT_HERO,
  PromotionPlacement.HOMEPAGE_FEATURED,
]);

export const PromotionStatus = {
  PENDING_PAYMENT: "PENDING_PAYMENT",
  ACTIVE: "ACTIVE",
  SCHEDULED: "SCHEDULED",
  EXPIRED: "EXPIRED",
  CANCELLED: "CANCELLED",
  SUSPENDED: "SUSPENDED",
} as const;

export type PromotionStatus =
  (typeof PromotionStatus)[keyof typeof PromotionStatus];

export const PromotionStatusSchema = z.enum([
  PromotionStatus.PENDING_PAYMENT,
  PromotionStatus.ACTIVE,
  PromotionStatus.SCHEDULED,
  PromotionStatus.EXPIRED,
  PromotionStatus.CANCELLED,
  PromotionStatus.SUSPENDED,
]);

export const PromotionDurationSchema = z.union([
  z.literal(3),
  z.literal(7),
  z.literal(14),
]);

export type PromotionDurationDays = z.infer<typeof PromotionDurationSchema>;

export const PromotionQuoteQuerySchema = z.object({
  eventId: z.string().uuid(),
  placement: PromotionPlacementSchema,
  durationDays: z.coerce
    .number()
    .int()
    .refine((v): v is 3 | 7 | 14 => v === 3 || v === 7 || v === 14, {
      message: "Thời lượng gói phải là 3, 7 hoặc 14 ngày",
    }),
  startsAt: z.string().datetime().optional(),
});

export type PromotionQuoteQuery = z.infer<typeof PromotionQuoteQuerySchema>;

export const PromotionQuoteResponseSchema = z.object({
  eventId: z.string().uuid(),
  placement: PromotionPlacementSchema,
  durationDays: PromotionDurationSchema,
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  basePricePerDayVnd: z.number().int().positive(),
  durationDiscountFactor: z.number().positive(),
  scarcityFactor: z.number().positive(),
  weekendFactor: z.number().positive(),
  cityCompetitionFactor: z.number().positive(),
  surgeMultiplier: z.number().positive(),
  surgeMultiplierBps: z.number().int().positive(),
  dynamicFloorPerDayVnd: z.number().int().positive(),
  minBidStepVnd: z.number().int().positive(),
  pinTopPricePerDayVnd: z.number().int().positive(),
  canPinTop: z.boolean(),
  activeSlotCount: z.number().int().nonnegative(),
  maxSlotCount: z.number().int().positive(),
  lowestActiveBidPerDayVnd: z.number().int().nonnegative().nullable(),
  highestActiveBidPerDayVnd: z.number().int().nonnegative().nullable(),
  weekendDaysCount: z.number().int().nonnegative(),
  cityCompetingEventsCount: z.number().int().nonnegative(),
  quoteExpiresAt: z.string().datetime(),
  quoteToken: z.string().min(1),
});

export type PromotionQuoteResponse = z.infer<
  typeof PromotionQuoteResponseSchema
>;

export const CreatePromotionRequestSchema = z.object({
  eventId: z.string().uuid(),
  placement: PromotionPlacementSchema,
  durationDays: PromotionDurationSchema,
  startsAt: z.string().datetime().optional(),
  bidPerDayVnd: z.number().int().positive(),
  pinTop: z.boolean().optional().default(false),
  quoteToken: z.string().min(1).optional(),
});

export type CreatePromotionRequest = z.infer<
  typeof CreatePromotionRequestSchema
>;

export const BoostPromotionRequestSchema = z.object({
  newBidPerDayVnd: z.number().int().positive(),
});

export type BoostPromotionRequest = z.infer<typeof BoostPromotionRequestSchema>;

export const PromotionCampaignSchema = z.object({
  id: z.string().uuid(),
  eventId: z.string().uuid(),
  eventTitle: z.string(),
  eventSlug: z.string(),
  placement: PromotionPlacementSchema,
  durationDays: z.number().int().positive(),
  basePriceVnd: z.number().int().nonnegative(),
  surgeMultiplier: z.number().positive(),
  dynamicFloorPerDayVnd: z.number().int().nonnegative(),
  bidPerDayVnd: z.number().int().nonnegative(),
  totalAmountVnd: z.number().int().nonnegative(),
  isPinnedTop: z.boolean(),
  status: PromotionStatusSchema,
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  impressions: z.number().int().nonnegative(),
  clicks: z.number().int().nonnegative(),
  ctrPercent: z.number().nonnegative(),
  effectiveCpcVnd: z.number().nonnegative().nullable(),
  currentRank: z.number().int().positive().nullable(),
  estimatedSharePercent: z.number().nonnegative(),
  paidAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});

export type PromotionCampaign = z.infer<typeof PromotionCampaignSchema>;

export const CreatePromotionPaymentResponseSchema = z.object({
  promotionId: z.string().uuid(),
  transactionRef: z.string().min(1),
  amountVnd: z.number().int().positive(),
  paymentUrl: z.string().url(),
  quoteExpiresAt: z.string().datetime(),
});

export type CreatePromotionPaymentResponse = z.infer<
  typeof CreatePromotionPaymentResponseSchema
>;

export const PromotionPaymentStatusSchema = z.object({
  promotionId: z.string().uuid(),
  eventId: z.string().uuid(),
  eventTitle: z.string(),
  placement: PromotionPlacementSchema,
  durationDays: z.number().int().positive(),
  bidPerDayVnd: z.number().int().positive(),
  totalAmountVnd: z.number().int().positive(),
  isPinnedTop: z.boolean(),
  status: PromotionStatusSchema,
  transactionRef: z.string(),
  paidAt: z.string().datetime().nullable(),
  hasPendingBoost: z.boolean(),
});

export type PromotionPaymentStatus = z.infer<
  typeof PromotionPaymentStatusSchema
>;

export const OrganizerPromotionsListResponseSchema = z.object({
  items: z.array(PromotionCampaignSchema),
});

export type OrganizerPromotionsListResponse = z.infer<
  typeof OrganizerPromotionsListResponseSchema
>;
