import {
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Inject,
} from "@nestjs/common";
import type Redis from "ioredis";
import { sqlClient } from "../database/db";
import { REDIS_CLIENT } from "../database/redis.module";

@Controller("health")
export class HealthController {
  constructor(@Inject(REDIS_CLIENT) private readonly redisClient: Redis) {}

  @Get()
  async getHealth() {
    const checks: { database: string; redis: string } = {
      database: "unknown",
      redis: "unknown",
    };

    let isHealthy = true;

    try {
      await sqlClient`SELECT 1`;
      checks.database = "healthy";
    } catch {
      checks.database = "unhealthy";
      isHealthy = false;
    }

    try {
      if (this.redisClient.status === "wait") {
        await this.redisClient.connect();
      }
      const pingRes = await this.redisClient.ping();
      if (pingRes === "PONG") {
        checks.redis = "healthy";
      } else {
        checks.redis = "unhealthy";
        isHealthy = false;
      }
    } catch {
      checks.redis = "unhealthy";
      isHealthy = false;
    }

    const payload = {
      status: isHealthy ? "ok" : "error",
      timestamp: new Date().toISOString(),
      services: checks,
    };

    if (!isHealthy) {
      throw new HttpException(payload, HttpStatus.SERVICE_UNAVAILABLE);
    }

    return payload;
  }
}
