"use client";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/features/identity";
import { Button } from "@/shared/ui/button";
import { CustomSelect } from "@/shared/ui/custom-select";
import {
  organizerOperationsApi as api,
  operationsError,
} from "../api/organizer-operations-api";
import {
  isExportPending,
  type ExportJob,
  type ReportPeriod,
} from "../domain/operations";
import {
  PickerField,
  day,
  OperationsDialog,
  QueryMessage,
  Pagination,
} from "./operations-shared";
import { formatDateTimeVi } from "@/shared/lib/format-vi";
const labels: Record<ExportJob["status"], string> = {
  PENDING: "Đang chờ xử lý",
  PROCESSING: "Đang tạo tệp",
  COMPLETED: "Đã hoàn tất",
  FAILED: "Xuất thất bại",
  EXPIRED: "Đã hết hạn",
};
type Props = {
  eventId: string;
  period: ReportPeriod;
  ticketTypes: { id: string; name: string }[];
};

export function ReportExports(props: Props) {
  // Email báo xuất xong dẫn tới ?exportId=: mở sẵn danh sách tệp.
  const [open, setOpen] = useState(
    () =>
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).has("exportId"),
  );
  return (
    <>
      <Button className="w-full sm:w-auto" onClick={() => setOpen(true)}>
        Xuất báo cáo
      </Button>
      {open && <ExportDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function ExportDialog({
  onClose,
  eventId,
  period,
  ticketTypes,
}: Props & { onClose: () => void }) {
  const { user } = useSession();
  const cache = useQueryClient();
  const [page, setPage] = useState(1);
  const [format, setFormat] = useState<"csv" | "xlsx">("csv");
  const prefix = ["organizer", user?.id, eventId, "exports"];
  const jobs = useQuery({
    queryKey: [...prefix, page],
    queryFn: ({ signal }) => api.exports(eventId, page, signal),
    staleTime: 0,
    retry: false,
    refetchInterval: (q) =>
      q.state.data?.data.some((job) => isExportPending(job.status))
        ? 3000
        : false,
  });
  const create = useMutation({
    mutationFn: (input: { period: ReportPeriod; format: "csv" | "xlsx" }) =>
      api.createExport(eventId, input.period, input.format),
    onSuccess: async () => {
      setPage(1);
      await cache.invalidateQueries({ queryKey: prefix });
    },
  });
  const download = useMutation({
    mutationFn: async (job: ExportJob) => {
      const latest = await api.exportJob(eventId, job.id);
      if (latest.status === "EXPIRED")
        throw new Error("Tệp báo cáo đã hết hạn. Vui lòng tạo báo cáo mới.");
      if (latest.status !== "COMPLETED")
        throw new Error("Báo cáo chưa hoàn tất. Vui lòng thử lại.");
      const blob = await api.downloadExport(eventId, job.id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `event-report-${job.id}.${job.format}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    onError: () => {
      void cache.invalidateQueries({ queryKey: prefix });
    },
  });
  return (
    <OperationsDialog
      title="Xuất báo cáo"
      description="Tệp được tạo theo kỳ và bộ lọc đang xem."
      onClose={onClose}
    >
      <div className="grid gap-4">
        <PickerField label="Định dạng báo cáo">
          <CustomSelect
            ariaLabel="Định dạng báo cáo"
            value={format}
            disabled={create.isPending}
            onChange={(value) => setFormat(value as "csv" | "xlsx")}
            options={[
              { value: "csv", label: "CSV" },
              { value: "xlsx", label: "Excel (.xlsx)" },
            ]}
            className="w-full"
          />
        </PickerField>
        <Button
          disabled={create.isPending}
          onClick={() => create.mutate({ period: { ...period }, format })}
        >
          {create.isPending ? "Đang gửi yêu cầu..." : "Tạo tệp"}
        </Button>
        {create.isSuccess && (
          <p role="status" className="text-[15px] text-primary">
            Đã gửi yêu cầu xuất báo cáo. Trạng thái sẽ tự cập nhật.
          </p>
        )}
        {(create.error || download.error) && (
          <p role="alert" className="text-[15px] text-destructive">
            {operationsError(create.error || download.error)}
          </p>
        )}
        <QueryMessage
          loading={jobs.isPending}
          error={jobs.error}
          retry={() => void jobs.refetch()}
        />
        {jobs.data && (
          <div>
            <ul aria-label="Tệp đã tạo" className="divide-y divide-border">
              {jobs.data.data.map((job) => (
                <li key={job.id} className="grid gap-2 py-4">
                  <p className="font-semibold">
                    {job.format.toUpperCase()} ·{" "}
                    <span role="status">{labels[job.status]}</span>
                  </p>
                  <p className="text-[13px] text-muted-foreground">
                    {formatDateTimeVi(job.createdAt)} ·{" "}
                    {job.fromDate ? day(job.fromDate) : "Tất cả ngày"}
                    {job.toDate ? ` đến ${day(job.toDate)}` : ""}
                    {job.ticketTypeId
                      ? ` · Hạng vé: ${ticketTypes.find((type) => type.id === job.ticketTypeId)?.name || "Không còn trong danh sách"}`
                      : ""}
                    {job.voucherCode ? ` · Voucher: ${job.voucherCode}` : ""}
                  </p>
                  {job.expiresAt && (
                    <p className="text-[13px] text-muted-foreground">
                      Hạn tải: {formatDateTimeVi(job.expiresAt)}
                    </p>
                  )}
                  {job.status === "FAILED" && (
                    <p className="text-[13px] text-destructive">
                      Vui lòng tạo yêu cầu mới.
                    </p>
                  )}
                  {job.status === "COMPLETED" && (
                    <Button
                      variant="outline"
                      aria-label={`Tải báo cáo ${job.format.toUpperCase()}, tạo lúc ${formatDateTimeVi(job.createdAt)}`}
                      disabled={download.isPending}
                      onClick={() => download.mutate(job)}
                    >
                      {download.isPending && download.variables?.id === job.id
                        ? "Đang tải..."
                        : "Tải báo cáo"}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            {!jobs.data.data.length && (
              <p className="text-[15px] text-muted-foreground">
                Chưa có yêu cầu xuất báo cáo.
              </p>
            )}
            <Pagination
              meta={jobs.data.meta}
              busy={jobs.isFetching}
              onPage={setPage}
            />
          </div>
        )}
      </div>
    </OperationsDialog>
  );
}
