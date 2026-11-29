import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../../database/db";
import {
  adminSettlementExports as jobs,
  users,
} from "../../../database/schema";
import type { SettlementExportRepository } from "../domain/payout.ports";
import type { AdminSettlementExportQuery } from "../domain/settlement-report";

const publicJob = {
  id: jobs.id,
  status: jobs.status,
  query: jobs.query,
  createdAt: jobs.createdAt,
  expiresAt: jobs.expiresAt,
  errorCode: jobs.errorCode,
};
const dayFromNow = sql`clock_timestamp() + interval '24 hours'`;

/** Chỉ tiến trình đang giữ tác vụ mới được ghi kết quả. */
const held = (job: { id: string; claim: string }) =>
  and(
    eq(jobs.id, job.id),
    eq(jobs.status, "PROCESSING"),
    eq(jobs.claim, job.claim),
  );

export class DrizzleSettlementExportRepository implements SettlementExportRepository {
  create(
    adminId: string,
    query: AdminSettlementExportQuery,
    queueLimit: number,
  ) {
    return db.transaction(async (tx) => {
      const [admin] = await tx
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            eq(users.id, adminId),
            eq(users.status, "ACTIVE"),
            eq(users.role, "ADMIN"),
          ),
        )
        .for("update");
      if (!admin) return "NOT_ADMIN" as const;
      const pending = await tx
        .select({ id: jobs.id })
        .from(jobs)
        .where(
          and(
            eq(jobs.requestedBy, adminId),
            inArray(jobs.status, ["PENDING", "PROCESSING"]),
          ),
        );
      if (pending.length >= queueLimit) return "QUEUE_FULL" as const;
      const [job] = await tx
        .insert(jobs)
        .values({ requestedBy: adminId, query })
        .returning(publicJob);
      return job!;
    });
  }

  list(adminId: string, page: number, limit: number) {
    return db
      .select(publicJob)
      .from(jobs)
      .where(eq(jobs.requestedBy, adminId))
      .orderBy(desc(jobs.createdAt), desc(jobs.id))
      .limit(limit + 1)
      .offset((page - 1) * limit);
  }

  async find(adminId: string, id: string) {
    const [job] = await db
      .select({
        ...publicJob,
        content: jobs.content,
        expired: sql<boolean>`coalesce(${jobs.expiresAt} <= clock_timestamp(), false)`,
      })
      .from(jobs)
      .where(and(eq(jobs.requestedBy, adminId), eq(jobs.id, id)));
    if (!job) return null;
    return {
      ...job,
      content: job.content ? Buffer.from(job.content, "base64") : null,
    };
  }

  claim(maxAttempts: number) {
    const claim = randomUUID();
    return db.transaction(async (tx) => {
      // Khôi phục lease đã hết và chặn tác vụ lỗi lặp vô hạn khi worker dừng.
      await tx
        .update(jobs)
        .set({
          status: "FAILED",
          errorCode: "ATTEMPTS_EXHAUSTED",
          claim: null,
          expiresAt: dayFromNow,
        })
        .where(
          sql`${jobs.status} = 'PROCESSING' AND ${jobs.availableAt} <= clock_timestamp() AND ${jobs.attempts} >= ${maxAttempts}`,
        );
      const [next] = await tx
        .select({ id: jobs.id, query: jobs.query, attempts: jobs.attempts })
        .from(jobs)
        .where(
          sql`${jobs.status} IN ('PENDING', 'PROCESSING') AND ${jobs.availableAt} <= clock_timestamp() AND ${jobs.attempts} < ${maxAttempts}`,
        )
        .orderBy(jobs.availableAt, jobs.id)
        .limit(1)
        .for("update", { skipLocked: true });
      if (!next) return null;
      await tx
        .update(jobs)
        .set({
          status: "PROCESSING",
          claim,
          attempts: next.attempts + 1,
          availableAt: sql`clock_timestamp() + interval '5 minutes'`,
        })
        .where(eq(jobs.id, next.id));
      return { ...next, claim };
    });
  }

  async complete(job: { id: string; claim: string }, content: Buffer) {
    await db
      .update(jobs)
      .set({
        status: "COMPLETED",
        claim: null,
        errorCode: null,
        content: content.toString("base64"),
        expiresAt: dayFromNow,
      })
      .where(held(job));
  }

  async fail(
    job: { id: string; claim: string },
    state: { final: boolean; errorCode: string; delaySeconds: number },
  ) {
    await db
      .update(jobs)
      .set({
        status: state.final ? "FAILED" : "PENDING",
        claim: null,
        errorCode: state.errorCode,
        availableAt: sql`clock_timestamp() + ${state.delaySeconds} * interval '1 second'`,
        expiresAt: state.final ? dayFromNow : null,
      })
      .where(held(job));
  }

  async cleanup() {
    await db.delete(jobs).where(sql`${jobs.expiresAt} <= clock_timestamp()`);
  }
}
