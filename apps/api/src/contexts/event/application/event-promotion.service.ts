import { randomBytes } from "node:crypto";
import {
  EventStatus,
  OrganizerStatus,
  PromotionStatus,
  type BoostPromotionRequest,
  type CreatePromotionPaymentResponse,
  type CreatePromotionRequest,
  type PromotionCampaign,
  type PromotionPaymentStatus,
  type PromotionQuoteQuery,
  type PromotionQuoteResponse,
} from "@tickethub/shared";
import { eventErrors } from "../domain/event.errors";
import type {
  EventRepository,
  OrganizerProfileLookup,
} from "../domain/event.ports";
import {
  MIN_BID_STEP_VND,
  QUOTE_TTL_MS,
  calculateBoostDeltaVnd,
  calculateDynamicPromotionQuote,
  computeCampaignTotalVnd,
  computePromotionMetrics,
  computeShareOfVoice,
} from "../domain/promotion-pricing";
import type {
  EventPromotionRecord,
  PromotionIpnOutcome,
  PromotionMetricsStore,
  PromotionPaymentGateway,
  PromotionRepository,
  QuoteSigner,
} from "../domain/promotion.ports";

const DAY_MS = 24 * 60 * 60 * 1000;
const CLOCK_SKEW_MS = 5 * 60 * 1000;
const PAYMENT_WINDOW_MS = 15 * 60 * 1000;
const TRACK_DEDUP_SECONDS = 60;
const FLUSH_THRESHOLD = 10;

export class EventPromotionService {
  constructor(
    private readonly events: EventRepository,
    private readonly profiles: OrganizerProfileLookup,
    private readonly promotions: PromotionRepository,
    private readonly metrics: PromotionMetricsStore,
    private readonly paymentGateway: PromotionPaymentGateway,
    private readonly quoteSigner: QuoteSigner,
    private readonly onDiscoveryChanged?: () => Promise<void>,
  ) {}

  private async requireVerifiedOrganizer(userId: string) {
    const profile = await this.profiles.findByUserId(userId);
    if (!profile) throw eventErrors.organizerProfileRequired();
    if (profile.status !== OrganizerStatus.VERIFIED) {
      throw eventErrors.organizerNotVerified();
    }
    return profile;
  }

  private async requireEligiblePublishedEvent(
    organizerId: string,
    eventId: string,
    now: Date,
  ) {
    const event = await this.events.findOwned(organizerId, eventId);
    if (!event) throw eventErrors.organizerEventNotFound();
    const endTime =
      event.endTime instanceof Date
        ? event.endTime
        : new Date(String(event.endTime ?? 0));
    if (event.status !== EventStatus.PUBLISHED || endTime <= now) {
      throw eventErrors.promotionEventNotEligible();
    }
    return event;
  }

  async getQuote(
    userId: string,
    query: PromotionQuoteQuery,
    now = new Date(),
  ): Promise<PromotionQuoteResponse> {
    const organizer = await this.requireVerifiedOrganizer(userId);
    const event = await this.requireEligiblePublishedEvent(
      organizer.id,
      query.eventId,
      now,
    );

    const startsAt = query.startsAt ? new Date(query.startsAt) : now;
    if (startsAt.getTime() < now.getTime() - CLOCK_SKEW_MS) {
      throw eventErrors.invalidSchedule(
        "Thời gian bắt đầu quảng bá không được ở quá khứ",
      );
    }
    const endsAt = new Date(startsAt.getTime() + query.durationDays * DAY_MS);

    await this.promotions.syncLifecycleStates(now);
    const [competitors, cityCompetingEventsCount] = await Promise.all([
      this.promotions.findOverlappingActiveOrScheduled(
        query.placement,
        startsAt,
        endsAt,
      ),
      this.promotions.countCityCompetingPublishedEvents(
        String(event.city ?? ""),
        event.id,
        now,
      ),
    ]);

    const otherCompetitors = competitors.filter((c) => c.eventId !== event.id);
    const quote = calculateDynamicPromotionQuote({
      placement: query.placement,
      durationDays: query.durationDays,
      startsAt,
      activeCompetitorBids: otherCompetitors.map((c) => c.bidPerDayVnd),
      hasExistingPinnedTop: otherCompetitors.some((c) => c.isPinnedTop),
      cityCompetingEventsCount,
    });

    const quoteExpiresAt = new Date(now.getTime() + QUOTE_TTL_MS);
    const quoteToken = this.quoteSigner.sign({
      eventId: event.id,
      organizerId: organizer.id,
      placement: query.placement,
      durationDays: query.durationDays,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      basePricePerDayVnd: quote.basePricePerDayVnd,
      surgeMultiplierBps: quote.surgeMultiplierBps,
      dynamicFloorPerDayVnd: quote.dynamicFloorPerDayVnd,
      pinTopPricePerDayVnd: quote.pinTopPricePerDayVnd,
      canPinTop: quote.canPinTop,
      quoteExpiresAt: quoteExpiresAt.toISOString(),
    });

    return {
      eventId: event.id,
      placement: query.placement,
      durationDays: query.durationDays,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      ...quote,
      quoteExpiresAt: quoteExpiresAt.toISOString(),
      quoteToken,
    };
  }

