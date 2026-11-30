import type Redis from "ioredis";
import type { RefreshTokenStore } from "../domain/identity.ports";

const REVOKED_KEY_PREFIX = "auth:refresh:revoked:";

export class RedisRefreshTokenStore implements RefreshTokenStore {
  constructor(private readonly redis: Redis | null) {}

  async isRevoked(jti: string): Promise<boolean> {
    if (!this.redis || !jti) return false;
    const value = await this.redis.get(`${REVOKED_KEY_PREFIX}${jti}`);
    return value !== null;
  }

  async revoke(jti: string, ttlSeconds: number): Promise<void> {
    if (!this.redis || !jti || ttlSeconds <= 0) return;
    await this.redis.set(
      `${REVOKED_KEY_PREFIX}${jti}`,
      "1",
      "EX",
      Math.ceil(ttlSeconds),
    );
  }
}
