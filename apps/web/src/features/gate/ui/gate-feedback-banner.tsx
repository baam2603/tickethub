"use client";

import { CheckCircle2, Clock, ShieldAlert, X, XCircle } from "lucide-react";
import { cn } from "@/shared/lib/utils";
import type { ScanFeedback } from "../domain/gate-rules";

/** Bang phan hoi ket qua quet hoac tra cuu dung chung cho hai che do cong. */
export function GateFeedbackBanner({
  feedback,
  onClear,
}: {
  feedback: ScanFeedback;
  onClear: () => void;
}) {
  const isWarning =
    feedback.verdict === "DUPLICATE" || feedback.verdict === "EXPIRED";
  const tone =
    feedback.verdict === "VALID"
      ? "border border-success-border bg-success-soft text-success"
      : isWarning
        ? "bg-warning-soft text-warning"
        : "bg-destructive/10 text-destructive";

  const Icon =
    feedback.verdict === "VALID"
      ? CheckCircle2
      : isWarning
        ? ShieldAlert
        : XCircle;

  return (
    <div
      role="status"
      aria-live="assertive"
      className={cn("space-y-4 rounded-2xl p-6", tone)}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <Icon aria-hidden="true" className="mt-0.5 size-6 shrink-0" />
          <div className="space-y-1">
            <p className="text-[17px] leading-snug font-semibold">
              {feedback.headline}
            </p>
            <p className="text-[15px] leading-relaxed">{feedback.detail}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClear}
          aria-label="Đóng thông báo"
          className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors duration-200 hover:bg-background/40 focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>

      {(feedback.ticketCode ||
        feedback.buyerName ||
        feedback.zoneLabel ||
        typeof feedback.latencyMs === "number") && (
        <div className="grid grid-cols-2 gap-4 border-t border-current/15 pt-4 text-[13px] sm:grid-cols-4">
          {feedback.ticketCode && (
            <div>
              <span className="block opacity-80">Mã vé</span>
              <span className="font-semibold tabular-nums break-all">
                {feedback.ticketCode}
              </span>
            </div>
          )}
          {feedback.buyerName && (
            <div>
              <span className="block opacity-80">Khách hàng</span>
              <span className="font-semibold">{feedback.buyerName}</span>
            </div>
          )}
          {feedback.zoneLabel && (
            <div>
              <span className="block opacity-80">Vị trí / Hạng vé</span>
              <span className="font-semibold">{feedback.zoneLabel}</span>
            </div>
          )}
          {typeof feedback.latencyMs === "number" && (
            <div className="inline-flex items-center gap-1 self-end">
              <Clock aria-hidden="true" className="size-4" />
              <span className="tabular-nums">{feedback.latencyMs} ms</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