  async createPromotion(
    userId: string,
    dto: CreatePromotionRequest,
    clientIp: string,
    now = new Date(),
  ): Promise<CreatePromotionPaymentResponse> {
    const organizer = await this.requireVerifiedOrganizer(userId);
    const event = await this.requireEligiblePublishedEvent(
      organizer.id,
      dto.eventId,
      now,
    );

    let startsAt: Date;
    let endsAt: Date;
    let basePriceVnd: number;
    let surgeMultiplierBps: number;
    let dynamicFloorPerDayVnd: number;
    let pinTopPricePerDayVnd: number;
    let canPinTop: boolean;
    let quoteExpiresAt: Date;

    if (dto.quoteToken) {
      const signed = this.quoteSigner.verify(dto.quoteToken);
      if (
        !signed ||
        signed.eventId !== event.id ||
        signed.organizerId !== organizer.id ||
        signed.placement !== dto.placement ||
        signed.durationDays !== dto.durationDays
      ) {
        throw eventErrors.promotionQuoteExpired();
      }
      quoteExpiresAt = new Date(signed.quoteExpiresAt);
      if (quoteExpiresAt <= now) {
        throw eventErrors.promotionQuoteExpired();
      }
      startsAt = new Date(signed.startsAt);
      endsAt = new Date(signed.endsAt);
      basePriceVnd = signed.basePricePerDayVnd;
      surgeMultiplierBps = signed.surgeMultiplierBps;
      dynamicFloorPerDayVnd = signed.dynamicFloorPerDayVnd;
      pinTopPricePerDayVnd = signed.pinTopPricePerDayVnd;
      canPinTop = signed.canPinTop;
    } else {
      const quote = await this.getQuote(
        userId,
        {
          eventId: dto.eventId,
          placement: dto.placement,
          durationDays: dto.durationDays,
          startsAt: dto.startsAt,
        },
        now,
      );
      startsAt = new Date(quote.startsAt);
      endsAt = new Date(quote.endsAt);
      basePriceVnd = quote.basePricePerDayVnd;
      surgeMultiplierBps = quote.surgeMultiplierBps;
      dynamicFloorPerDayVnd = quote.dynamicFloorPerDayVnd;
      pinTopPricePerDayVnd = quote.pinTopPricePerDayVnd;
      canPinTop = quote.canPinTop;
      quoteExpiresAt = new Date(quote.quoteExpiresAt);
    }

    const isPinnedTop = Boolean(dto.pinTop);
    if (isPinnedTop) {
      // Kiem tra lai quyen khoa #1 truc tiep truoc khi tao thanh toan.
      const overlap = await this.promotions.findOverlappingActiveOrScheduled(
        dto.placement,
        startsAt,
        endsAt,
      );
      const pinTaken = overlap.some(
        (c) => c.eventId !== event.id && c.isPinnedTop,
      );
      if (!canPinTop || pinTaken) {
        throw eventErrors.promotionPinTopUnavailable();
      }
      if (dto.bidPerDayVnd < pinTopPricePerDayVnd) {
        throw eventErrors.promotionBidTooLow(pinTopPricePerDayVnd);
      }
    } else if (dto.bidPerDayVnd < dynamicFloorPerDayVnd) {
      throw eventErrors.promotionBidTooLow(dynamicFloorPerDayVnd);
    }

    const totalAmountVnd = computeCampaignTotalVnd(
      dto.bidPerDayVnd,
      dto.durationDays,
    );
    const txnRef = `PROMO${randomBytes(10).toString("hex").toUpperCase()}`;

    const created = await this.promotions.createPending({
      eventId: event.id,
      organizerId: organizer.id,
      placement: dto.placement,
      durationDays: dto.durationDays,
      basePriceVnd,
      surgeMultiplierBps,
      dynamicFloorPerDayVnd,
      bidPerDayVnd: dto.bidPerDayVnd,
      totalAmountVnd,
      isPinnedTop,
      startsAt,
      endsAt,
      vnpayTxnRef: txnRef,
      quoteExpiresAt,
    });

    const paymentUrl = await this.safeCreatePaymentUrl({
      amountVnd: totalAmountVnd,
      transactionRef: txnRef,
      orderInfo: `Quang ba su kien ${event.slug}`.slice(0, 200),
      ipAddress: clientIp,
      createDate: now,
      expireDate: new Date(now.getTime() + PAYMENT_WINDOW_MS),
    });

    return {
      promotionId: created.id,
      transactionRef: txnRef,
      amountVnd: totalAmountVnd,
      paymentUrl,
      quoteExpiresAt: quoteExpiresAt.toISOString(),
    };
  }

