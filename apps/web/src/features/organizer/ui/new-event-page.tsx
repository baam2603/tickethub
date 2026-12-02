"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ImagePlus,
} from "lucide-react";
import {
  DEFAULT_GATEWAY_FEE_RATE_BPS,
  DEFAULT_PLATFORM_FEE_RATE_BPS,
  RefundPolicyType,
  type EffectiveFeeRatesDto,
} from "@tickethub/shared";
import { SeatMap } from "@/features/event";
import {
  CURATED_LAYOUT_TEMPLATES,
  CURATED_VENUES,
  VENUE_SVG,
  type VenueMapKey,
} from "@/features/venue";
import {
  formatBpsPercent,
  formatNumberVi,
  formatVndCurrency,
} from "@/shared/lib/format-vi";
import { cn } from "@/shared/lib/utils";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { CustomSelect } from "@/shared/ui/custom-select";
import { DateTimePicker } from "@/shared/ui/date-picker";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import {
  createOrganizerEvent,
  fetchOrganizerEffectiveFeeRates,
  submitOrganizerEventForApproval,
  uploadOrganizerEventImage,
} from "../api/organizer-events-api";

interface TierRow {
  id: string;
  zoneId: string;
  name: string;
  price: number;
  capacity: number;
  maxCapacity: number;
  isSeated: boolean;
  enabled: boolean;
}

const DEFAULT_EXTRA_ZONE_MAX_CAPACITY = 500;
const STAGE_ZONE_IDS = new Set(["11448", "885"]);

interface SvgZoneMeta {
  zoneId: string;
  label: string;
  isSeated: boolean;
}

function formatSvgZoneLabel(rawText: string, zoneId: string): string {
  const cleaned = rawText.replace(/\s+/g, " ").trim();
  if (!cleaned) return `Khu ${zoneId}`;
  // Short alphanumeric section codes (e.g. "101", "107A", "S7", "C109", "144 A")
  if (/^[A-Z]?\d+[A-Z]?$/i.test(cleaned.replace(/\s+/g, ""))) {
    return `Khu ${cleaned}`;
  }
  return cleaned;
}

function extractSvgZones(mapKey: VenueMapKey): SvgZoneMeta[] {
  const markup = VENUE_SVG[mapKey]?.markup ?? "";
  const byZone = new Map<string, string[]>();
  const groupRe = /<g[^>]*data-zone="([^"]+)"[^>]*>([\s\S]*?)<\/g>/g;
  const textRe = /<text[^>]*>([\s\S]*?)<\/text>/g;

  let groupMatch: RegExpExecArray | null;
  while ((groupMatch = groupRe.exec(markup)) !== null) {
    const zid = groupMatch[1];
    const body = groupMatch[2] ?? "";
    if (!zid || STAGE_ZONE_IDS.has(zid)) continue;

    const existing = byZone.get(zid) ?? [];
    let textMatch: RegExpExecArray | null;
    textRe.lastIndex = 0;
    while ((textMatch = textRe.exec(body)) !== null) {
      const txt = (textMatch[1] ?? "")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (txt && !existing.includes(txt)) {
        existing.push(txt);
      }
    }
    byZone.set(zid, existing);
  }

  return Array.from(byZone.entries())
    .map(([zoneId, texts]) => {
      const raw = texts[0] ?? "";
      const label = formatSvgZoneLabel(raw, zoneId);
      const upper = raw.toUpperCase();
      const isSeated =
        !upper.includes("ĐỨNG") &&
        !upper.includes("STANDING") &&
        !upper.includes("FANZONE");
      return { zoneId, label, isSeated };
    })
    .sort((a, b) => a.label.localeCompare(b.label, "vi", { numeric: true }));
}

const STEPS = [
  { num: 1 as const, label: "Thông tin & Ảnh bìa" },
  { num: 2 as const, label: "Địa điểm & Sơ đồ" },
  { num: 3 as const, label: "Hạng vé & Gửi duyệt" },
];

const CATEGORY_OPTIONS = [
  { value: "Âm nhạc", label: "Âm nhạc & Hòa nhạc" },
  { value: "Thể thao", label: "Thể thao" },
  { value: "Sân khấu", label: "Sân khấu & Nghệ thuật" },
];

const REFUND_OPTIONS = [
  {
    value: RefundPolicyType.FLEXIBLE,
    label: "Linh hoạt (hoàn trước 3-7 ngày)",
  },
  {
    value: RefundPolicyType.STRICT,
    label: "Nghiêm ngặt (hoàn 50% trước 14 ngày)",
  },
  { value: RefundPolicyType.NO_REFUND, label: "Không hoàn tiền" },
];

