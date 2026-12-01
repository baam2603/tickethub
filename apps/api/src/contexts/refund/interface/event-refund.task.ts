import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { EventRefundService } from "../application/event-refund.service";

@Injectable()
export class EventRefundTask implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EventRefundTask.name);
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;

  constructor(
    @Inject(EventRefundService) private readonly service: EventRefundService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => {
      if (this.running) return;
      this.running = this.service
        .processQueue()
        .catch((error: unknown) =>
          this.logger.error("UC06-E2 refund queue failed", error),
        )
        .finally(() => {
          delete this.running;
        });
    }, 5000);
    this.timer.unref();
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.running;
  }
}
