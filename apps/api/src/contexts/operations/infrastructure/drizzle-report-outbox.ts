import { and, asc, eq, lte, or, sql } from "drizzle-orm";
import { db } from "../../../database/db";
import { outbox, users } from "../../../database/schema";
import type { NotificationOutbox } from "../domain/operations.ports";
import type { NotificationEvent } from "../domain/report.models";
import { REPORT_READY } from "./report-events";

const dbNow = sql`date_trunc('milliseconds', clock_timestamp())`;

/** Chỉ người đang giữ sự kiện (đúng mốc cập nhật) mới được ghi kết quả. */
const held = (event: NotificationEvent) =>
  and(
    eq(outbox.id, event.id),
    eq(outbox.status, "PROCESSING"),
    eq(outbox.updatedAt, event.updatedAt),
  );

export class DrizzleReportOutbox implements NotificationOutbox {
  claim() {
    return db.transaction(async (tx) => {
      const [found] = await tx
        .select()
        .from(outbox)
        .where(
          and(
            eq(outbox.eventType, REPORT_READY),
            lte(outbox.nextRetryAt, sql`clock_timestamp()`),
            or(
              eq(outbox.status, "PENDING"),
              and(
                eq(outbox.status, "PROCESSING"),
                lte(
                  outbox.updatedAt,
                  sql`clock_timestamp() - interval '5 minutes'`,
                ),
              ),
            ),
          ),
        )
        .orderBy(asc(outbox.createdAt))
        .limit(1)
        .for("update", { skipLocked: true });
      if (!found) return null;
      const [claimed] = await tx
        .update(outbox)
        .set({ status: "PROCESSING", updatedAt: dbNow })
        .where(eq(outbox.id, found.id))
        .returning();
      return claimed!;
    });
  }

  async complete(event: NotificationEvent) {
    await db
      .update(outbox)
      .set({ status: "COMPLETED", errorMessage: null, updatedAt: dbNow })
      .where(held(event));
  }

  async fail(
    event: NotificationEvent,
    state: {
      status: "FAILED" | "PENDING";
      retryCount: number;
      delayMs: number;
    },
  ) {
    await db
      .update(outbox)
      .set({
        status: state.status,
        retryCount: state.retryCount,
        errorMessage: "REPORT_NOTIFICATION_FAILED",
        nextRetryAt: sql`clock_timestamp() + ${state.delayMs} * interval '1 millisecond'`,
        updatedAt: dbNow,
      })
      .where(held(event));
  }

  async findRecipientEmail(userId: string) {
    const [row] = await db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, userId));
    return row?.email ?? null;
  }
}
