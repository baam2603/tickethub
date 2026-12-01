"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  PromotionPlacement,
  PromotionStatus,
  type PromotionCampaign,
  type PromotionDurationDays,
} from "@tickethub/shared";
import { Sparkles, TrendingUp } from "lucide-react";
import {
  formatDateTimeVi,
  formatNumberVi,
  formatVnd,
} from "@/shared/lib/format-vi";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import { cn } from "@/shared/lib/utils";
import {
  boostEventPromotion,
  createEventPromotion,
  fetchOrganizerPromotions,
  fetchPromotionQuote,
} from "../api/event-promotions";
import type { OrganizerEventItem } from "../domain/organizer.types";

const PLACEMENTS: {
  id: PromotionPlacement;
  title: string;
  hint: string;
}[] = [
  {
    id: PromotionPlacement.SPOTLIGHT_HERO,
    title: "Spotlight đầu trang",
    hint: "Tối đa 2/5 slide lớn đầu trang chủ",
  },
  {
    id: PromotionPlacement.HOMEPAGE_FEATURED,
    title: "Nổi bật trang đầu",
    hint: "Tối đa 2/4 thẻ đầu mục Thịnh hành",
  },
];

const DURATIONS: { days: PromotionDurationDays; note: string }[] = [
  { days: 3, note: "Tiêu chuẩn" },
  { days: 7, note: "Giảm 10%" },
  { days: 14, note: "Giảm 20%" },
];

function statusView(status: PromotionStatus): {
  label: string;
  variant: "default" | "success" | "warning" | "destructive" | "neutral";
} {
  switch (status) {
    case PromotionStatus.ACTIVE:
      return { label: "Đang chạy", variant: "success" };
    case PromotionStatus.SCHEDULED:
      return { label: "Đã lên lịch", variant: "default" };
    case PromotionStatus.PENDING_PAYMENT:
      return { label: "Chờ thanh toán", variant: "warning" };
    case PromotionStatus.SUSPENDED:
      return { label: "Tạm đình chỉ", variant: "destructive" };
    case PromotionStatus.EXPIRED:
      return { label: "Đã kết thúc", variant: "neutral" };
    case PromotionStatus.CANCELLED:
      return { label: "Đã hủy", variant: "neutral" };
  }
}

