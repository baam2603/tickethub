import {
  UpdateEventFeeOverrideSchema,
  UpdateOrganizerFeeOverrideSchema,
  UpdatePlatformFeeSettingsSchema,
  type UpdateEventFeeOverrideDto,
  type UpdateOrganizerFeeOverrideDto,
  type UpdatePlatformFeeSettingsDto,
} from "@tickethub/shared";

/** Chuyen basis points sang chuoi phan tram de dien o nhap (vi du 350 -> "3.5"). */
export function bpsToPercentInput(bps: number): string {
  if (!Number.isFinite(bps)) return "0";
  return String(Number((bps / 100).toFixed(2)));
}

/** Chuyen chuoi phan tram (chap nhan "." hoac ",") sang basis points, tra null neu rong hoac khong hop le. */
export function percentInputToBps(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const normalized = trimmed.replace(",", ".");
  if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) return null;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return null;
  return Math.round(parsed * 100);
}

type ValidationResult<T> = { ok: true; data: T } | { ok: false; error: string };

export function validateDefaultFeeForm(input: {
  platformPercent: string;
  gatewayPercent: string;
  reason: string;
}): ValidationResult<UpdatePlatformFeeSettingsDto> {
  const platformBps = percentInputToBps(input.platformPercent);
  const gatewayBps = percentInputToBps(input.gatewayPercent);
  if (platformBps === null || gatewayBps === null) {
    return {
      ok: false,
      error: "Vui lòng nhập đầy đủ tỷ lệ phần trăm hợp lệ.",
    };
  }
  const parsed = UpdatePlatformFeeSettingsSchema.safeParse({
    defaultPlatformFeeRateBps: platformBps,
    defaultGatewayFeeRateBps: gatewayBps,
    reason: input.reason,
  });
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Dữ liệu mức phí không hợp lệ.",
    };
  }
  return { ok: true, data: parsed.data };
}

export function validateOrganizerFeeForm(input: {
  platformPercent: string;
  gatewayPercent: string;
  reason: string;
}): ValidationResult<UpdateOrganizerFeeOverrideDto> {
  const hasPlatform = input.platformPercent.trim().length > 0;
  const hasGateway = input.gatewayPercent.trim().length > 0;
  const platformBps = hasPlatform
    ? percentInputToBps(input.platformPercent)
    : null;
  const gatewayBps = hasGateway
    ? percentInputToBps(input.gatewayPercent)
    : null;

  if (
    (hasPlatform && platformBps === null) ||
    (hasGateway && gatewayBps === null)
  ) {
    return {
      ok: false,
      error:
        "Vui lòng nhập tỷ lệ phần trăm hợp lệ hoặc để trống để dùng mặc định.",
    };
  }

  const parsed = UpdateOrganizerFeeOverrideSchema.safeParse({
    customPlatformFeeRateBps: platformBps,
    customGatewayFeeRateBps: gatewayBps,
    reason: input.reason,
  });
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ??
        "Dữ liệu mức phí ưu đãi không hợp lệ.",
    };
  }
  return { ok: true, data: parsed.data };
}

export function validateEventFeeForm(input: {
  platformPercent: string;
  gatewayPercent: string;
  reason: string;
}): ValidationResult<UpdateEventFeeOverrideDto> {
  const platformBps = percentInputToBps(input.platformPercent);
  const gatewayBps = percentInputToBps(input.gatewayPercent);
  if (platformBps === null || gatewayBps === null) {
    return {
      ok: false,
      error: "Vui lòng nhập đầy đủ tỷ lệ phần trăm hợp lệ.",
    };
  }
  const parsed = UpdateEventFeeOverrideSchema.safeParse({
    platformFeeRateBps: platformBps,
    gatewayFeeRateBps: gatewayBps,
    reason: input.reason,
  });
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ??
        "Dữ liệu mức phí sự kiện không hợp lệ.",
    };
  }
  return { ok: true, data: parsed.data };
}
