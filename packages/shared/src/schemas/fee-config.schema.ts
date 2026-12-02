import { z } from "zod";

export const DEFAULT_PLATFORM_FEE_RATE_BPS = 500;
export const DEFAULT_GATEWAY_FEE_RATE_BPS = 150;
export const MAX_PLATFORM_FEE_RATE_BPS = 3000;
export const MAX_GATEWAY_FEE_RATE_BPS = 1000;

export const PlatformFeeRateBpsSchema = z
  .number()
  .int("Tỷ lệ phí nền tảng phải là số nguyên basis points")
  .min(0, "Tỷ lệ phí nền tảng tối thiểu là 0 bps (0%)")
  .max(
    MAX_PLATFORM_FEE_RATE_BPS,
    "Tỷ lệ phí nền tảng tối đa là 3000 bps (30%)",
  );

export const GatewayFeeRateBpsSchema = z
  .number()
  .int("Tỷ lệ phí cổng thanh toán phải là số nguyên basis points")
  .min(0, "Tỷ lệ phí cổng thanh toán tối thiểu là 0 bps (0%)")
  .max(
    MAX_GATEWAY_FEE_RATE_BPS,
    "Tỷ lệ phí cổng thanh toán tối đa là 1000 bps (10%)",
  );

const FeeChangeReasonSchema = z
  .string()
  .trim()
  .min(5, "Lý do thay đổi biểu phí phải có ít nhất 5 ký tự")
  .max(500, "Lý do thay đổi biểu phí không vượt quá 500 ký tự");

export const UpdatePlatformFeeSettingsSchema = z
  .object({
    defaultPlatformFeeRateBps: PlatformFeeRateBpsSchema,
    defaultGatewayFeeRateBps: GatewayFeeRateBpsSchema,
    reason: FeeChangeReasonSchema,
  })
  .strict();

export type UpdatePlatformFeeSettingsDto = z.infer<
  typeof UpdatePlatformFeeSettingsSchema
>;

export const UpdateOrganizerFeeOverrideSchema = z
  .object({
    customPlatformFeeRateBps: PlatformFeeRateBpsSchema.nullable(),
    customGatewayFeeRateBps: GatewayFeeRateBpsSchema.nullable(),
    reason: FeeChangeReasonSchema,
  })
  .strict();

export type UpdateOrganizerFeeOverrideDto = z.infer<
  typeof UpdateOrganizerFeeOverrideSchema
>;

export const UpdateEventFeeOverrideSchema = z
  .object({
    platformFeeRateBps: PlatformFeeRateBpsSchema,
    gatewayFeeRateBps: GatewayFeeRateBpsSchema,
    reason: FeeChangeReasonSchema,
  })
  .strict();

export type UpdateEventFeeOverrideDto = z.infer<
  typeof UpdateEventFeeOverrideSchema
>;

export const FeeRateSourceEnum = [
  "PLATFORM_DEFAULT",
  "ORGANIZER_CUSTOM",
] as const;

export type FeeRateSource = (typeof FeeRateSourceEnum)[number];

export const EffectiveFeeRatesSchema = z.object({
  platformFeeRateBps: PlatformFeeRateBpsSchema,
  gatewayFeeRateBps: GatewayFeeRateBpsSchema,
  source: z.enum(FeeRateSourceEnum),
  defaultPlatformFeeRateBps: PlatformFeeRateBpsSchema,
  defaultGatewayFeeRateBps: GatewayFeeRateBpsSchema,
});

export type EffectiveFeeRatesDto = z.infer<typeof EffectiveFeeRatesSchema>;

export const FeeEstimateStatusEnum = ["ESTIMATED", "FINALIZED"] as const;

export const FeeEstimateSchema = z.object({
  status: z.enum(FeeEstimateStatusEnum),
  platformFeeRateBps: PlatformFeeRateBpsSchema,
  gatewayFeeRateBps: GatewayFeeRateBpsSchema,
  platformFee: z.string(),
  gatewayFee: z.string(),
  netPayout: z.string(),
  payoutStatus: z.string(),
});

export type FeeEstimateDto = z.infer<typeof FeeEstimateSchema>;
