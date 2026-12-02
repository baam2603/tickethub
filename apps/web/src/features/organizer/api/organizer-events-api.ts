import { z } from "zod";
import {
  EffectiveFeeRatesSchema,
  EventStatus,
  type CreateEventRequest,
  type EffectiveFeeRatesDto,
} from "@tickethub/shared";
import { apiClient } from "@/shared/api/client";
import type { OrganizerEventItem } from "../domain/organizer.types";

const TicketTypeRowSchema = z.object({
  price: z.union([z.number(), z.string()]),
  capacity: z.number().optional().default(0),
  soldCount: z.number().optional().default(0),
});

const OrganizerEventRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  slug: z.string(),
  category: z.string().nullable().optional().default(""),
  bannerUrl: z.string().nullable().optional().default(""),
  venueId: z.string().nullable().optional(),
  venueName: z.string().nullable().optional().default(""),
  venueAddress: z.string().nullable().optional().default(""),
  city: z.string().nullable().optional().default(""),
  startTime: z.string(),
  endTime: z.string().nullable().optional(),
  status: z.nativeEnum(EventStatus),
  version: z.number().optional().default(1),
  rejectionReason: z.string().nullable().optional(),
  ticketTypes: z.array(TicketTypeRowSchema).optional().default([]),
});

const OrganizerEventsListSchema = z.object({
  items: z.array(OrganizerEventRowSchema),
  total: z.number().optional(),
});

/** Tai danh sach su kien that cua Ban to chuc tu GET /api/v1/organizer/events. */
export async function fetchOrganizerEvents(
  signal?: AbortSignal,
): Promise<OrganizerEventItem[]> {
  const payload = await apiClient<unknown>("/organizer/events", { signal });
  const parsed = OrganizerEventsListSchema.parse(payload);

  return parsed.items.map((ev) => {
    const ticketsTotal = ev.ticketTypes.reduce(
      (sum, tt) => sum + tt.capacity,
      0,
    );
    const ticketsSold = ev.ticketTypes.reduce(
      (sum, tt) => sum + tt.soldCount,
      0,
    );
    const revenue = ev.ticketTypes.reduce(
      (sum, tt) => sum + tt.soldCount * (Number(tt.price) || 0),
      0,
    );

    return {
      id: ev.id,
      title: ev.title,
      slug: ev.slug,
      category: ev.category || "Sự kiện",
      bannerUrl: ev.bannerUrl || "",
      venueId: ev.venueId ?? undefined,
      venueName: ev.venueName || "",
      venueAddress: ev.venueAddress || "",
      city: ev.city || "",
      startTime: ev.startTime,
      endTime: ev.endTime ?? undefined,
      status: ev.status,
      ticketsSold,
      ticketsTotal,
      revenue,
      version: ev.version,
      rejectionReason: ev.rejectionReason ?? undefined,
    };
  });
}

/** Tai muc phi hieu luc cua Ban to chuc tu GET /api/v1/organizer/fee-rates. */
export async function fetchOrganizerEffectiveFeeRates(
  signal?: AbortSignal,
): Promise<EffectiveFeeRatesDto> {
  const data = await apiClient<unknown>("/organizer/fee-rates", {
    cache: "no-store",
    signal,
  });
  return EffectiveFeeRatesSchema.parse(data);
}

/** Tao su kien moi o trang thai DRAFT (POST /api/v1/organizer/events). */
export async function createOrganizerEvent(
  payload: CreateEventRequest,
): Promise<{ id: string }> {
  const data = await apiClient<unknown>("/organizer/events", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return z.object({ id: z.string().uuid() }).parse(data);
}

/** Gui su kien ban nhap len quan tri vien duyet (POST /api/v1/organizer/events/:id/submit). */
export async function submitOrganizerEventForApproval(
  id: string,
): Promise<void> {
  const safeId = z.string().uuid().parse(id);
  await apiClient(`/organizer/events/${safeId}/submit`, {
    method: "POST",
  });
}

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const PresignResponseSchema = z.object({
  uploadUrl: z.string().url(),
  key: z.string().min(1),
  headers: z.record(z.string(), z.string()).optional(),
});

const ConfirmResponseSchema = z.object({
  publicUrl: z.string().url(),
});

/** Tai anh bia su kien len S3/MinIO qua presign -> PUT -> confirm. */
export async function uploadOrganizerEventImage(file: File): Promise<string> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error("Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.");
  }
  if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) {
    throw new Error("Dung lượng ảnh phải nhỏ hơn 5MB.");
  }

  const presign = PresignResponseSchema.parse(
    await apiClient<unknown>("/uploads/event-image/presign", {
      method: "POST",
      body: JSON.stringify({
        filename: file.name,
        contentType: file.type,
        sizeBytes: file.size,
      }),
    }),
  );

  const putRes = await fetch(presign.uploadUrl, {
    method: "PUT",
    headers: presign.headers ?? { "Content-Type": file.type },
    body: file,
  });
  if (!putRes.ok) {
    throw new Error("Tải ảnh lên kho lưu trữ thất bại. Vui lòng thử lại.");
  }

  const confirmed = ConfirmResponseSchema.parse(
    await apiClient<unknown>("/uploads/event-image/confirm", {
      method: "POST",
      body: JSON.stringify({ key: presign.key }),
    }),
  );
  return confirmed.publicUrl;
}
