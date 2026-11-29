import { z } from "zod";
import type {
  ExportRepository,
  NotificationOutbox,
  ReportMailer,
} from "../domain/operations.ports";
import {
  MAX_DELIVERY_ATTEMPTS,
  reportReadyEmail,
  retryDelayMs,
} from "../domain/report-rules";
import type { OrganizerGuard } from "./organizer-guard";

const PayloadSchema = z.object({ exportId: z.string().uuid() }).strict();

/** Thông báo độc lập với việc tạo tệp: nhà cung cấp lỗi không làm tác vụ thất bại. */
export class ReportNotificationProcessor {
  constructor(
    private readonly guard: OrganizerGuard,
    private readonly exports: ExportRepository,
    private readonly outbox: NotificationOutbox,
    private readonly mailer: ReportMailer,
  ) {}

  async process(): Promise<boolean> {
    const origin = this.mailer.webOrigin();
    if (!origin) return false;
    const event = await this.outbox.claim();
    if (!event) return false;
    try {
      const { exportId } = PayloadSchema.parse(event.payload);
      const job = await this.exports.find(exportId);
      if (!job || job.status !== "COMPLETED" || !job.expiresAt || job.expired)
        throw new Error("REPORT_NO_LONGER_AVAILABLE");
      await this.guard.event(job.requestedBy, job.eventId);
      const to = await this.outbox.findRecipientEmail(job.requestedBy);
      if (!to) throw new Error("REPORT_RECIPIENT_NOT_FOUND");
      await this.mailer.send({
        idempotencyKey: `report/${event.id}`,
        to,
        ...reportReadyEmail(job, origin),
      });
      await this.outbox.complete(event);
    } catch {
      const retryCount = event.retryCount + 1;
      await this.outbox.fail(event, {
        status: retryCount >= MAX_DELIVERY_ATTEMPTS ? "FAILED" : "PENDING",
        retryCount,
        delayMs: retryDelayMs(retryCount),
      });
    }
    return true;
  }
}
