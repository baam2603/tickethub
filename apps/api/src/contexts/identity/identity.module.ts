import { Module } from "@nestjs/common";
import { JwtModule, JwtService } from "@nestjs/jwt";
import type Redis from "ioredis";
import { env } from "../../config/env.config";
import { REDIS_CLIENT } from "../../database/redis.module";
import { createIdentityUseCases } from "./identity.composition";
import { IDENTITY_USE_CASES } from "./application/identity-use-cases";
import { AuthController } from "./interface/auth.controller";
import { JwtAuthGuard } from "./interface/guards/jwt-auth.guard";
import { RolesGuard } from "./interface/guards/roles.guard";

@Module({
  imports: [
    JwtModule.register({
      global: true,
      secret: env.JWT_SECRET,
      signOptions: { expiresIn: 900 },
    }),
  ],
  controllers: [AuthController],
  providers: [
    {
      provide: IDENTITY_USE_CASES,
      useFactory: (jwt: JwtService, redis?: Redis) =>
        createIdentityUseCases(jwt, { redis: redis ?? null }),
      inject: [JwtService, { token: REDIS_CLIENT, optional: true }],
    },
    JwtAuthGuard,
    RolesGuard,
  ],
  exports: [IDENTITY_USE_CASES, JwtAuthGuard, RolesGuard, JwtModule],
})
export class IdentityModule {}
