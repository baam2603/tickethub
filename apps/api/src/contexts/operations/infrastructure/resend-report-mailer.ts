import { env } from "../../../config/env.config";
import type { ReportMailer } from "../domain/operations.ports";
import type { ReportEmail } from "../domain/report.models";

export class ResendReportMailer implements ReportMailer {
  /** Chỉ gửi khi cấu hình production được bật rõ ràng. */
  webOrigin() {
    if (
      process.env.ENABLE_REPORT_EMAIL_DELIVERY !== "true" ||
      process.env.ENABLE_REAL_EMAIL !== "true" ||
      process.env.EMAIL_WORKER_MODE !== "live"
    )
      return null;
    const web = new URL(process.env.REPORT_WEB_URL ?? "");
    if (
      web.username ||
      web.password ||
      (env.NODE_ENV === "production" && web.protocol !== "https:") ||
      !["http:", "https:"].includes(web.protocol)
    )
      throw new Error("INVALID_REPORT_WEB_URL");
    if (
      !env.RESEND_API_KEY ||
      !env.EMAIL_FROM ||
      (env.NODE_ENV === "production" && env.EMAIL_FROM.includes("resend.dev"))
    )
      throw new Error("REPORT_EMAIL_NOT_CONFIGURED");
    return web.origin;
  }

  async send({ idempotencyKey, to, subject, text }: ReportEmail) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({ from: env.EMAIL_FROM, to, subject, text }),
      signal: AbortSignal.timeout(10000),
      redirect: "error",
    });
    if (!response.ok) throw new Error("REPORT_EMAIL_PROVIDER_FAILED");
    const result: unknown = await response.json();
    if (
      !result ||
      typeof result !== "object" ||
      !("id" in result) ||
      typeof result.id !== "string"
    )
      throw new Error("REPORT_EMAIL_PROVIDER_FAILED");
  }
}
