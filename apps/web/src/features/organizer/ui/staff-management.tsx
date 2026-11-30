"use client";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useSession } from "@/features/identity";
import { Button } from "@/shared/ui/button";
import { CustomSelect } from "@/shared/ui/custom-select";
import { Input } from "@/shared/ui/input";
import {
  organizerOperationsApi as api,
  operationsError,
} from "../api/organizer-operations-api";
import type { Staff } from "../domain/operations";
import {
  Field,
  panelClass,
  sectionTitleClass,
  QueryMessage,
  Pagination,
} from "./operations-shared";
import {
  CreateStaffDialog,
  CreateGateDialog,
  StaffAccountDialog,
} from "./staff-dialogs";

export function StaffManagement({ eventId }: { eventId: string }) {
  const { user } = useSession();
  const cache = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<"staff" | "gate" | Staff | null>(null);
  const [notice, setNotice] = useState("");
  const queryKey = ["organizer", user?.id, eventId, "staff"];
  const query = useQuery({
    queryKey: [...queryKey, page],
    queryFn: ({ signal }) => api.staff(eventId, page, signal),
    retry: false,
  });
  async function invalidate() {
    await cache.invalidateQueries({ queryKey });
    await cache.invalidateQueries({
      queryKey: ["organizer", user?.id, eventId, "gate-monitor"],
    });
  }
  const assign = useMutation({
    mutationFn: ({ id, gateId }: { id: string; gateId: string }) =>
      gateId ? api.assign(eventId, id, gateId) : api.unassign(eventId, id),
    onSuccess: async () => {
      setNotice("Đã cập nhật phân công sự kiện.");
      await invalidate();
    },
    // Lỗi thường do danh sách đã cũ (cổng, nhân viên vừa đổi).
    onError: invalidate,
  });
  function open(next: "staff" | "gate" | Staff) {
    setNotice("");
    setDialog(next);
  }
  async function done(message: string) {
    if (dialog === "staff") {
      setPage(1);
      setSearch("");
    }
    setDialog(null);
    setNotice(message);
    await invalidate();
  }
  const close = () => setDialog(null);
  const data = query.data;
  const paged = Boolean(data && (data.meta.page > 1 || data.meta.hasMore));
  const needle = search.trim().toLocaleLowerCase("vi");
  const items = data?.items.filter((staff) =>
    `${staff.fullName} ${staff.email}`.toLocaleLowerCase("vi").includes(needle),
  );
  return (
    <div className="space-y-4">
      <QueryMessage
        loading={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
      {notice && (
        <p role="status" className="text-[15px] text-primary">
          {notice}
        </p>
      )}
      {data && (
        <>
          <section className={`${panelClass} space-y-4`} aria-label="Nhân viên">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h2 className={sectionTitleClass}>
                {paged ? "Nhân viên" : `Nhân viên (${data.items.length})`}
              </h2>
              <Button
                className="w-full sm:w-auto"
                onClick={() => open("staff")}
              >
                Thêm nhân viên
              </Button>
            </div>
            {paged && (
              <Field label="Tìm trên trang nhân viên hiện tại">
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tên hoặc email"
                />
              </Field>
            )}
            {assign.error && (
              <p role="alert" className="text-[15px] text-destructive">
                {operationsError(assign.error)}
              </p>
            )}
            <ul className="divide-y divide-border">
              {items?.map((staff) => (
                <li
                  key={staff.id}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-4"
                >
                  <div className="min-w-0 flex-1 basis-48">
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      onClick={() => open(staff)}
                      className="flex min-h-11 max-w-full cursor-pointer items-center gap-2 rounded-full text-left font-semibold hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <span className="wrap-anywhere">{staff.fullName}</span>
                      <ChevronRight
                        aria-hidden="true"
                        className="size-4 shrink-0"
                      />
                    </button>
                    <p className="text-[13px] wrap-anywhere text-muted-foreground">
                      {staff.email}
                    </p>
                    {staff.status === "LOCKED" ? (
                      <p className="text-[13px] text-muted-foreground">
                        Đã khóa
                      </p>
                    ) : (
                      !staff.gateId && (
                        <p className="text-[13px] text-destructive">
                          Chưa phân công
                        </p>
                      )
                    )}
                  </div>
                  <CustomSelect
                    ariaLabel={`Cổng của ${staff.fullName}`}
                    value={staff.gateId || ""}
                    placeholder="Chọn cổng"
                    options={[
                      ...(staff.gateId
                        ? [{ value: "", label: "Bỏ phân công" }]
                        : []),
                      // Đã khóa thì chỉ còn bỏ phân công.
                      ...data.gates
                        .filter(
                          (gate) =>
                            staff.status === "ACTIVE" ||
                            gate.id === staff.gateId,
                        )
                        .map((gate) => ({ value: gate.id, label: gate.name })),
                    ]}
                    disabled={
                      assign.isPending ||
                      (staff.status === "LOCKED" && !staff.gateId) ||
                      !data.gates.length
                    }
                    onChange={(gateId) => {
                      if (gateId === (staff.gateId || "")) return;
                      setNotice("");
                      assign.mutate({ id: staff.id, gateId });
                    }}
                    surface
                    align="end"
                    className="w-full sm:w-48 [&_[role=listbox]]:min-w-0"
                  />
                </li>
              ))}
            </ul>
            {!items?.length && (
              <p className="py-8 text-[15px] text-muted-foreground">
                {search
                  ? "Không tìm thấy nhân viên phù hợp trên trang này."
                  : "Chưa có nhân viên."}
              </p>
            )}
            <Pagination
              meta={data.meta}
              busy={query.isFetching}
              onPage={(next) => {
                setPage(next);
                setSearch("");
              }}
            />
          </section>
          <section className={`${panelClass} space-y-4`} aria-label="Cổng vào">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h2 className={sectionTitleClass}>
                Cổng vào ({data.gates.length})
              </h2>
              <Button
                variant="outline"
                className="w-full sm:w-auto"
                onClick={() => open("gate")}
              >
                Thêm cổng
              </Button>
            </div>
            {!data.gates.length && (
              <p className="text-[13px] text-muted-foreground">
                Sự kiện chưa có cổng vào. Tạo cổng trước khi phân công nhân
                viên.
              </p>
            )}
            <ul className="divide-y divide-border">
              {data.gates.map((gate) => (
                <li
                  key={gate.id}
                  className="flex items-center justify-between gap-4 py-4"
                >
                  <div className="min-w-0">
                    <p className="font-semibold wrap-anywhere">{gate.name}</p>
                    {gate.locationDesc && (
                      <p className="text-[13px] wrap-anywhere text-muted-foreground">
                        {gate.locationDesc}
                      </p>
                    )}
                  </div>
                  <p className="shrink-0 text-[13px] text-muted-foreground">
                    {
                      data.assignments.filter(
                        (a) => a.gateId === gate.id && a.status === "ACTIVE",
                      ).length
                    }{" "}
                    nhân viên
                  </p>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
      {dialog === "staff" && (
        <CreateStaffDialog onClose={close} onDone={done} />
      )}
      {dialog === "gate" && (
        <CreateGateDialog eventId={eventId} onClose={close} onDone={done} />
      )}
      {dialog && typeof dialog === "object" && (
        <StaffAccountDialog staff={dialog} onClose={close} onDone={done} />
      )}
    </div>
  );
}
