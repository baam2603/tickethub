import {
  Inject,
  Logger,
  Module,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import Redis from "ioredis";
import { env } from "../../config/env.config";
import { IdentityModule } from "../identity/identity.module";
import { ReportsService } from "./application/reports.service";
import { StaffService } from "./application/staff.service";
import { OperationsController } from "./interface/operations.controller";
import { ReportsController } from "./interface/reports.controller";
import {
  createOperationsServices,
  createReportJobs,
} from "./operations.composition";

export const REPORT_REDIS = "REPORT_REDIS";
const OPERATIONS_SERVICES = Symbol("OPERATIONS_SERVICES");
type Services = ReturnType<typeof createOperationsServices>;
const REPORT_REFRESH_MS = 5 * 60_000;

@Module({
  imports: [IdentityModule],
  controllers: [OperationsController, ReportsController],
  providers: [
    {
      // Kết nối riêng, thất bại nhanh: báo cáo không được treo khi Redis lỗi.
      provide: REPORT_REDIS,
      useFactory: () =>
        new Redis(env.REDIS_URL, {
          maxRetriesPerRequest: 1,
          enableOfflineQueue: false,
          connectTimeout: 500,
          commandTimeout: 500,
        }),
    },
    {
      provide: OPERATIONS_SERVICES,
      useFactory: (redis: Redis) => createOperationsServices(redis),
      inject: [REPORT_REDIS],
    },
    {
      provide: StaffService,
      useFactory: (s: Services) => s.staff,
      inject: [OPERATIONS_SERVICES],
    },
    {
      provide: ReportsService,
      useFactory: (s: Services) => s.reports,
      inject: [OPERATIONS_SERVICES],
    },
  ],
})
export class OperationsModule implements OnModuleInit, OnModuleDestroy {
  private refreshTimer: NodeJS.Timeout | undefined;

  constructor(@Inject(REPORT_REDIS) private readonly redis: Redis) {}

  // API tự làm mới số liệu; khóa advisory ngăn nhiều tiến trình làm trùng.
  onModuleInit() {
    if (env.NODE_ENV === "test") return;
    const jobs = createReportJobs();
    this.refreshTimer = setInterval(() => {
      jobs
        .refresh()
        .catch((error: unknown) =>
          new Logger(OperationsModule.name).error(String(error)),
        );
    }, REPORT_REFRESH_MS).unref();
  }

  onModuleDestroy() {
    clearInterval(this.refreshTimer);
    this.redis.disconnect();
  }
}