function slugify(text: string): string {
  const base = text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${base || "su-kien"}-${suffix}`;
}

function toIsoDateTime(localDateTime: string): string {
  return new Date(`${localDateTime}:00+07:00`).toISOString();
}

function toLocalDateTimeInput(date: Date): string {
  const vnMs = date.getTime() + 7 * 60 * 60 * 1000;
  return new Date(vnMs).toISOString().slice(0, 16);
}

function suggestEndDateTime(startLocal: string): string {
  const startMs = new Date(`${startLocal}:00+07:00`).getTime();
  if (!Number.isFinite(startMs)) return "";
  return toLocalDateTimeInput(new Date(startMs + 2 * 60 * 60 * 1000));
}

function tiersFromLayout(mapKey: VenueMapKey): TierRow[] {
  const templateZones = CURATED_LAYOUT_TEMPLATES[mapKey]?.defaultZones ?? [];
  const templateByZoneId = new Map(templateZones.map((z) => [z.zoneId, z]));
  const svgZones = extractSvgZones(mapKey);

  const enabledRows: TierRow[] = [];
  const disabledRows: TierRow[] = [];

  for (const sz of svgZones) {
    const tpl = templateByZoneId.get(sz.zoneId);
    const maxCap = tpl?.capacity ?? DEFAULT_EXTRA_ZONE_MAX_CAPACITY;
    const row: TierRow = {
      id: `${mapKey}-${sz.zoneId}`,
      zoneId: sz.zoneId,
      name: sz.label,
      price: tpl?.price ?? 500000,
      capacity: maxCap,
      maxCapacity: maxCap,
      isSeated: sz.isSeated,
      enabled: Boolean(tpl),
    };
    if (row.enabled) {
      enabledRows.push(row);
    } else {
      disabledRows.push(row);
    }
  }

  // Fallback if template zoneIds did not overlap SVG zones: enable the first zone
  if (enabledRows.length === 0 && disabledRows.length > 0) {
    disabledRows[0]!.enabled = true;
    enabledRows.push(disabledRows.shift()!);
  }

  return [...enabledRows, ...disabledRows];
}

function validateStep1Fields(params: {
  title: string;
  description: string;
  startDateTime: string;
  endDateTime: string;
}): Record<string, string> {
  const nowMs = Date.now();
  const next: Record<string, string> = {};
  const cleanTitle = params.title.trim();
  if (cleanTitle.length < 3) {
    next.title = "Tên sự kiện cần tối thiểu 3 ký tự.";
  } else if (cleanTitle.length > 255) {
    next.title = "Tên sự kiện tối đa 255 ký tự.";
  }
  if (params.description.trim().length > 2000) {
    next.description = "Mô tả tối đa 2000 ký tự.";
  }
  if (!params.startDateTime) {
    next.start = "Vui lòng chọn ngày và giờ bắt đầu.";
  }
  if (!params.endDateTime) {
    next.end = "Vui lòng chọn ngày và giờ kết thúc.";
  }
  if (params.startDateTime) {
    const startMs = new Date(toIsoDateTime(params.startDateTime)).getTime();
    if (!Number.isFinite(startMs)) {
      next.start = "Ngày giờ bắt đầu không hợp lệ.";
    } else if (startMs <= nowMs) {
      next.start = "Thời gian bắt đầu phải ở tương lai.";
    } else if (params.endDateTime) {
      const endMs = new Date(toIsoDateTime(params.endDateTime)).getTime();
      const durationMin = (endMs - startMs) / 60_000;
      if (!Number.isFinite(endMs) || endMs <= startMs) {
        next.end = "Thời gian kết thúc phải sau thời gian bắt đầu.";
      } else if (durationMin < 30) {
        next.end = "Thời lượng sự kiện phải tối thiểu 30 phút.";
      } else if (durationMin > 14 * 24 * 60) {
        next.end = "Thời lượng sự kiện tối đa 14 ngày.";
      }
    }
  }
  return next;
}

function validateTierRows(tiers: TierRow[]): string | null {
  const active = tiers.filter((t) => t.enabled);
  if (active.length === 0) {
    return "Cần bật mở bán ít nhất 1 khu vực trên sơ đồ.";
  }
  const seen = new Set<string>();
  for (const t of active) {
    const name = t.name.trim();
    if (!name) return `Tên hạng vé của Khu ${t.zoneId} không được để trống.`;
    const key = name.toLowerCase();
    if (seen.has(key)) return `Hạng vé "${name}" bị trùng tên.`;
    seen.add(key);
    if (!Number.isFinite(t.price) || t.price < 0 || t.price > 100_000_000) {
      return `Đơn giá của "${name}" phải từ 0đ đến 100.000.000đ.`;
    }
    if (!Number.isInteger(t.capacity) || t.capacity < 1) {
      return `Số lượng vé của "${name}" phải tối thiểu 1.`;
    }
    if (t.capacity > t.maxCapacity) {
      return `Số lượng vé của "${name}" không được vượt quá sức chứa tối đa ${formatNumberVi(t.maxCapacity)} của khu vực.`;
    }
  }
  return null;
}

export function CreateEventWizardPage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const minDateTimeStr = useMemo(() => toLocalDateTimeInput(new Date()), []);

  const defaultVenue = CURATED_VENUES[0]!;
  const defaultLayout = defaultVenue.layouts[0]!.mapKey;

  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1: Basic Info & Thumbnail
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Âm nhạc");
  const [refundPolicyType, setRefundPolicyType] = useState<RefundPolicyType>(
    RefundPolicyType.FLEXIBLE,
  );
  const [description, setDescription] = useState("");
  const [bannerUrl, setBannerUrl] = useState("");
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [startDateTime, setStartDateTime] = useState("");
  const [endDateTime, setEndDateTime] = useState("");

  // Step 2: Venue & Map
  const [venueId, setVenueId] = useState(defaultVenue.id);
  const [layoutKey, setLayoutKey] = useState<VenueMapKey>(defaultLayout);

  // Step 3: Ticket Tiers & Map Selection
  const [tiers, setTiers] = useState<TierRow[]>(() =>
    tiersFromLayout(defaultLayout),
  );
  const [selectedTierId, setSelectedTierId] = useState<string | null>(
    () => tiersFromLayout(defaultLayout)[0]?.id ?? null,
  );
  const [hoveredZoneId, setHoveredZoneId] = useState<string | null>(null);
  const [zoneFilter, setZoneFilter] = useState<"ALL" | "ENABLED">("ALL");
  const [zoneQuery, setZoneQuery] = useState("");
  const tierSeqRef = useRef(1);

  const [submittingMode, setSubmittingMode] = useState<
    null | "DRAFT" | "SUBMIT"
  >(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [feeRates, setFeeRates] = useState<EffectiveFeeRatesDto>({
    platformFeeRateBps: DEFAULT_PLATFORM_FEE_RATE_BPS,
    gatewayFeeRateBps: DEFAULT_GATEWAY_FEE_RATE_BPS,
    source: "PLATFORM_DEFAULT",
    defaultPlatformFeeRateBps: DEFAULT_PLATFORM_FEE_RATE_BPS,
    defaultGatewayFeeRateBps: DEFAULT_GATEWAY_FEE_RATE_BPS,
  });
  const [feeDetailsOpen, setFeeDetailsOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetchOrganizerEffectiveFeeRates(controller.signal)
      .then((rates) => setFeeRates(rates))
      .catch(() => {
        // Giu muc phi mac dinh neu nguoi dung chua dang nhap hoac dang tai.
      });
    return () => controller.abort();
  }, []);

  const venue = useMemo(
    () => CURATED_VENUES.find((v) => v.id === venueId) ?? defaultVenue,
    [venueId, defaultVenue],
  );

  const venueOptions = useMemo(
    () =>
      CURATED_VENUES.map((v) => ({
        value: v.id,
        label: `${v.name} (${v.city})`,
      })),
    [],
  );

  const layoutOptions = useMemo(
    () =>
      venue.layouts.map((l) => ({
        value: l.mapKey,
        label: l.name,
      })),
    [venue],
  );

  const mapData = VENUE_SVG[layoutKey];
  const mapSvgHtml = useMemo(
    () => (mapData ? { __html: mapData.markup } : undefined),
    [mapData],
  );

  const tierRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const activeTiers = useMemo(() => tiers.filter((t) => t.enabled), [tiers]);

  const visibleTiers = useMemo(() => {
    const q = zoneQuery.trim().toLowerCase();
    return tiers.filter((t) => {
      if (zoneFilter === "ENABLED" && !t.enabled) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.zoneId.toLowerCase().includes(q) ||
        `khu ${t.zoneId}`.toLowerCase().includes(q)
      );
    });
  }, [tiers, zoneFilter, zoneQuery]);

  const selectedTier = useMemo(
    () => tiers.find((t) => t.id === selectedTierId) ?? tiers[0] ?? null,
    [tiers, selectedTierId],
  );

  const zoneInfoMap = useMemo(() => {
    const map: Record<
      string,
      { name: string; minPrice: number; count: number }
    > = {};
    for (const t of tiers) {
      if (!t.enabled) continue;
      map[t.zoneId] = {
        name: t.name.trim() || `Khu ${t.zoneId}`,
        minPrice: t.price,
        count: Math.max(1, t.capacity),
      };
    }
    return map;
  }, [tiers]);

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setUploadError(null);
    setUploadingImage(true);
    try {
      const publicUrl = await uploadOrganizerEventImage(file);
      setBannerUrl(publicUrl);
    } catch (err: unknown) {
      setUploadError(
        err instanceof Error
          ? err.message
          : "Không thể tải ảnh lên lúc này. Vui lòng thử lại.",
      );
    } finally {
      setUploadingImage(false);
    }
  };

  const handleVenueChange = (nextVenueId: string) => {
    setVenueId(nextVenueId);
    const nextVenue =
      CURATED_VENUES.find((v) => v.id === nextVenueId) ?? defaultVenue;
    const nextLayout = nextVenue.layouts[0]!.mapKey;
    const nextTiers = tiersFromLayout(nextLayout);
    setLayoutKey(nextLayout);
    setTiers(nextTiers);
    setSelectedTierId(nextTiers[0]?.id ?? null);
    setHoveredZoneId(null);
    setZoneFilter("ALL");
    setZoneQuery("");
  };

  const handleLayoutChange = (nextKey: string) => {
    const key = nextKey as VenueMapKey;
    const nextTiers = tiersFromLayout(key);
    setLayoutKey(key);
    setTiers(nextTiers);
    setSelectedTierId(nextTiers[0]?.id ?? null);
    setHoveredZoneId(null);
    setZoneFilter("ALL");
    setZoneQuery("");
  };

  const updateTier = (id: string, patch: Partial<TierRow>) => {
    setTiers((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  };

  const toggleTierEnabled = (id: string) => {
    setTiers((prev) => {
      const target = prev.find((t) => t.id === id);
      if (!target) return prev;
      const enabledCount = prev.filter((t) => t.enabled).length;
      if (target.enabled && enabledCount <= 1) return prev;
      return prev.map((t) =>
        t.id === id ? { ...t, enabled: !target.enabled } : t,
      );
    });
  };

  const handleSelectMapZone = (zid: string | null) => {
    if (!zid) {
      setSelectedTierId(null);
      return;
    }
    const existing = tiers.find((t) => t.zoneId === zid);
    if (existing) {
      if (!existing.enabled && zoneFilter === "ENABLED") {
        setZoneFilter("ALL");
      }
      setZoneQuery("");
      setSelectedTierId(existing.id);
      requestAnimationFrame(() => {
        tierRowRefs.current
          .get(existing.id)
          ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
      return;
    }
    const templateZone = CURATED_LAYOUT_TEMPLATES[layoutKey]?.defaultZones.find(
      (z) => z.zoneId === zid,
    );
    const maxCap = templateZone?.capacity ?? DEFAULT_EXTRA_ZONE_MAX_CAPACITY;
    const seq = tierSeqRef.current++;
    const newId = `zone-${zid}-${seq}`;
    setTiers((prev) => [
      ...prev,
      {
        id: newId,
        zoneId: zid,
        name: templateZone?.name ?? `Khu ${zid}`,
        price: templateZone?.price ?? 500000,
        capacity: maxCap,
        maxCapacity: maxCap,
        isSeated: templateZone?.isSeated ?? true,
        enabled: true,
      },
    ]);
    setSelectedTierId(newId);
    requestAnimationFrame(() => {
      tierRowRefs.current
        .get(newId)
        ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  };

  const totalCapacity = useMemo(
    () => activeTiers.reduce((sum, t) => sum + Math.max(0, t.capacity), 0),
    [activeTiers],
  );
  const totalRevenue = useMemo(
    () =>
      activeTiers.reduce(
        (sum, t) => sum + Math.max(0, t.capacity) * Math.max(0, t.price),
        0,
      ),
    [activeTiers],
  );
  const estimatedPlatformFee = Math.round(
    (totalRevenue * feeRates.platformFeeRateBps) / 10000,
  );
  const estimatedGatewayFee = Math.round(
    (totalRevenue * feeRates.gatewayFeeRateBps) / 10000,
  );
  const estimatedNetRevenue = Math.max(
    0,
    totalRevenue - estimatedPlatformFee - estimatedGatewayFee,
  );

  const goToStep = (next: 1 | 2 | 3) => {
    setErrorMessage(null);
    if (next > 1) {
      const errs = validateStep1Fields({
        title,
        description,
        startDateTime,
        endDateTime,
      });
      setFieldErrors(errs);
      if (Object.keys(errs).length > 0) {
        return;
      }
    }
    setStep(next);
  };

  const handleSave = async (mode: "DRAFT" | "SUBMIT") => {
    setErrorMessage(null);
    const step1Errs = validateStep1Fields({
      title,
      description,
      startDateTime,
      endDateTime,
    });
    setFieldErrors(step1Errs);
    if (Object.keys(step1Errs).length > 0) {
      setStep(1);
      return;
    }

    const tierErr = validateTierRows(tiers);
    if (tierErr) {
      setErrorMessage(tierErr);
      return;
    }
    const validTiers = activeTiers;

    const cleanTitle = title.trim();
    const startIso = toIsoDateTime(startDateTime);
    const endIso = toIsoDateTime(endDateTime);
    const cleanDescription =
      description.trim().length >= 10
        ? description.trim()
        : `${cleanTitle} tổ chức tại ${venue.name}, ${venue.city}.`;
    const cleanBanner = /^https?:\/\//i.test(bannerUrl.trim())
      ? bannerUrl.trim()
      : "https://tickethub.vn/images/events/vn/ha-anh-tuan.jpg";

    const gateOpeningIso = new Date(
      new Date(startIso).getTime() - 2 * 60 * 60 * 1000,
    ).toISOString();
    const saleStartIso = new Date().toISOString();

    setSubmittingMode(mode);
    try {
      const created = await createOrganizerEvent({
        title: cleanTitle,
        slug: slugify(cleanTitle),
        description: cleanDescription,
        category,
        bannerUrl: cleanBanner,
        venueName: venue.name,
        venueAddress: venue.address,
        city: venue.city,
        mapKey: layoutKey,
        startTime: startIso,
        endTime: endIso,
        gateOpeningTime: gateOpeningIso,
        refundPolicyType,
        refundPolicyRules: [],
        ticketTypes: validTiers.map((t, index) => ({
          name: t.name.trim(),
          price: Math.round(t.price),
          capacity: Math.round(t.capacity),
          isSeated: t.isSeated,
          mapZone: t.zoneId,
          saleStartTime: saleStartIso,
          saleEndTime: startIso,
          maxPerOrder: 6,
          sortOrder: index + 1,
        })),
      });

      if (mode === "SUBMIT") {
        await submitOrganizerEventForApproval(created.id);
      }

      router.push("/organizer/events");
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Không thể lưu sự kiện lúc này. Vui lòng thử lại.",
      );
    } finally {
      setSubmittingMode(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4 px-4 py-6 sm:px-6">
      {/* Top title + Back */}
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-[28px] font-semibold tracking-tight text-foreground">
          Tạo sự kiện
        </h1>
        <Link
          href="/organizer/events"
          className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-[15px] leading-[normal] font-semibold text-foreground/80 transition-colors hover:bg-fill hover:text-foreground motion-reduce:transition-none"
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
          <span>Danh sách</span>
        </Link>
      </div>

      {/* Compact 3-Step Pill Bar */}
      <nav
        aria-label="Các bước tạo sự kiện"
        className="grid grid-cols-3 gap-1.5 rounded-3xl bg-background p-1.5 shadow-sheet sm:rounded-full"
      >
        {STEPS.map((s) => {
          const isCurrent = step === s.num;
          const isDone = step > s.num;
          return (
            <button
              key={s.num}
              type="button"
              onClick={() => goToStep(s.num)}
              className={cn(
                "flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-2xl px-3 text-[13px] font-semibold transition-colors sm:rounded-full sm:text-[15px] motion-reduce:transition-none",
                isCurrent
                  ? "bg-foreground text-background"
                  : isDone
                    ? "bg-accent text-primary hover:bg-accent/80"
                    : "text-foreground/75 hover:bg-muted",
              )}
            >
              <span
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-full text-[13px]",
                  isCurrent
                    ? "bg-background/20 text-background"
                    : isDone
                      ? "bg-primary text-primary-foreground"
                      : "bg-fill text-foreground",
                )}
              >
                {isDone ? (
                  <Check className="size-3.5" aria-hidden="true" />
                ) : (
                  s.num
                )}
              </span>
              <span className="truncate">{s.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Main Step Card */}
      <div className="space-y-6 rounded-3xl bg-background p-5 shadow-sheet sm:p-6">
        {/* STEP 1: Info + Thumbnail Upload */}
        {step === 1 && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-7">
              <div className="space-y-1.5">
                <Label
                  htmlFor="event-title"
                  className="text-[13px] font-semibold text-foreground"
                >
                  Tên sự kiện
                </Label>
                <Input
                  id="event-title"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (fieldErrors.title) {
                      setFieldErrors((prev) => ({ ...prev, title: "" }));
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.title)}
                  placeholder="Ví dụ: Đêm nhạc mùa thu 2027"
                />
                {fieldErrors.title && (
                  <p
                    role="alert"
                    className="text-[13px] font-semibold text-destructive"
                  >
                    {fieldErrors.title}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <span className="block text-[13px] font-semibold text-foreground">
                    Thể loại
                  </span>
                  <CustomSelect
                    value={category}
                    onChange={setCategory}
                    options={CATEGORY_OPTIONS}
                    ariaLabel="Thể loại sự kiện"
                    className="w-full"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="block text-[13px] font-semibold text-foreground">
                    Chính sách hoàn vé
                  </span>
                  <CustomSelect
                    value={refundPolicyType}
                    onChange={(val) =>
                      setRefundPolicyType(val as RefundPolicyType)
                    }
                    options={REFUND_OPTIONS}
                    ariaLabel="Chính sách hoàn vé"
                    className="w-full"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="event-desc"
                  className="text-[13px] font-semibold text-foreground"
                >
                  Mô tả ngắn
                </Label>
                <Input
                  id="event-desc"
                  value={description}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    if (fieldErrors.description) {
                      setFieldErrors((prev) => ({ ...prev, description: "" }));
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.description)}
                  placeholder="Nghệ sĩ, nội dung chính của sự kiện..."
                />
                {fieldErrors.description && (
                  <p
                    role="alert"
                    className="text-[13px] font-semibold text-destructive"
                  >
                    {fieldErrors.description}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label
                    htmlFor="event-start-dt"
                    className="text-[13px] font-semibold text-foreground"
                  >
                    Thời gian bắt đầu
                  </Label>
                  <DateTimePicker
                    id="event-start-dt"
                    value={startDateTime}
                    minDate={minDateTimeStr.slice(0, 10)}
                    ariaLabel="Thời gian bắt đầu"
                    placeholder="Chọn ngày và giờ"
                    invalid={Boolean(fieldErrors.start)}
                    onChange={(val) => {
                      setStartDateTime(val);
                      if (val && (!endDateTime || endDateTime <= val)) {
                        setEndDateTime(suggestEndDateTime(val));
                      }
                      if (fieldErrors.start) {
                        setFieldErrors((prev) => ({ ...prev, start: "" }));
                      }
                    }}
                  />
                  {fieldErrors.start && (
                    <p
                      role="alert"
                      className="text-[13px] font-semibold text-destructive"
                    >
                      {fieldErrors.start}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label
                    htmlFor="event-end-dt"
                    className="text-[13px] font-semibold text-foreground"
                  >
                    Thời gian kết thúc
                  </Label>
                  <DateTimePicker
                    id="event-end-dt"
                    value={endDateTime}
                    minDate={
                      startDateTime.slice(0, 10) || minDateTimeStr.slice(0, 10)
                    }
                    ariaLabel="Thời gian kết thúc"
                    placeholder="Chọn ngày và giờ"
                    invalid={Boolean(fieldErrors.end)}
                    onChange={(val) => {
                      setEndDateTime(val);
                      if (fieldErrors.end) {
                        setFieldErrors((prev) => ({ ...prev, end: "" }));
                      }
                    }}
                  />
                  {fieldErrors.end && (
                    <p
                      role="alert"
                      className="text-[13px] font-semibold text-destructive"
                    >
                      {fieldErrors.end}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Thumbnail Upload Column */}
            <div className="space-y-3 lg:col-span-5">
              <span className="block text-[13px] font-semibold text-foreground">
                Ảnh bìa sự kiện
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  void handleFileSelected(file);
                }}
              />

              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleFileSelected(e.dataTransfer.files?.[0]);
                }}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className="group relative flex aspect-[5/4] w-full cursor-pointer flex-col items-center justify-center overflow-hidden rounded-2xl border border-dashed border-control-border bg-muted transition-colors hover:bg-fill/70 motion-reduce:transition-none"
              >
                {bannerUrl ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={bannerUrl}
                      alt="Ảnh bìa sự kiện"
                      className="size-full object-cover"
                    />
                    <span className="absolute right-3 bottom-3 rounded-full bg-surface-dark/80 px-3.5 py-1.5 text-[13px] font-semibold text-background">
                      {uploadingImage ? "Đang tải..." : "Đổi ảnh"}
                    </span>
                  </>
                ) : (
                  <div className="space-y-2 p-6 text-center">
                    <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-background text-primary shadow-sm">
                      <ImagePlus className="size-5" aria-hidden="true" />
                    </div>
                    <p className="text-[15px] font-semibold text-foreground">
                      {uploadingImage
                        ? "Đang tải ảnh lên..."
                        : "Chọn hoặc kéo ảnh vào đây"}
                    </p>
                    <p className="text-[13px] text-muted-foreground">
                      JPG, PNG hoặc WebP · Tối đa 5MB
                    </p>
                  </div>
                )}
              </div>

              {uploadError && (
                <p
                  role="alert"
                  className="text-[13px] font-semibold text-destructive"
                >
                  {uploadError}
                </p>
              )}
            </div>
          </div>
        )}

        {/* STEP 2: Venue & Always-Visible Map */}
        {step === 2 && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <span className="block text-[13px] font-semibold text-foreground">
                  Địa điểm tổ chức
                </span>
                <CustomSelect
                  value={venue.id}
                  onChange={handleVenueChange}
                  options={venueOptions}
                  ariaLabel="Địa điểm tổ chức"
                  className="w-full"
                />
              </div>

              <div className="space-y-1.5">
                <span className="block text-[13px] font-semibold text-foreground">
                  Sơ đồ khán đài
                </span>
                <CustomSelect
                  value={layoutKey}
                  onChange={handleLayoutChange}
                  options={layoutOptions}
                  ariaLabel="Sơ đồ khán đài"
                  className="w-full"
                />
              </div>
            </div>

            {mapData && mapSvgHtml && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-foreground/75">
                  <span className="font-semibold text-foreground">
                    {venue.name} · {venue.address}
                  </span>
                  <span>
                    {tiers.length} khu vực mặc định ·{" "}
                    {formatNumberVi(totalCapacity)} chỗ
                  </span>
                </div>
                <div className="event-zone-map overflow-hidden rounded-2xl bg-checkout-page p-5">
                  <svg
                    viewBox={mapData.viewBox}
                    className="mx-auto max-h-[380px] w-full"
                    preserveAspectRatio="xMidYMid meet"
                    dangerouslySetInnerHTML={mapSvgHtml}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* STEP 3: Calm Split Map + Clean Zone List + Full-Width Editor Bar */}
        {step === 3 && (
          <div className="space-y-4">
            {/* 2-Column Map + Clean Single-Line Zone List */}
            <div className="grid grid-cols-1 overflow-hidden rounded-2xl border border-control-border bg-background lg:grid-cols-12">
              {/* Left: Pure Interactive SeatMap */}
              <div className="h-[360px] bg-checkout-page lg:col-span-7 lg:h-[440px]">
                <SeatMap
                  mapKey={layoutKey}
                  activeZoneId={selectedTier?.zoneId ?? null}
                  hoveredZoneId={hoveredZoneId}
                  zoneInfoMap={zoneInfoMap}
                  allowUnconfiguredZones
                  onSelectZone={handleSelectMapZone}
                  onHoverZone={setHoveredZoneId}
                />
              </div>

              {/* Right: Ultra-Clean Single-Line Zone List */}
              <div className="flex flex-col border-t border-control-border bg-background lg:col-span-5 lg:h-[440px] lg:border-t-0 lg:border-l">
                <div className="border-b border-control-border bg-muted px-4 pt-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-4">
                      <button
                        type="button"
                        onClick={() => setZoneFilter("ALL")}
                        className={cn(
                          "cursor-pointer border-b-2 pb-2.5 text-[13px] font-semibold transition-colors motion-reduce:transition-none",
                          zoneFilter === "ALL"
                            ? "border-foreground text-foreground"
                            : "border-transparent text-foreground/65 hover:text-foreground",
                        )}
                      >
                        Tất cả ({tiers.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setZoneFilter("ENABLED")}
                        className={cn(
                          "cursor-pointer border-b-2 pb-2.5 text-[13px] font-semibold transition-colors motion-reduce:transition-none",
                          zoneFilter === "ENABLED"
                            ? "border-foreground text-foreground"
                            : "border-transparent text-foreground/65 hover:text-foreground",
                        )}
                      >
                        Đang bán ({activeTiers.length})
                      </button>
                    </div>
                    <span className="pb-2.5 text-[13px] font-semibold text-foreground/70">
                      Đơn giá
                    </span>
                  </div>

                  {tiers.length > 10 && (
                    <div className="pb-2.5">
                      <Input
                        value={zoneQuery}
                        onChange={(e) => setZoneQuery(e.target.value)}
                        placeholder="Tìm mã khu..."
                        aria-label="Tìm khu vực trên sơ đồ"
                        className="h-9 border-foreground/25 bg-background text-[13px] text-foreground placeholder:text-foreground/55 hover:border-foreground"
                      />
                    </div>
                  )}
                </div>

                <div className="flex-1 divide-y divide-checkout-border overflow-y-auto">
                  {visibleTiers.map((tier) => {
                    const isSelected = selectedTier?.id === tier.id;
                    return (
                      <div
                        key={tier.id}
                        ref={(el) => {
                          if (el) {
                            tierRowRefs.current.set(tier.id, el);
                          } else {
                            tierRowRefs.current.delete(tier.id);
                          }
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedTierId(tier.id)}
                          onMouseEnter={() => setHoveredZoneId(tier.zoneId)}
                          onMouseLeave={() => setHoveredZoneId(null)}
                          className={cn(
                            "flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors motion-reduce:transition-none",
                            isSelected
                              ? "border-l-4 border-l-primary bg-accent/70 pl-3"
                              : "hover:bg-muted/70",
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className={cn(
                                "size-2.5 shrink-0 rounded-full",
                                tier.enabled
                                  ? "bg-primary"
                                  : "bg-foreground/25",
                              )}
                              aria-hidden="true"
                            />
                            <span
                              className={cn(
                                "truncate text-[15px]",
                                tier.enabled
                                  ? "font-semibold text-foreground"
                                  : "text-foreground/70",
                              )}
                            >
                              {tier.name || `Khu ${tier.zoneId}`}
                            </span>
                          </div>
                          <span
                            className={cn(
                              "shrink-0 text-[13px] font-semibold tabular-nums",
                              tier.enabled
                                ? isSelected
                                  ? "text-primary"
                                  : "text-foreground"
                                : "text-foreground/50",
                            )}
                          >
                            {tier.enabled
                              ? formatVndCurrency(tier.price)
                              : "Tắt"}
                          </span>
                        </button>
                      </div>
                    );
                  })}

                  {visibleTiers.length === 0 && (
                    <div className="px-4 py-8 text-center text-[13px] font-semibold text-foreground/70">
                      Không tìm thấy khu vực phù hợp.
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Full-Width Single-Row Zone Editor */}
            {selectedTier && (
              <div className="space-y-3 rounded-2xl border border-control-border bg-muted/65 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[15px] font-semibold text-foreground">
                      {selectedTier.name || `Khu ${selectedTier.zoneId}`}
                    </span>
                    <span className="rounded-full border border-foreground/25 bg-background px-2.5 py-0.5 text-[13px] font-semibold text-foreground">
                      {selectedTier.isSeated ? "Ghế ngồi" : "Vé đứng"}
                    </span>
                  </div>

                  <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] font-semibold text-foreground">
                    <span>
                      {selectedTier.enabled ? "Đang mở bán" : "Chưa mở bán"}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={selectedTier.enabled}
                      aria-label={`Bật hoặc tắt mở bán ${selectedTier.name}`}
                      disabled={selectedTier.enabled && activeTiers.length <= 1}
                      onClick={() => toggleTierEnabled(selectedTier.id)}
                      className={cn(
                        "relative inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none",
                        selectedTier.enabled
                          ? "bg-primary"
                          : "bg-foreground/30",
                      )}
                    >
                      <span
                        className={cn(
                          "inline-block size-4 rounded-full bg-background shadow-sm transition-transform motion-reduce:transition-none",
                          selectedTier.enabled
                            ? "translate-x-5"
                            : "translate-x-1",
                        )}
                      />
                    </button>
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="space-y-1 sm:col-span-5">
                    <Label
                      htmlFor="zone-edit-name"
                      className="text-[13px] font-semibold text-foreground"
                    >
                      Tên hạng vé
                    </Label>
                    <Input
                      id="zone-edit-name"
                      disabled={!selectedTier.enabled}
                      value={selectedTier.name}
                      onChange={(e) =>
                        updateTier(selectedTier.id, { name: e.target.value })
                      }
                      placeholder={`Khu ${selectedTier.zoneId}`}
                      className="border-foreground/35 bg-background text-foreground hover:border-foreground disabled:opacity-55"
                    />
                  </div>

                  <div className="space-y-1 sm:col-span-4">
                    <Label
                      htmlFor="zone-edit-price"
                      className="text-[13px] font-semibold text-foreground"
                    >
                      Đơn giá (VNĐ)
                    </Label>
                    <Input
                      id="zone-edit-price"
                      type="number"
                      min={0}
                      step={50000}
                      disabled={!selectedTier.enabled}
                      value={selectedTier.price}
                      onChange={(e) =>
                        updateTier(selectedTier.id, {
                          price: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="border-foreground/35 bg-background text-foreground tabular-nums hover:border-foreground disabled:opacity-55"
                    />
                  </div>

                  <div className="space-y-1 sm:col-span-3">
                    <div className="flex items-center justify-between gap-1">
                      <Label
                        htmlFor="zone-edit-cap"
                        className="text-[13px] font-semibold text-foreground"
                      >
                        Số vé
                      </Label>
                      <button
                        type="button"
                        disabled={
                          !selectedTier.enabled ||
                          selectedTier.capacity === selectedTier.maxCapacity
                        }
                        onClick={() =>
                          updateTier(selectedTier.id, {
                            capacity: selectedTier.maxCapacity,
                          })
                        }
                        className="cursor-pointer text-[13px] font-semibold text-foreground/75 tabular-nums hover:text-primary disabled:cursor-default disabled:hover:text-foreground/75"
                      >
                        / {formatNumberVi(selectedTier.maxCapacity)}
                      </button>
                    </div>
                    <Input
                      id="zone-edit-cap"
                      type="number"
                      min={1}
                      max={selectedTier.maxCapacity}
                      disabled={!selectedTier.enabled}
                      value={selectedTier.capacity}
                      onChange={(e) => {
                        const raw = Number(e.target.value) || 1;
                        updateTier(selectedTier.id, {
                          capacity: Math.min(
                            selectedTier.maxCapacity,
                            Math.max(1, raw),
                          ),
                        });
                      }}
                      className="border-foreground/35 bg-background text-foreground tabular-nums hover:border-foreground disabled:opacity-55"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Clean 1-Line Totals */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[15px] text-foreground/85">
              <span>
                Đang mở bán{" "}
                <strong className="font-semibold text-foreground tabular-nums">
                  {activeTiers.length}/{tiers.length} khu
                </strong>{" "}
                ·{" "}
                <strong className="font-semibold text-foreground tabular-nums">
                  {formatNumberVi(totalCapacity)} vé
                </strong>
              </span>
              <span>
                Doanh thu tối đa:{" "}
                <strong className="font-semibold text-primary tabular-nums">
                  {formatVndCurrency(totalRevenue)}
                </strong>
              </span>
            </div>

            {/* Dự toán thực nhận sau phí (thu gọn, bấm để xem chi tiết) */}
            <div
              aria-label="Dự toán phí và doanh thu thực nhận"
              className="space-y-3 rounded-2xl border border-border bg-muted p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-semibold text-muted-foreground">
                    Thực nhận dự kiến:
                  </span>
                  <strong className="text-[17px] font-semibold text-success tabular-nums">
                    {formatVndCurrency(estimatedNetRevenue)}
                  </strong>
                  <Badge
                    variant={
                      feeRates.platformFeeRateBps === 0 ? "success" : "neutral"
                    }
                    className={cn(
                      feeRates.platformFeeRateBps > 0 &&
                        feeRates.source === "ORGANIZER_CUSTOM" &&
                        "bg-accent text-accent-foreground",
                    )}
                  >
                    {feeRates.platformFeeRateBps === 0
                      ? "Miễn phí nền tảng"
                      : feeRates.source === "ORGANIZER_CUSTOM"
                        ? `Ưu đãi riêng ${formatBpsPercent(feeRates.platformFeeRateBps)} + ${formatBpsPercent(feeRates.gatewayFeeRateBps)} VNPay`
                        : `Phí ${formatBpsPercent(feeRates.platformFeeRateBps)} + ${formatBpsPercent(feeRates.gatewayFeeRateBps)} VNPay`}
                  </Badge>
                </div>

                <button
                  type="button"
                  aria-expanded={feeDetailsOpen}
                  onClick={() => setFeeDetailsOpen((prev) => !prev)}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full bg-background px-4 text-[13px] font-semibold text-foreground shadow-sm transition-colors hover:bg-fill motion-reduce:transition-none"
                >
                  <span>{feeDetailsOpen ? "Thu gọn" : "Chi tiết phí"}</span>
                  <ChevronDown
                    aria-hidden="true"
                    className={cn(
                      "size-4 transition-transform duration-150 motion-reduce:transition-none",
                      feeDetailsOpen && "rotate-180",
                    )}
                  />
                </button>
              </div>

              {feeDetailsOpen && (
                <div className="space-y-2 border-t border-border pt-3 text-[15px]">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-muted-foreground">
                      Doanh thu bán vé tối đa
                    </span>
                    <strong className="font-semibold tabular-nums text-foreground">
                      {formatVndCurrency(totalRevenue)}
                    </strong>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-muted-foreground">
                      Phí nền tảng TicketHub (
                      {formatBpsPercent(feeRates.platformFeeRateBps)})
                    </span>
                    <strong className="font-semibold tabular-nums text-foreground">
                      - {formatVndCurrency(estimatedPlatformFee)}
                    </strong>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-muted-foreground">
                      Phí cổng thanh toán VNPay (
                      {formatBpsPercent(feeRates.gatewayFeeRateBps)})
                    </span>
                    <strong className="font-semibold tabular-nums text-foreground">
                      - {formatVndCurrency(estimatedGatewayFee)}
                    </strong>
                  </div>
                  <p className="pt-1 text-[13px] text-muted-foreground">
                    Mức phí được cố định cho sự kiện này tại thời điểm tạo mới
                    và khấu trừ khi đối soát quyết toán.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl border border-destructive/30 bg-destructive/10 p-3.5 text-[13px] font-semibold text-destructive"
          >
            <AlertCircle
              className="mt-0.5 size-4 shrink-0"
              aria-hidden="true"
            />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Step Navigation / Submit Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-checkout-border pt-5">
          <div>
            {step > 1 && (
              <Button
                type="button"
                variant="secondary"
                disabled={submittingMode !== null}
                onClick={() => goToStep((step - 1) as 1 | 2)}
                className="gap-1.5"
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
                <span>Quay lại</span>
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {step < 3 ? (
              <Button
                type="button"
                onClick={() => goToStep((step + 1) as 2 | 3)}
                className="gap-1.5"
              >
                <span>Tiếp tục</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={submittingMode !== null}
                  onClick={() => void handleSave("DRAFT")}
                >
                  {submittingMode === "DRAFT" ? "Đang lưu..." : "Lưu bản nháp"}
                </Button>
                <Button
                  type="button"
                  disabled={submittingMode !== null}
                  onClick={() => void handleSave("SUBMIT")}
                >
                  {submittingMode === "SUBMIT"
                    ? "Đang gửi duyệt..."
                    : "Tạo & Gửi duyệt"}
                </Button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
