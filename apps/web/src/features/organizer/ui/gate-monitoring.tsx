"use client";
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useSession } from "@/features/identity";
import { Button } from "@/shared/ui/button";
import { cn } from "@/shared/lib/utils";
import { formatNumberVi } from "@/shared/lib/format-vi";
import { organizerOperationsApi as api } from "../api/organizer-operations-api";
import { checkInPercent, scanRejection } from "../domain/operations";
import {
  panelClass,
  sectionTitleClass,
  QueryMessage,
  clock,
  vietnamDate,
  Pagination,
} from "./operations-shared";

const RECENT = 5;
const POLL_MS = 5000;

export function GateMonitoring({ eventId }: { eventId: string }) {
  const { user } = useSession();
  const [page, setPage] = useState(1);
  const [showAll, setShowAll] = useState(false);
  const query = useQuery({
    queryKey: ["organizer", user?.id, eventId, "gate-monitor"],
    queryFn: ({ signal }) => api.monitor(eventId, signal),
    retry: false,
    // Mất mạng phải thành lỗi để hiện cảnh báo, không tạm dừng trong im lặng.
    networkMode: "always",
    refetchInterval: (q) =>
      Math.max(POLL_MS, q.state.data?.suggestedPollIntervalMs || POLL_MS),
    refetchIntervalInBackground: false,
  });
  const history = useQuery({
    queryKey: ["organizer", user?.id, eventId, "checkins", page],
    queryFn: ({ signal }) => api.checkins(eventId, page, signal),
    retry: false,
    networkMode: "always",
    placeholderData: keepPreviousData,
    refetchInterval: page === 1 ? POLL_MS : false,
    refetchIntervalInBackground: false,
  });
  const data = query.data;
  const summary = data?.summary;
  const percent = summary
    ? checkInPercent(summary.checkedInTickets, summary.validTickets)
    : 0;
  const scans = history.data?.data ?? [];
  const shown = showAll ? scans : scans.slice(0, RECENT);
  const gateName = (id: string | null) =>
    data?.gates.find((g) => g.gateId === id)?.gateName || "Chưa xác định cổng";
  // Đang tải lại sau lỗi đầu tiên thì giữ thông báo, không nháy về "Đang tải".
  const firstLoadFailed = !data && query.errorUpdateCount > 0;
  return (
    <div className="space-y-4">
      <QueryMessage
        loading={!data && !firstLoadFailed}
        error={
          firstLoadFailed
            ? (query.error ?? new Error("Đang thử kết nối lại..."))
            : null
        }
        retry={() => void query.refetch()}
      />
      {data && (query.error || history.error) && (
        <p role="alert" className={cn(panelClass, "text-destructive")}>
          Mất kết nối cập nhật. Dữ liệu bên dưới có thể đã cũ.
        </p>
      )}
      {data && summary && (
        <>
          <section
            className={`${panelClass} space-y-4`}
            aria-label="Tổng quan vào cổng"
          >
            <div>
              <h2 className="text-[13px] text-muted-foreground">Đã vào cổng</h2>
              <p className="text-[28px] font-semibold tracking-tight tabular-nums">
                {formatNumberVi(summary.checkedInTickets)} /{" "}
                {formatNumberVi(summary.validTickets)} vé
              </p>
            </div>
            <div
              role="progressbar"
              aria-label="Tỷ lệ vé đã vào cổng"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(percent)}
              className="h-4 overflow-hidden rounded-full bg-field"
            >
              <div
                className="h-full bg-success"
                style={{ width: `${percent}%` }}
              />
            </div>
            <p className="text-[13px] text-muted-foreground">
              Tự cập nhật · lúc {clock(data.generatedAt)} · Còn{" "}
              {formatNumberVi(summary.remainingTickets)} vé chưa vào
            </p>
          </section>
          <section className={panelClass} aria-label="Theo cổng">
            <h2 className={sectionTitleClass}>Theo cổng</h2>
            <ul className="divide-y divide-border">
              {data.gates.map((gate, i) => (
                <li
                  key={gate.gateId || `unknown-${i}`}
                  className="flex items-center justify-between gap-4 py-4"
                >
                  <div className="min-w-0">
                    <h3 className="font-semibold wrap-anywhere">
                      {gate.gateName || "Chưa xác định cổng"}
                    </h3>
                    <p className="text-[13px] text-muted-foreground">
                      {gate.activeAssignedStaff} nhân viên
                      {gate.lastScanAt
                        ? ` · lượt gần nhất ${clock(gate.lastScanAt)}`
                        : ""}
                    </p>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <p className="font-semibold">
                      {formatNumberVi(gate.checkedInTickets)} vé
                    </p>
                    <p
                      className={cn(
                        "text-[13px]",
                        gate.rejectedAttempts
                          ? "text-destructive"
                          : "text-muted-foreground",
                      )}
                    >
                      {formatNumberVi(gate.rejectedAttempts)} lượt từ chối
                    </p>
                  </div>
                </li>
              ))}
            </ul>
            {!data.gates.length && (
              <p className="py-4 text-[13px] text-muted-foreground">
                Chưa có cổng vào cho sự kiện này.
              </p>
            )}
          </section>
        </>
      )}
      {history.error && !history.data && (
        <>
          <QueryMessage
            loading={false}
            error={history.error}
            retry={() => void history.refetch()}
          />
          {page > 1 && (
            <Button variant="link" onClick={() => setPage(1)}>
              Về trang đầu
            </Button>
          )}
        </>
      )}
      {history.data && (
        <section className={panelClass}>
          <h2 id="recent-scans" className={sectionTitleClass}>
            Lượt quét gần đây
          </h2>
          <ul aria-labelledby="recent-scans" className="divide-y divide-border">
            {shown.map((scan) => (
              <li
                key={scan.id}
                className="flex items-center justify-between gap-4 py-4"
              >
                <div className="min-w-0">
                  <p
                    className={cn(
                      "font-semibold",
                      scan.outcome === "SUCCESS"
                        ? "text-success"
                        : "text-destructive",
                    )}
                  >
                    {scan.outcome === "SUCCESS"
                      ? "Vào cổng thành công"
                      : scanRejection(scan.errorCode ?? "")}
                  </p>
                  <p className="text-[13px] wrap-anywhere text-muted-foreground">
                    {gateName(scan.gateId)} · {scan.staffName || "Không rõ"} ·{" "}
                    {scan.method === "MANUAL" ? "Thủ công" : "Quét mã QR"}
                  </p>
                </div>
                <p className="shrink-0 text-right text-[13px] text-muted-foreground tabular-nums">
                  {clock(scan.checkedInAt)}
                  <br />
                  {vietnamDate(scan.checkedInAt)}
                </p>
              </li>
            ))}
          </ul>
          {!scans.length && (
            <p className="py-4 text-[15px] text-muted-foreground">
              Chưa ghi nhận lượt quét.
            </p>
          )}
          {!showAll && (scans.length > RECENT || history.data.meta.hasMore) && (
            <Button variant="link" onClick={() => setShowAll(true)}>
              Xem tất cả
            </Button>
          )}
          {showAll && (
            <Pagination
              meta={history.data.meta}
              busy={history.isFetching}
              onPage={setPage}
            />
          )}
        </section>
      )}
    </div>
  );
}
