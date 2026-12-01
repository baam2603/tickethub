import { Logger } from "@nestjs/common";
import type Redis from "ioredis";
import { randomUUID } from "node:crypto";
import type { BookingHoldRateLimiter } from "../domain/booking.ports";

const SHORT_WINDOW_MS = 5 * 60 * 1000;
const LONG_WINDOW_MS = 60 * 60 * 1000;

function readPositiveInt(envKey: string, fallback: number): number {
  const raw = process.env[envKey];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

// Atomic dual sliding-window rate limiter using Redis sorted sets.
// Returns { allowed (1|0), retryAfterMs }.
const SLIDING_WINDOW_LUA = `
  local shortKey = KEYS[1]
  local longKey = KEYS[2]
  local now = tonumber(ARGV[1])
  local shortWindow = tonumber(ARGV[2])
  local shortLimit = tonumber(ARGV[3])
  local longWindow = tonumber(ARGV[4])
  local longLimit = tonumber(ARGV[5])
  local member = ARGV[6]

  redis.call("ZREMRANGEBYSCORE", shortKey, 0, now - shortWindow)
  redis.call("ZREMRANGEBYSCORE", longKey, 0, now - longWindow)

  local shortCount = redis.call("ZCARD", shortKey)
  if shortCount >= shortLimit then
    local oldest = redis.call("ZRANGE", shortKey, 0, 0, "WITHSCORES")
    local retryMs = shortWindow
    if oldest[2] then
      retryMs = math.max(1000, shortWindow - (now - tonumber(oldest[2])))
    end
    return {0, retryMs}
  end

  local longCount = redis.call("ZCARD", longKey)
  if longCount >= longLimit then
    local oldest = redis.call("ZRANGE", longKey, 0, 0, "WITHSCORES")
    local retryMs = longWindow
    if oldest[2] then
      retryMs = math.max(1000, longWindow - (now - tonumber(oldest[2])))
    end
    return {0, retryMs}
  end

  redis.call("ZADD", shortKey, now, member)
  redis.call("PEXPIRE", shortKey, shortWindow + 5000)
  redis.call("ZADD", longKey, now, member)
  redis.call("PEXPIRE", longKey, longWindow + 5000)
  return {1, 0}
`;

export class RedisBookingHoldRateLimiter implements BookingHoldRateLimiter {
  private readonly logger = new Logger(RedisBookingHoldRateLimiter.name);

  constructor(private readonly redis: Redis) {}

  async consume(
    userId: string,
  ): Promise<{ allowed: boolean; retryAfterMs: number }> {
    const shortLimit = readPositiveInt("BOOKING_HOLD_RL_5M", 3);
    const longLimit = readPositiveInt("BOOKING_HOLD_RL_1H", 10);
    const now = Date.now();
    const shortKey = `booking:rl:hold:5m:${userId}`;
    const longKey = `booking:rl:hold:1h:${userId}`;
    const member = `${now}:${randomUUID()}`;

    try {
      const result = (await this.redis.eval(
        SLIDING_WINDOW_LUA,
        2,
        shortKey,
        longKey,
        String(now),
        String(SHORT_WINDOW_MS),
        String(shortLimit),
        String(LONG_WINDOW_MS),
        String(longLimit),
        member,
      )) as [number, number];
      return {
        allowed: Number(result?.[0] ?? 1) === 1,
        retryAfterMs: Number(result?.[1] ?? 0),
      };
    } catch (error) {
      this.logger.warn(
        `Redis booking hold rate limit failed, failing open: ${String(error)}`,
      );
      return { allowed: true, retryAfterMs: 0 };
    }
  }
}
