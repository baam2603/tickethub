"use client";

import { useSession } from "@/features/identity";
import { CustomSelect } from "@/shared/ui/custom-select";
import { cn } from "@/shared/lib/utils";
import { QueryProvider } from "@/shared/providers/query-provider";
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { organizerOperationsApi } from "../api/organizer-operations-api";
import { QueryMessage, panelClass } from "./operations-shared";
import { StaffManagement } from "./staff-management";
import { RevenueDashboard } from "./revenue-dashboard";
import { GateMonitoring } from "./gate-monitoring";

export type OperationsView = "staff" | "reports" | "monitor";
const navigation = [
  {
    view: "reports",
    href: "/organizer/dashboard",
    label: "Doanh thu",
  },
  {
    view: "staff",
    href: "/organizer/staff",
    label: "Nhân viên",
  },
  {
    view: "monitor",
    href: "/organizer/gate-monitor",
    label: "Giám sát cổng",
  },
] as const;

type OperationsPageProps = {
  view: OperationsView;
  initialEventId?: string;
};

export function OrganizerOperationsPage(props: OperationsPageProps) {
  return (
    <QueryProvider>
      <OperationsContent {...props} />
    </QueryProvider>
  );
}

function OperationsContent({ view, initialEventId = "" }: OperationsPageProps) {
  const { user, isLoading } = useSession();
  const [selected, setSelected] = useState(initialEventId);
  function select(id: string) {
    setSelected(id);
    window.history.replaceState(null, "", `?eventId=${id}`);
  }
  const events = useQuery({
    queryKey: ["organizer", user?.id, "operation-events"],
    queryFn: ({ signal }) => organizerOperationsApi.events(signal),
    retry: false,
    enabled: !isLoading && (!user || user.role === "ORGANIZER"),
    staleTime: 0,
  });
  const eventId = selected || events.data?.[0]?.id || "";
  const event = events.data?.find((item) => item.id === eventId);
  const title = navigation.find((item) => item.view === view)!.label;
  if (!isLoading && user && user.role !== "ORGANIZER")
    return (
      <div data-organizer-operations className="mx-auto max-w-4xl px-4 py-8">
        <p role="alert" className={panelClass}>
          Bạn cần đăng nhập bằng tài khoản Ban tổ chức để mở trang này.
        </p>
      </div>
    );
  return (
    <div data-organizer-operations>
      <div className="mx-auto max-w-4xl space-y-4 px-4 py-8 sm:px-6 sm:py-12">
        <div className="space-y-4">
          <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <h1 className="text-[28px] font-semibold tracking-tight">
              Vận hành
            </h1>
            {Boolean(events.data?.length) && (
              <div className="grid w-full min-w-0 gap-2 sm:max-w-xs">
                <span className="text-[13px] font-semibold">Sự kiện</span>
                <CustomSelect
                  ariaLabel="Sự kiện"
                  placeholder="Chọn sự kiện"
                  value={eventId}
                  onChange={select}
                  options={(events.data ?? []).map(({ id, title }) => ({
                    value: id,
                    label: title,
                  }))}
                  surface
                  align="end"
                  className="w-full [&_[role=listbox]]:min-w-0"
                />
              </div>
            )}
          </header>
          <nav
            aria-label="Vận hành sự kiện"
            className="flex items-center gap-4 border-b border-control-border/60 sm:gap-8"
          >
            {navigation.map((item) => (
              <Link
                key={item.view}
                href={eventId ? `${item.href}?eventId=${eventId}` : item.href}
                aria-current={view === item.view ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center border-b-2 text-[13px] font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-ring sm:text-[15px]",
                  view === item.view
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
        <QueryMessage
          loading={events.isPending}
          error={events.error}
          retry={() => void events.refetch()}
        />
        {events.data && events.data.length === 0 && (
          <p className={panelClass}>
            Bạn chưa có sự kiện.{" "}
            <Link href="/organizer/events/new" className="underline">
              Tạo sự kiện đầu tiên
            </Link>
            .
          </p>
        )}
        {!events.isPending && !events.error && eventId && !event && (
          <p role="alert" className={panelClass}>
            Sự kiện không thuộc danh sách quản lý của bạn.
          </p>
        )}
        {event && (
          <section key={event.id} aria-label={title}>
            {view === "staff" ? (
              <StaffManagement eventId={event.id} />
            ) : view === "reports" ? (
              <RevenueDashboard eventId={event.id} />
            ) : (
              <GateMonitoring eventId={event.id} />
            )}
          </section>
        )}
      </div>
    </div>
  );
}
