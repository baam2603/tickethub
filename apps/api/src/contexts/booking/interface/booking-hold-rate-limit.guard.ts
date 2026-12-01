import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
} from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import {
  BOOKING_HOLD_RATE_LIMITER,
  type BookingHoldRateLimiter,
} from "../domain/booking.ports";
import type { AuthenticatedUser } from "../../identity/interface/decorators/current-user.decorator";

@Injectable()
export class BookingHoldRateLimitGuard implements CanActivate {
  constructor(
    @Inject(BOOKING_HOLD_RATE_LIMITER)
    private readonly rateLimiter: BookingHoldRateLimiter,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<FastifyRequest & { user?: AuthenticatedUser }>();
    const userId = request.user?.userId;
    if (!userId) return true;

    const { allowed, retryAfterMs } = await this.rateLimiter.consume(userId);
    if (!allowed) {
      const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
      const response = context.switchToHttp().getResponse<FastifyReply>();
      response.header("Retry-After", String(retryAfterSeconds));

      throw new HttpException(
        {
          success: false,
          error: {
            code: "RATE_LIMITED",
            message:
              "Bạn thao tác giữ chỗ quá nhiều lần. Vui lòng thử lại sau ít phút.",
            retryAfterSeconds,
            timestamp: new Date().toISOString(),
          },
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }
}