  async boostPromotion(
    userId: string,
    promotionId: string,
    dto: BoostPromotionRequest,
    clientIp: string,
    now = new Date(),
  ): Promise<CreatePromotionPaymentResponse> {
    const organizer = await this.requireVerifiedOrganizer(userId);
    await this.promotions.syncLifecycleStates(now);

    const existing = await this.promotions.findOwnedById(
      organizer.id,
      promotionId,
    );
    if (!existing) throw eventErrors.promotionNotFound();
    if (
      existing.status !== PromotionStatus.ACTIVE &&
      existing.status !== PromotionStatus.SCHEDULED
    ) {
      throw eventErrors.promotionNotBoostable();
    }

    const minNextBid = existing.bidPerDayVnd + MIN_BID_STEP_VND;
    if (dto.newBidPerDayVnd < minNextBid) {
      throw eventErrors.promotionBidTooLow(minNextBid);
    }

    const { deltaAmountVnd } = calculateBoostDeltaVnd({
      currentBidPerDayVnd: existing.bidPerDayVnd,
      newBidPerDayVnd: dto.newBidPerDayVnd,
      startsAt: existing.startsAt,
      endsAt: existing.endsAt,
      now,
    });

    const txnRef = `PROMOB${randomBytes(10).toString("hex").toUpperCase()}`;
    const updated = await this.promotions.stageBoostPayment({
      promotionId: existing.id,
      newBidPerDayVnd: dto.newBidPerDayVnd,
      deltaAmountVnd,
      vnpayTxnRef: txnRef,
    });
    if (!updated) throw eventErrors.promotionNotBoostable();

    const quoteExpiresAt = new Date(now.getTime() + PAYMENT_WINDOW_MS);
    const paymentUrl = await this.safeCreatePaymentUrl({
      amountVnd: deltaAmountVnd,
      transactionRef: txnRef,
      orderInfo: `Nang thau quang ba ${existing.eventSlug}`.slice(0, 200),
      ipAddress: clientIp,
      createDate: now,
      expireDate: quoteExpiresAt,
    });

    return {
      promotionId: existing.id,
      transactionRef: txnRef,
      amountVnd: deltaAmountVnd,
      paymentUrl,
      quoteExpiresAt: quoteExpiresAt.toISOString(),
    };
  }

  async listOrganizerPromotions(
    userId: string,
    eventId?: string,
    now = new Date(),
  ): Promise<PromotionCampaign[]> {
    const organizer = await this.requireVerifiedOrganizer(userId);
    if (eventId) {
      const owned = await this.events.findOwned(organizer.id, eventId);
      if (!owned) throw eventErrors.organizerEventNotFound();
    }

    await this.promotions.syncLifecycleStates(now);
    let rows = await this.promotions.listByOrganizer(organizer.id, eventId);
    if (rows.length > 0) {
      const drained = await this.metrics.drainDeltas(rows.map((r) => r.id));
      if (drained.length > 0) {
        await this.promotions.flushMetricsDeltas(drained, now);
        rows = await this.promotions.listByOrganizer(organizer.id, eventId);
      }
    }

    const placementsToCheck = [...new Set(rows.map((r) => r.placement))];
    const activeByPlacement = new Map<
      PromotionCampaign["placement"],
      EventPromotionRecord[]
    >();
    await Promise.all(
      placementsToCheck.map(async (placement) => {
        const list = await this.promotions.findOverlappingActiveOrScheduled(
          placement,
          now,
          now,
        );
        activeByPlacement.set(
          placement,
          list.filter((c) => c.status === PromotionStatus.ACTIVE),
        );
      }),
    );

    return rows.map((row) => {
      const metrics = computePromotionMetrics(
        row.impressions,
        row.clicks,
        row.totalAmountVnd,
      );
      const peers = activeByPlacement.get(row.placement) ?? [];
      const share =
        row.status === PromotionStatus.ACTIVE
          ? computeShareOfVoice({
              campaignId: row.id,
              placement: row.placement,
              activePeers: peers.map((p) => ({
                id: p.id,
                bidPerDayVnd: p.bidPerDayVnd,
                isPinnedTop: p.isPinnedTop,
                createdAtMs: p.createdAt.getTime(),
              })),
            })
          : { currentRank: null, estimatedSharePercent: 0 };

      return {
        id: row.id,
        eventId: row.eventId,
        eventTitle: row.eventTitle,
        eventSlug: row.eventSlug,
        placement: row.placement,
        durationDays: row.durationDays,
        basePriceVnd: row.basePriceVnd,
        surgeMultiplier:
          Math.round((row.surgeMultiplierBps / 10_000) * 100) / 100,
        dynamicFloorPerDayVnd: row.dynamicFloorPerDayVnd,
        bidPerDayVnd: row.bidPerDayVnd,
        totalAmountVnd: row.totalAmountVnd,
        isPinnedTop: row.isPinnedTop,
        status: row.status,
        startsAt: row.startsAt.toISOString(),
        endsAt: row.endsAt.toISOString(),
        impressions: row.impressions,
        clicks: row.clicks,
        ctrPercent: metrics.ctrPercent,
        effectiveCpcVnd: metrics.effectiveCpcVnd,
        currentRank: share.currentRank,
        estimatedSharePercent: share.estimatedSharePercent,
        paidAt: row.paidAt ? row.paidAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
      };
    });
  }

