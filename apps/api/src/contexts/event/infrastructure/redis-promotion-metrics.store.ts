import type Redis from "ioredis";
import type { PromotionMetricsStore } from "../domain/promotion.ports";

const dedupKey = (
  promotionId: string,
  kind: "impression" | "click",
  fingerprint: string,
) => `promo:dedup:v1:${promotionId}:${kind}:${fingerprint}`;

const hashKey = (promotionId: string) => `promo:metrics:v1:${promotionId}`;

export class RedisPromotionMetricsStore implements PromotionMetricsStore {
  constructor(private readonly redis: Redis) {}

  async claimTrackWindow(
    promotionId: string,
    kind: "impression" | "click",
    fingerprint: string,
    ttlSeconds: number,
  ): Promise<boolean> {
    try {
      const ok = await this.redis.set(
        dedupKey(promotionId, kind, fingerprint),
        "1",
        "EX",
        ttlSeconds,
        "NX",
      );
      return ok === "OK";
    } catch {
      return false;
    }
  }

  async increment(
    promotionId: string,
    kind: "impression" | "click",
  ): Promise<number> {
    try {
      const field = kind === "impression" ? "impressions" : "clicks";
      const count = await this.redis.hincrby(hashKey(promotionId), field, 1);
      await this.redis.expire(hashKey(promotionId), 7 * 24 * 60 * 60);
      return count;
    } catch {
      return 0;
    }
  }

  async drainDeltas(
    promotionIds: readonly string[],
  ): Promise<{ promotionId: string; impressions: number; clicks: number }[]> {
    const results: {
      promotionId: string;
      impressions: number;
      clicks: number;
    }[] = [];

    for (const promotionId of promotionIds) {
      const key = hashKey(promotionId);
      try {
        // Doc va xoa nguyen tu bang multi/exec de khong mat du lieu giua chung.
        const execResult = await this.redis
          .multi()
          .hgetall(key)
          .del(key)
          .exec();
        const raw = (execResult?.[0]?.[1] ?? {}) as Record<string, string>;
        const impressions = Number(raw.impressions ?? 0);
        const clicks = Number(raw.clicks ?? 0);
        if (impressions > 0 || clicks > 0) {
          results.push({ promotionId, impressions, clicks });
        }
      } catch {
        // Bo qua loi Redis tam thoi; du lieu da luu truoc do van an toan.
      }
    }
    return results;
  }
}
