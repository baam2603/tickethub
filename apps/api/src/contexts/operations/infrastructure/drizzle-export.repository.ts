import { and, asc, desc, eq, inArray, lte, or, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "../../../database/db";
import { outbox, reportExports, users } from "../../../database/schema";
import type { ExportRepository } from "../domain/operations.ports";
import type { Page } from "../domain/operations.schemas";
import type { ExportJob, NewExportJob } from "../domain/report.models";
import { REPORT_READY } from "./report-events";

const withExpiry = {
  expired: sql<boolean>`${reportExports.expiresAt} <= clock_timestamp()`,
};
const dbNow = sql`date_trunc('milliseconds', clock_timestamp())`;

export class DrizzleExportRepository implements ExportRepository {
  create(
    { requestedBy, organizerId, eventId, format, period }: NewExportJob,
    queueLimit: number,
  ) {
    return db.transaction(async (tx) => {
      // Khóa người dùng để hai yêu cầu cùng lúc không vượt giới hạn.
      await tx
        .select()
        .from(users)
        .where(eq(users.id, requestedBy))
        .for("update");
      const pending = await tx
        .select({ id: reportExports.id })
        .from(reportExports)
        .where(
          and(
            eq(reportExports.requestedBy, requestedBy),
            inArray(reportExports.status, ["PENDING", "PROCESSING"]),
          ),
        );
      if (pending.length >= queueLimit) return null;
      const [job] = await tx
        .insert(reportExports)
        .values({
          requestedBy,
          organizerId,
          eventId,
          format,
          ticketTypeId: period.ticketTypeId ?? null,
          voucherCode: period.voucherCode ?? null,
          fromDate: period.fromDate ?? null,
          toDate: period.toDate ?? null,
        })
        .returning({
          id: reportExports.id,
          status: reportExports.status,
          format: reportExports.format,
          createdAt: reportExports.createdAt,
          ticketTypeId: reportExports.ticketTypeId,
          voucherCode: reportExports.voucherCode,
          fromDate: reportExports.fromDate,
          toDate: reportExports.toDate,
        });
      return job!;
    });
  }

  async list(
    requestedBy: string,
    organizerId: string,
    eventId: string,
    page: Page,
  ) {
    const rows = await db
      .select({ job: reportExports, ...withExpiry })
      .from(reportExports)
      .where(
        and(
          eq(reportExports.eventId, eventId),
          eq(reportExports.organizerId, organizerId),
          eq(reportExports.requestedBy, requestedBy),
        ),
      )
      .orderBy(desc(reportExports.createdAt), desc(reportExports.id))
      .limit(page.limit + 1)
      .offset((page.page - 1) * page.limit);
    return rows.map(({ job, expired }) => ({ ...job, expired }));
  }

  async find(exportId: string) {
    const [row] = await db
      .select({ job: reportExports, ...withExpiry })
      .from(reportExports)
      .where(eq(reportExports.id, exportId));
    return row ? { ...row.job, expired: row.expired } : null;
  }

  claim(exportId?: string) {
    return db.transaction(async (tx) => {
      const [found] = await tx
        .select()
        .from(reportExports)
        .where(
          and(
            exportId ? eq(reportExports.id, exportId) : undefined,
            lte(reportExports.nextRetryAt, sql`clock_timestamp()`),
            or(
              eq(reportExports.status, "PENDING"),
              and(
                eq(reportExports.status, "PROCESSING"),
                lte(
                  reportExports.updatedAt,
                  sql`clock_timestamp() - interval '5 minutes'`,
                ),
              ),
            ),
          ),
        )
        .orderBy(asc(reportExports.createdAt))
        .limit(1)
        .for("update", { skipLocked: true });
      if (!found) return null;
      const [claimed] = await tx
        .update(reportExports)
        .set({
          status: "PROCESSING",
          attemptId: randomUUID(),
          updatedAt: dbNow,
        })
        .where(eq(reportExports.id, found.id))
        .returning();
      return claimed!;
    });
  }

  complete(job: ExportJob, fileName: string) {
    return db.transaction(async (tx) => {
      const updated = await tx
        .update(reportExports)
        .set({
          status: "COMPLETED",
          fileName,
          errorMessage: null,
          expiresAt: sql`clock_timestamp() + interval '24 hours'`,
          updatedAt: dbNow,
        })
        .where(
          and(
            eq(reportExports.id, job.id),
            eq(reportExports.attemptId, job.attemptId!),
            eq(reportExports.status, "PROCESSING"),
          ),
        )
        .returning({ id: reportExports.id });
      if (!updated.length) return false;
      await tx
        .insert(outbox)
        .values({
          id: job.id,
          eventType: REPORT_READY,
          payload: { exportId: job.id },
        })
        .onConflictDoNothing();
      return true;
    });
  }

  async fail(
    job: ExportJob,
    state: {
      status: "FAILED" | "PENDING";
      retryCount: number;
      errorCode: string;
      delayMs: number;
    },
  ) {
    await db
      .update(reportExports)
      .set({
        status: state.status,
        retryCount: state.retryCount,
        errorMessage: state.errorCode,
        nextRetryAt: sql`clock_timestamp() + ${state.delayMs} * interval '1 millisecond'`,
        updatedAt: dbNow,
      })
      .where(
        and(
          eq(reportExports.id, job.id),
          eq(reportExports.attemptId, job.attemptId!),
        ),
      );
  }

  listExpired() {
    return db
      .select()
      .from(reportExports)
      .where(
        and(
          eq(reportExports.status, "COMPLETED"),
          lte(reportExports.expiresAt, sql`clock_timestamp()`),
        ),
      )
      .limit(100);
  }

  async markExpired(exportId: string) {
    await db
      .update(reportExports)
      .set({ status: "EXPIRED", fileName: null, updatedAt: dbNow })
      .where(eq(reportExports.id, exportId));
  }
}
