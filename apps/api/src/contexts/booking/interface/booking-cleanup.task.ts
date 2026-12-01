import {
  Inject,
  Injectable,
  OnModuleInit,
  OnModuleDestroy,
  Logger,
} from "@nestjs/common";
import { BookingCommands } from "../application/booking-commands.service";

const SWEEP_INTERVAL_MS = 15_000;
const PRUNE_INTERVAL_MS = 10 * 60 * 1000;

@Injectable()
export class BookingCleanupTask implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BookingCleanupTask.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private lastPruneAt = 0;

  constructor(
    @Inject(BookingCommands) private readonly bookingCommands: BookingCommands,
  ) {}

  onModuleInit() {
    // Quet don cac don hang va ghe het han dinh ky moi 15 giay (co chong chay chong).
    this.timer = setInterval(async () => {
      if (this.running) return;
      this.running = true;
      try {
        const { expiredOrdersCount } =
          await this.bookingCommands.cleanExpiredOrders();
        if (expiredOrdersCount > 0) {
          this.logger.log(
            `Đã tự động thu hồi ${expiredOrdersCount} đơn hàng và giải phóng ghế hết hạn.`,
          );
        }

        const now = Date.now();
        if (now - this.lastPruneAt >= PRUNE_INTERVAL_MS) {
          this.lastPruneAt = now;
          const { prunedOrdersCount } =
            await this.bookingCommands.pruneStaleUnpaidHolds();
          if (prunedOrdersCount > 0) {
            this.logger.log(
              `Đã dọn dẹp ${prunedOrdersCount} đơn giữ chỗ tạm chưa thanh toán quá hạn.`,
            );
          }
        }
      } catch (error) {
        this.logger.error("Lỗi khi thực hiện dọn dẹp đơn hàng hết hạn", error);
      } finally {
        this.running = false;
      }
    }, SWEEP_INTERVAL_MS);
  }

  onModuleDestroy() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
