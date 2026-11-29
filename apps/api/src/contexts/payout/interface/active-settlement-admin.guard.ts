import {
  ForbiddenException,
  Inject,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import type { AuthenticatedUser } from "../../identity/interface/decorators/current-user.decorator";
import { PayoutQueries } from "../application/payout-queries.service";

@Injectable()
export class ActiveSettlementAdminGuard implements CanActivate {
  constructor(@Inject(PayoutQueries) private readonly queries: PayoutQueries) {}
  async canActivate(context: ExecutionContext) {
    const { user } = context
      .switchToHttp()
      .getRequest<{ user: AuthenticatedUser }>();
    if (!(await this.queries.isActiveAdmin(user.userId)))
      throw new ForbiddenException("ACTIVE_SETTLEMENT_ADMIN_REQUIRED");
    return true;
  }
}