  async getPaymentStatusByRef(
    userId: string,
    transactionRef: string,
  ): Promise<PromotionPaymentStatus> {
    const organizer = await this.requireVerifiedOrganizer(userId);
    const row = await this.promotions.findOwnedByTxnRef(
      organizer.id,
      transactionRef,
    );
    if (!row) throw eventErrors.promotionNotFound();

    return {
      promotionId: row.id,
      eventId: row.eventId,
      eventTitle: row.eventTitle,
      placement: row.placement,
      durationDays: row.durationDays,
      bidPerDayVnd: row.bidPerDayVnd,
      totalAmountVnd: row.totalAmountVnd,
      isPinnedTop: row.isPinnedTop,
      status: row.status,
      transactionRef: row.vnpayTxnRef,
      paidAt: row.paidAt ? row.paidAt.toISOString() : null,
      hasPendingBoost: Boolean(
        row.pendingBoostBidPerDayVnd && row.pendingBoostAmountVnd,
      ),
    };
  }

  async settleVnpayCallback(input: {
    transactionRef: string;
    amountVnd: number;
    success: boolean;
    providerTransactionId: string | null;
    now?: Date;
  }): Promise<PromotionIpnOutcome> {
    const outcome = await this.promotions.settleByTxnRef({
      ...input,
      now: input.now ?? new Date(),
    });
    if (outcome === "APPLY_SUCCESS") {
      await this.onDiscoveryChanged?.();
    }
    return outcome;
  }

  async trackImpression(
    promotionId: string,
    fingerprint: string,
    now = new Date(),
  ): Promise<void> {
    await this.recordTrackEvent(promotionId, "impression", fingerprint, now);
  }

  async trackClick(
    promotionId: string,
    fingerprint: string,
    now = new Date(),
  ): Promise<void> {
    await this.recordTrackEvent(promotionId, "click", fingerprint, now);
  }

  private async recordTrackEvent(
    promotionId: string,
    kind: "impression" | "click",
    fingerprint: string,
    now: Date,
  ): Promise<void> {
    const promo = await this.promotions.findById(promotionId);
    if (
      !promo ||
      promo.status !== PromotionStatus.ACTIVE ||
      promo.endsAt <= now
    ) {
      return;
    }
    const allowed = await this.metrics.claimTrackWindow(
      promotionId,
      kind,
      fingerprint,
      TRACK_DEDUP_SECONDS,
    );
    if (!allowed) return;
    const pendingCount = await this.metrics.increment(promotionId, kind);
    if (pendingCount >= FLUSH_THRESHOLD) {
      const deltas = await this.metrics.drainDeltas([promotionId]);
      if (deltas.length > 0) {
        await this.promotions.flushMetricsDeltas(deltas, now);
      }
    }
  }

  private async safeCreatePaymentUrl(request: {
    amountVnd: number;
    transactionRef: string;
    orderInfo: string;
    ipAddress: string;
    createDate: Date;
    expireDate: Date;
  }): Promise<string> {
    try {
      return await this.paymentGateway.createPaymentUrl(request);
    } catch {
      throw eventErrors.promotionPaymentUnavailable();
    }
  }
}
