"use client";
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useSession } from "@/features/identity";
import { ApiError } from "@/shared/api/client";
import { Button } from "@/shared/ui/button";
import { cn } from "@/shared/lib/utils";
import { formatNumberVi } from "@/shared/lib/format-vi";
import {
  organizerOperationsApi as api,
  operationsError,
} from "../api/organizer-operations-api";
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

/** Hết phiên hoặc mất quyền: tải lại cũng vô ích cho tới khi người dùng xử lý. */
const isDenied = (error: unknown) =>
  error instanceof ApiError && [401, 403, 404].includes(error.status);

/**
 * React Query xóa lỗi trong lúc tải lại khi chưa có dữ liệu. Giữ lỗi gần nhất
 * để thông báo không nhấp nháy theo chu kỳ.
 */
function useSteadyError(error: unknown, hasData: boolean) {
  const [last, setLast] = useState<unknown>(null);
  if (error && error !== last) setLast(error);
  if (hasData && !error && last) setLast(null);
  return error ?? (hasData ? null : last);
}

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
      isDenied(q.state.error)
        ? false
        : Math.max(POLL_MS, q.state.data?.suggestedPollIntervalMs || POLL_MS),
    refetchIntervalInBackground: false,
  });
  const history = useQuery({
    queryKey: ["organizer", user?.id, eventId, "checkins", page],
    queryFn: ({ signal }) => api.checkins(eventId, page, signal),
    retry: false,
    networkMode: "always",
    placeholderData: keepPreviousData,
    refetchInterval: (q) =>
      page === 1 && !isDenied(q.state.error) ? POLL_MS : false,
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
  const monitorError = useSteadyError(query.error, Boolean(data));
  const historyError = useSteadyError(history.error, Boolean(history.data));
  const failure = query.error ?? history.error;
  const disconnected =
    !(failure instanceof ApiError) ||
    failure.status === 0 ||
    failure.status >= 500;
  function retry() {
    void query.refetch();
    void history.refetch();
  }
  return (
    <div className="space-y-4">
      <QueryMessage
        loading={!data && !monitorError}
        error={data ? null : monitorError}
        retry={retry}
      />
      {data && failure && (
        <div className={`${panelClass} space-y-4`}>
          <p role="alert" className="text-destructive">
            {disconnected
              ? "Mất kết nối cập nhật. Dữ liệu bên dưới có thể đã cũ."
              : operationsError(failure)}
          </p>
          {!disconnected && (
            <Button variant="outline" onClick={retry}>
              Thử lại
            </Button>
          )}
        </div>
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
                        ? ` · lượt gần nhất ${clock(gate.lastScanAt)} ${vietnamDate(gate.lastScanAt)}`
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
      {Boolean(historyError) && !history.data && (
        <>
          <QueryMessage
            loading={false}
            error={historyError}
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
