import {
  Inject,
  Logger,
  Module,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { env } from "../../config/env.config";
import { IdentityModule } from "../identity/identity.module";
import { FeeConfigService } from "./application/fee-config.service";
import { PayoutCommands } from "./application/payout-commands.service";
import { PayoutQueries } from "./application/payout-queries.service";
import { ReconciliationCommands } from "./application/reconciliation-commands.service";
import { ReconciliationQueries } from "./application/reconciliation-queries.service";
import { SettlementReports } from "./application/settlement-reports.service";
import { ActiveSettlementAdminGuard } from "./interface/active-settlement-admin.guard";
import { AdminFeeConfigController } from "./interface/admin-fee-config.controller";
import { AdminPayoutsController } from "./interface/admin-payouts.controller";
import { OrganizerFeeRatesController } from "./interface/organizer-fee-rates.controller";
import { OrganizerPayoutsController } from "./interface/organizer-payouts.controller";
import { SettlementController } from "./interface/settlement.controller";
import { createPayoutServices } from "./payout.composition";

const PAYOUT_SERVICES = Symbol("PAYOUT_SERVICES");
type PayoutServices = ReturnType<typeof createPayoutServices>;
const REPORT_REFRESH_MS = 5 * 60_000;

const from = <K extends keyof PayoutServices>(
  token: abstract new (...args: never[]) => PayoutServices[K],
  key: K,
) => ({
  provide: token,
  useFactory: (services: PayoutServices) => services[key],
  inject: [PAYOUT_SERVICES],
});

@Module({
  imports: [IdentityModule],
  controllers: [
    AdminPayoutsController,
    AdminFeeConfigController,
    OrganizerPayoutsController,
    OrganizerFeeRatesController,
    SettlementController,
  ],
  providers: [
    ActiveSettlementAdminGuard,
    { provide: PAYOUT_SERVICES, useFactory: () => createPayoutServices() },
    from(PayoutCommands, "commands"),
    from(FeeConfigService, "feeConfig"),
    from(PayoutQueries, "queries"),
    from(ReconciliationQueries, "reconciliations"),
    from(ReconciliationCommands, "reconciliationCommands"),
    from(SettlementReports, "reports"),
  ],
  exports: [
    PayoutCommands,
    PayoutQueries,
    ReconciliationQueries,
    FeeConfigService,
  ],
})
export class PayoutModule implements OnModuleInit, OnModuleDestroy {
  private refreshTimer: NodeJS.Timeout | undefined;

  constructor(
    @Inject(PAYOUT_SERVICES) private readonly services: PayoutServices,
  ) {}

  // API tự làm mới báo cáo UC11, không phụ thuộc tiến trình nền.
  onModuleInit() {
    if (env.NODE_ENV === "test") return;
    const refresh = () =>
      this.services
        .refreshReports()
        .catch((error: unknown) =>
          new Logger(PayoutModule.name).error(String(error)),
        );
    void refresh();
    this.refreshTimer = setInterval(refresh, REPORT_REFRESH_MS).unref();
  }

  onModuleDestroy() {
    clearInterval(this.refreshTimer);
  }
}