function CampaignRow({
  campaign,
  onBoostRedirect,
}: {
  campaign: PromotionCampaign;
  onBoostRedirect: (url: string) => void;
}) {
  const [boosting, setBoosting] = useState(false);
  const [boostInput, setBoostInput] = useState(() =>
    String(campaign.bidPerDayVnd + 20_000),
  );
  const [boostError, setBoostError] = useState<string | null>(null);
  const st = statusView(campaign.status);
  const canBoost =
    campaign.status === PromotionStatus.ACTIVE ||
    campaign.status === PromotionStatus.SCHEDULED;

  const submitBoost = async () => {
    setBoostError(null);
    const nextBid = Number(boostInput);
    if (!Number.isFinite(nextBid) || nextBid < campaign.bidPerDayVnd + 20_000) {
      setBoostError(
        `Giá thầu mới phải từ ${formatVnd(campaign.bidPerDayVnd + 20_000)}/ngày`,
      );
      return;
    }
    setBoosting(true);
    try {
      const payment = await boostEventPromotion(campaign.id, {
        newBidPerDayVnd: Math.round(nextBid),
      });
      onBoostRedirect(payment.paymentUrl);
    } catch (err) {
      setBoostError(
        err instanceof Error
          ? err.message
          : "Không thể tạo thanh toán nâng giá",
      );
      setBoosting(false);
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-checkout-border bg-muted/50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-foreground">
            {campaign.placement === PromotionPlacement.SPOTLIGHT_HERO
              ? "Spotlight đầu trang"
              : "Nổi bật trang đầu"}
          </span>
          <Badge variant={st.variant}>{st.label}</Badge>
          {campaign.isPinnedTop && <Badge variant="default">Khóa #1</Badge>}
        </div>
        <span className="text-[13px] font-semibold text-foreground tabular-nums">
          {formatVnd(campaign.bidPerDayVnd)}/ngày
        </span>
      </div>

      <p className="text-[13px] text-muted-foreground">
        {formatDateTimeVi(campaign.startsAt)} -{" "}
        {formatDateTimeVi(campaign.endsAt)} ({campaign.durationDays} ngày, tổng{" "}
        {formatVnd(campaign.totalAmountVnd)})
      </p>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl bg-background px-3 py-2">
          <p className="text-[13px] text-muted-foreground">Hiển thị</p>
          <p className="font-semibold text-foreground tabular-nums">
            {formatNumberVi(campaign.impressions)}
          </p>
        </div>
        <div className="rounded-xl bg-background px-3 py-2">
          <p className="text-[13px] text-muted-foreground">Lượt nhấp</p>
          <p className="font-semibold text-foreground tabular-nums">
            {formatNumberVi(campaign.clicks)}
          </p>
        </div>
        <div className="rounded-xl bg-background px-3 py-2">
          <p className="text-[13px] text-muted-foreground">CTR</p>
          <p className="font-semibold text-foreground tabular-nums">
            {campaign.ctrPercent.toFixed(2)}%
          </p>
        </div>
        <div className="rounded-xl bg-background px-3 py-2">
          <p className="text-[13px] text-muted-foreground">Vị trí / Tỷ trọng</p>
          <p className="font-semibold text-foreground tabular-nums">
            {campaign.currentRank ? `#${campaign.currentRank}` : "-"} (
            {campaign.estimatedSharePercent.toFixed(0)}%)
          </p>
        </div>
      </div>

      {campaign.effectiveCpcVnd !== null && (
        <p className="text-[13px] text-muted-foreground tabular-nums">
          Chi phí hiệu quả mỗi lượt nhấp (CPC):{" "}
          <strong className="font-semibold text-foreground">
            {formatVnd(campaign.effectiveCpcVnd)}
          </strong>
        </p>
      )}

      {canBoost && (
        <div className="space-y-2 border-t border-checkout-border pt-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input
              type="number"
              min={campaign.bidPerDayVnd + 20_000}
              step={20_000}
              value={boostInput}
              onChange={(e) => setBoostInput(e.target.value)}
              aria-label="Giá thầu mới mỗi ngày"
              className="h-11 bg-background"
            />
            <Button
              type="button"
              variant="outline"
              disabled={boosting}
              onClick={() => void submitBoost()}
              className="shrink-0"
            >
              {boosting ? "Đang chuyển VNPay..." : "Nâng giá thầu"}
            </Button>
          </div>
          {boostError && (
            <p role="alert" className="text-[13px] text-destructive">
              {boostError}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function EventPromotionDialog({
  event,
  onClose,
}: {
  event: OrganizerEventItem | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [placement, setPlacement] = useState<PromotionPlacement>(
    PromotionPlacement.SPOTLIGHT_HERO,
  );
  const [durationDays, setDurationDays] = useState<PromotionDurationDays>(7);
  const [customBid, setCustomBid] = useState<number | null>(null);
  const [pinTop, setPinTop] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const eventId = event?.id ?? "";

  const quoteQuery = useQuery({
    queryKey: ["organizer-promotion-quote", eventId, placement, durationDays],
    queryFn: ({ signal }) =>
      fetchPromotionQuote({ eventId, placement, durationDays }, signal),
    enabled: Boolean(eventId),
    retry: false,
  });

  const campaignsQuery = useQuery({
    queryKey: ["organizer-promotions", eventId],
    queryFn: ({ signal }) => fetchOrganizerPromotions(eventId, signal),
    enabled: Boolean(eventId),
    retry: false,
  });

  const quote = quoteQuery.data;

  const selectPlacement = (next: PromotionPlacement) => {
    setPlacement(next);
    setCustomBid(null);
    setPinTop(false);
    setSubmitError(null);
  };

  const selectDuration = (days: PromotionDurationDays) => {
    setDurationDays(days);
    setCustomBid(null);
    setPinTop(false);
    setSubmitError(null);
  };

  const effectiveMinBid = quote
    ? pinTop
      ? quote.pinTopPricePerDayVnd
      : quote.dynamicFloorPerDayVnd
    : 0;
  const effectiveBid = Math.max(effectiveMinBid, customBid ?? effectiveMinBid);
  const totalVnd = effectiveBid * durationDays;

  const redirectToVnpay = (url: string) => {
    void queryClient.invalidateQueries({ queryKey: ["organizer-promotions"] });
    window.location.assign(url);
  };

  const handleSubmit = async () => {
    if (!event || !quote) return;
    setSubmitError(null);
    if (effectiveBid < effectiveMinBid) {
      setSubmitError(
        `Giá thầu mỗi ngày tối thiểu là ${formatVnd(effectiveMinBid)}`,
      );
      return;
    }
    setSubmitting(true);
    try {
      const res = await createEventPromotion({
        eventId: event.id,
        placement,
        durationDays,
        bidPerDayVnd: effectiveBid,
        pinTop,
        quoteToken: quote.quoteToken,
      });
      redirectToVnpay(res.paymentUrl);
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : "Không thể khởi tạo thanh toán quảng bá",
      );
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={Boolean(event)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[17px]">
            <Sparkles className="size-4 text-primary" aria-hidden="true" />
            <span>Quảng bá sự kiện</span>
          </DialogTitle>
          <DialogDescription>
            {event?.title} - Định giá động theo nhu cầu thị trường và đấu thầu
            ưu tiên vị trí #1 qua VNPay.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {/* Chon vi tri hien thi */}
          <div className="space-y-2">
            <p className="text-[13px] font-semibold text-foreground">
              1. Chọn vị trí hiển thị
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {PLACEMENTS.map((opt) => {
                const selected = placement === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => selectPlacement(opt.id)}
                    className={cn(
                      "flex cursor-pointer flex-col items-start gap-1 rounded-2xl border p-3.5 text-left transition-colors",
                      selected
                        ? "border-primary bg-accent"
                        : "border-checkout-border bg-background hover:bg-muted",
                    )}
                  >
                    <span className="font-semibold text-foreground">
                      {opt.title}
                    </span>
                    <span className="text-[13px] text-muted-foreground">
                      {opt.hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Chon thoi luong */}
          <div className="space-y-2">
            <p className="text-[13px] font-semibold text-foreground">
              2. Thời lượng chiến dịch
            </p>
            <div className="grid grid-cols-3 gap-2">
              {DURATIONS.map((opt) => {
                const selected = durationDays === opt.days;
                return (
                  <button
                    key={opt.days}
                    type="button"
                    onClick={() => selectDuration(opt.days)}
                    className={cn(
                      "flex cursor-pointer flex-col items-center justify-center rounded-2xl border px-3 py-2.5 text-center transition-colors",
                      selected
                        ? "border-primary bg-accent text-accent-foreground"
                        : "border-checkout-border bg-background hover:bg-muted",
                    )}
                  >
                    <span className="font-semibold">{opt.days} ngày</span>
                    <span className="text-[13px] text-muted-foreground">
                      {opt.note}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Bao gia dong & Dau thau */}
          {quoteQuery.isPending && (
            <div className="rounded-2xl bg-muted p-4 text-[13px] text-muted-foreground">
              Đang tính giá sàn động theo nguồn cung slot và độ cạnh tranh...
            </div>
          )}

          {quoteQuery.isError && (
            <div
              role="alert"
              className="rounded-2xl bg-destructive/10 p-4 text-[13px] text-destructive"
            >
              {quoteQuery.error instanceof Error
                ? quoteQuery.error.message
                : "Không thể lấy báo giá lúc này."}
            </div>
          )}

          {quote && (
            <div className="space-y-4 rounded-2xl border border-checkout-border bg-muted/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-foreground">
                  3. Định giá động &amp; Đấu thầu vị trí
                </span>
                <Badge
                  variant={quote.activeSlotCount > 0 ? "warning" : "success"}
                >
                  Đang dùng {quote.activeSlotCount}/{quote.maxSlotCount} slot ưu
                  tiên
                </Badge>
              </div>

              <div className="grid gap-1.5 text-[13px]">
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Giá gốc vị trí</span>
                  <span className="font-semibold tabular-nums">
                    {formatVnd(quote.basePricePerDayVnd)}/ngày
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">
                    Hệ số khan hiếm &amp; cuối tuần ({quote.weekendDaysCount}{" "}
                    ngày cuối tuần)
                  </span>
                  <span className="font-semibold tabular-nums">
                    x{quote.surgeMultiplier.toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">
                    Sự kiện cạnh tranh cùng thành phố (14 ngày tới)
                  </span>
                  <span className="font-semibold tabular-nums">
                    {quote.cityCompetingEventsCount} sự kiện (x
                    {quote.cityCompetitionFactor.toFixed(2)})
                  </span>
                </div>
                {quote.highestActiveBidPerDayVnd !== null && (
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">
                      Giá thầu cao nhất đang chạy (#1)
                    </span>
                    <span className="font-semibold text-primary tabular-nums">
                      {formatVnd(quote.highestActiveBidPerDayVnd)}/ngày
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-4 border-t border-checkout-border pt-2 text-[15px]">
                  <span className="font-semibold text-foreground">
                    Giá sàn tối thiểu hiện tại
                  </span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {formatVnd(quote.dynamicFloorPerDayVnd)}/ngày
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="promotion-bid-input"
                    className="text-[13px] font-semibold text-foreground"
                  >
                    Giá thầu của bạn (VNĐ/ngày)
                  </label>
                  <div className="flex gap-1.5">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() =>
                        setCustomBid(effectiveBid + quote.minBidStepVnd)
                      }
                      className="h-9 px-3 text-[13px]"
                    >
                      +20.000 đ
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setCustomBid(effectiveBid + 50_000)}
                      className="h-9 px-3 text-[13px]"
                    >
                      +50.000 đ
                    </Button>
                  </div>
                </div>
                <Input
                  id="promotion-bid-input"
                  type="number"
                  min={effectiveMinBid}
                  step={quote.minBidStepVnd}
                  value={effectiveBid}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) setCustomBid(Math.round(n));
                  }}
                  className="bg-background font-semibold tabular-nums"
                />
                <p className="text-[13px] text-muted-foreground">
                  Giá thầu cao hơn sẽ giữ vị trí #1 và tăng tỷ trọng hiển thị
                  khi có nhiều chiến dịch cùng chạy.
                </p>
              </div>

              <label
                className={cn(
                  "flex items-start gap-3 rounded-2xl border p-3 text-[13px]",
                  quote.canPinTop
                    ? "cursor-pointer border-checkout-border bg-background"
                    : "cursor-not-allowed border-border bg-muted opacity-65",
                )}
              >
                <input
                  type="checkbox"
                  checked={pinTop}
                  disabled={!quote.canPinTop}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setPinTop(next);
                    if (next) {
                      setCustomBid(quote.pinTopPricePerDayVnd);
                    }
                  }}
                  className="mt-0.5 size-4 accent-primary"
                />
                <span className="flex-1">
                  <strong className="block font-semibold text-foreground">
                    Khóa vị trí đầu #1 (tối thiểu{" "}
                    {formatVnd(quote.pinTopPricePerDayVnd)}/ngày)
                  </strong>
                  <span className="text-muted-foreground">
                    {quote.canPinTop
                      ? "Đảm bảo sự kiện luôn đứng Slide #1 hoặc Thẻ #1 trong suốt kỳ chạy."
                      : "Vị trí khóa đầu trong khung ngày này đã được đặt trước."}
                  </span>
                </span>
              </label>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-checkout-border pt-3">
                <div>
                  <p className="text-[13px] text-muted-foreground">
                    Tổng thanh toán ({durationDays} ngày)
                  </p>
                  <p className="text-[17px] font-semibold text-foreground tabular-nums">
                    {formatVnd(totalVnd)}
                  </p>
                </div>
                <Button
                  type="button"
                  size="lg"
                  disabled={submitting}
                  onClick={() => void handleSubmit()}
                >
                  {submitting
                    ? "Đang chuyển sang VNPay..."
                    : "Thanh toán qua VNPay"}
                </Button>
              </div>

              {submitError && (
                <p role="alert" className="text-[13px] text-destructive">
                  {submitError}
                </p>
              )}
            </div>
          )}

          {/* Danh sach chien dich va thong ke */}
          <div className="space-y-3 border-t border-checkout-border pt-4">
            <div className="flex items-center gap-2">
              <TrendingUp className="size-4 text-primary" aria-hidden="true" />
              <h3 className="text-[15px] font-semibold text-foreground">
                Chiến dịch &amp; Thống kê hiệu quả
              </h3>
            </div>

            {campaignsQuery.isPending && (
              <p className="text-[13px] text-muted-foreground">
                Đang tải lịch sử chiến dịch...
              </p>
            )}

            {!campaignsQuery.isPending &&
              (campaignsQuery.data?.length ?? 0) === 0 && (
                <p className="text-[13px] text-muted-foreground">
                  Chưa có chiến dịch quảng bá nào cho sự kiện này.
                </p>
              )}

            {(campaignsQuery.data ?? []).map((campaign) => (
              <CampaignRow
                key={campaign.id}
                campaign={campaign}
                onBoostRedirect={redirectToVnpay}
              />
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
