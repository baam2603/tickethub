import type Redis from "ioredis";
import type { ReportCache } from "../domain/operations.ports";

const TTL_SECONDS = 60;

/** View vẫn là nguồn đọc khi Redis lỗi, nên lỗi đệm bị bỏ qua. */
export class RedisReportCache implements ReportCache {
  constructor(private readonly redis: Redis) {}

  async get(key: string) {
    try {
      return await this.redis.get(key);
    } catch {
      return null;
    }
  }

  async set(key: string, value: string) {
    try {
      await this.redis.set(key, value, "EX", TTL_SECONDS);
    } catch {
      // Không chặn báo cáo nếu đệm lỗi.
    }
  }
}
