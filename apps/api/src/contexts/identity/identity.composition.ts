import type { JwtService } from "@nestjs/jwt";
import type Redis from "ioredis";
import type { IdentityUseCases } from "./application/identity-use-cases";
import {
  CheckIdentifierUseCase,
  GetCurrentUserUseCase,
  LoginUseCase,
  LogoutUseCase,
  RefreshSessionUseCase,
  RegisterUserUseCase,
  VerifyEmailUseCase,
} from "./application/identity.use-cases";
import type {
  PasswordHasher,
  RefreshTokenStore,
  TokenService,
  UserRepository,
} from "./domain/identity.ports";
import { Argon2PasswordHasher } from "./infrastructure/argon2-password.hasher";
import { DrizzleUserRepository } from "./infrastructure/drizzle-user.repository";
import { JwtTokenService } from "./infrastructure/jwt-token.service";
import { RedisRefreshTokenStore } from "./infrastructure/redis-refresh-token.store";

export function createIdentityUseCases(
  jwt: JwtService,
  overrides: {
    users?: UserRepository;
    hasher?: PasswordHasher;
    tokens?: TokenService;
    refreshStore?: RefreshTokenStore;
    redis?: Redis | null;
  } = {},
): IdentityUseCases {
  const users = overrides.users ?? new DrizzleUserRepository();
  const hasher = overrides.hasher ?? new Argon2PasswordHasher();
  const tokens = overrides.tokens ?? new JwtTokenService(jwt);
  const refreshStore =
    overrides.refreshStore ??
    new RedisRefreshTokenStore(overrides.redis ?? null);
  return {
    hasher,
    checkIdentifier: new CheckIdentifierUseCase(users),
    register: new RegisterUserUseCase(users, hasher, tokens),
    verifyEmail: new VerifyEmailUseCase(users, tokens),
    login: new LoginUseCase(users, hasher, tokens),
    refresh: new RefreshSessionUseCase(users, tokens, refreshStore),
    logout: new LogoutUseCase(tokens, refreshStore),
    currentUser: new GetCurrentUserUseCase(users),
  };
}
