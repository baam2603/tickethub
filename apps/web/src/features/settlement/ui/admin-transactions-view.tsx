"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { RefundStatus, TransactionStatus } from "@tickethub/shared";
import { formatDateTimeVi, formatVndCurrency } from "@/shared/lib/format-vi";
import { Button } from "@/shared/ui/button";
import { CustomSelect } from "@/shared/ui/custom-select";
import { Input } from "@/shared/ui/input";
import { PageNavigation } from "@/shared/ui/page-navigation";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/ui/table";
import { getAdminTransactions } from "../api/settlement-api";

const paymentLabels: Record<TransactionStatus, string> = {
  PENDING: "Chờ thanh toán",
  SUCCESS: "Thành công",
  FAILED: "Thất bại",
};

const refundLabels: Record<RefundStatus, string> = {
  PENDING: "Chờ xử lý",
  PROCESSING: "Đang xử lý",
  COMPLETED: "Đã hoàn tiền",
  FAILED: "Hoàn tiền thất bại",
};

const statusOptions = [
  { value: "", label: "Tất cả" },
  ...Object.entries(paymentLabels).map(([value, label]) => ({ value, label })),
];

export function AdminTransactionsView() {
  const [input, setInput] = useState("");
  const [filters, setFilters] = useState({ q: "", status: "" });
  const [page, setPage] = useState(1);
  const transactions = useQuery({
    queryKey: ["adminTransactions", filters, page],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ page: String(page) });
      if (filters.q) params.set("q", filters.q);
      if (filters.status) params.set("status", filters.status);
      return getAdminTransactions(params, signal);
    },
    refetchInterval: (query) => (query.state.error ? false : 15_000),
    retry: false,
  });
  const data = transactions.data;

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">Giao dịch thanh toán</h2>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setFilters((prev) => ({ ...prev, q: input.trim() }));
          setPage(1);
        }}
      >
        <label className="grid min-w-0 flex-1 gap-1.5 text-sm sm:max-w-sm">
          Mã đơn hoặc mã VNPay
          <Input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            maxLength={100}
          />
        </label>
        <div className="grid gap-1.5 text-sm">
          <label htmlFor="admin-tx-status">Trạng thái thanh toán</label>
          <CustomSelect
            id="admin-tx-status"
            ariaLabel="Trạng thái thanh toán"
            value={filters.status}
            onChange={(next) => {
              setFilters((prev) => ({ ...prev, status: next }));
              setPage(1);
            }}
            options={statusOptions}
            className="w-48"
          />
        </div>
        <Button variant="outline">Áp dụng</Button>
        {(filters.q || filters.status) && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setInput("");
              setFilters({ q: "", status: "" });
              setPage(1);
            }}
          >
            Xóa bộ lọc
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          disabled={transactions.isFetching}
          onClick={() => void transactions.refetch()}
        >
          Làm mới
        </Button>
      </form>

      {transactions.isPending && <p role="status">Đang tải giao dịch...</p>}
      {transactions.isError && (
        <p role="alert" className="text-destructive">
          {data
            ? "Không thể cập nhật. Bảng đang hiển thị dữ liệu lần tải trước."
            : "Không tải được giao dịch. Hãy bấm Làm mới để thử lại."}
        </p>
      )}
      {data && (
        <>
          <p className="text-sm text-muted-foreground">
            Tự làm mới mỗi 15 giây khi đang mở tab.
          </p>
          <div className="rounded-md border bg-background">
            <Table aria-label="Giao dịch thanh toán">
              <TableHeader>
                <TableRow>
                  <TableHead>Đơn hàng / sự kiện</TableHead>
                  <TableHead>Mã VNPay</TableHead>
                  <TableHead>Số tiền</TableHead>
                  <TableHead>Thanh toán</TableHead>
                  <TableHead>Hoàn tiền theo đơn</TableHead>
                  <TableHead>Thời điểm</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((row) => {
                  const amounts = Object.entries(row.refundAmounts).filter(
                    (entry): entry is [RefundStatus, number] =>
                      entry[1] !== null,
                  );
                  return (
                    <TableRow key={row.id}>
                      <TableCell>
                        {row.orderCode}
                        <div className="whitespace-normal text-muted-foreground">
                          {row.eventTitle}
                        </div>
                      </TableCell>
                      <TableCell>
                        {row.transactionRef}
                        {row.providerTxNumber && (
                          <div className="text-muted-foreground">
                            {row.providerTxNumber}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>{formatVndCurrency(row.amount)}</TableCell>
                      <TableCell
                        className={
                          row.status === "SUCCESS"
                            ? "text-success"
                            : row.status === "FAILED"
                              ? "text-destructive"
                              : "text-muted-foreground"
                        }
                      >
                        {paymentLabels[row.status] ?? row.status}
                      </TableCell>
                      <TableCell>
                        {amounts.length === 0 ? (
                          "Chưa có yêu cầu"
                        ) : (
                          <ul className="space-y-1">
                            {amounts.map(([state, amount]) => (
                              <li key={state}>
                                {refundLabels[state]} ·{" "}
                                {formatVndCurrency(amount)}
                              </li>
                            ))}
                          </ul>
                        )}
                      </TableCell>
                      <TableCell>
                        {formatDateTimeVi(row.payDate ?? row.createdAt)}
                      </TableCell>
                    </TableRow>
                  );
                })}
                {data.items.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6}>
                      Không có giao dịch phù hợp.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          <PageNavigation
            page={data.meta.page}
            hasMore={data.meta.hasMore}
            onChange={setPage}
          />
        </>
      )}
    </div>
  );
}
