"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { useSession } from "@/features/identity";
import { formatDateVi } from "@/shared/lib/format-vi";
import { cn } from "@/shared/lib/utils";
import { QueryProvider } from "@/shared/providers/query-provider";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { organizerOperationsApi } from "../api/organizer-operations-api";
import { EventSwitcherDialog, eventStatusMeta } from "./event-switcher-dialog";
import { GateMonitoring } from "./gate-monitoring";
import { QueryMessage, panelClass } from "./operations-shared";
import { PayoutHistoryView } from "./payout-history-view";
import { RevenueDashboard } from "./revenue-dashboard";
import { StaffManagement } from "./staff-management";

export type OperationsView = "staff" | "reports" | "monitor" | "payouts";

const navigation = [
  {
    view: "reports",
    href: "/organizer/dashboard",
    label: "Doanh thu",
  },
  {
    view: "payouts",
    href: "/organizer/payouts",
    label: "Quyết toán",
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
  const [pickerOpen, setPickerOpen] = useState(false);

  function select(id: string) {
    setSelected(id);
    setPickerOpen(false);
    window.history.replaceState(null, "", `?eventId=${id}`);
  }

  const events = useQuery({
    queryKey: ["organizer", user?.id, "operation-events"],
    queryFn: ({ signal }) => organizerOperationsApi.events(signal),
    retry: false,
    enabled: !isLoading && (!user || user.role === "ORGANIZER"),
    staleTime: 0,
  });

  const isPayouts = view === "payouts";
  const eventId = selected || events.data?.[0]?.id || "";
  const event = events.data?.find((item) => item.id === eventId);
  const title = navigation.find((item) => item.view === view)!.label;
  const statusInfo = event ? eventStatusMeta(event.status) : null;
  const eventSubtitle = event
    ? [
        event.startTime ? formatDateVi(event.startTime) : "",
        event.city || "",
        "Vận hành sự kiện",
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  if (!isLoading && user && user.role !== "ORGANIZER") {
    return (
      <div
        data-organizer-operations
        className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6"
      >
        <p role="alert" className={panelClass}>
          Bạn cần đăng nhập bằng tài khoản Ban tổ chức để mở trang này.
        </p>
      </div>
    );
  }

  return (
    <div data-organizer-operations>
      <div className="mx-auto max-w-[1200px] space-y-4 px-4 py-6 sm:px-6 sm:py-8">
        <div className="space-y-4">
          <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1">
              {isPayouts ? (
                <>
                  <h1 className="text-[28px] font-semibold tracking-tight">
                    Quyết toán chi trả
                  </h1>
                  <p className="text-[13px] text-muted-foreground">
                    Theo dõi đối soát và chi trả toàn bộ sự kiện của bạn
                  </p>
                </>
              ) : event ? (
                <>
                  <div className="flex flex-wrap items-center gap-3">
                    <h1 className="text-[28px] font-semibold tracking-tight">
                      {event.title}
                    </h1>
                    {event.status && statusInfo && (
                      <Badge variant={statusInfo.variant}>
                        {statusInfo.label}
                      </Badge>
                    )}
                  </div>
                  <p className="text-[13px] text-muted-foreground">
                    {eventSubtitle}
                  </p>
                </>
              ) : (
                <h1 className="text-[28px] font-semibold tracking-tight">
                  Vận hành
                </h1>
              )}
            </div>

            {!isPayouts && Boolean(events.data?.length) && (
              <Button
                type="button"
                variant="surface"
                onClick={() => setPickerOpen(true)}
                className="self-start sm:self-auto"
              >
                <span>Đổi sự kiện ({events.data!.length})</span>
                <ChevronDown aria-hidden="true" className="size-4" />
              </Button>
            )}
          </header>

          <nav
            aria-label="Vận hành sự kiện"
            className="flex items-center gap-4 overflow-x-auto border-b border-control-border/60 sm:gap-8"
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

        {isPayouts ? (
          <section aria-label={title}>
            <PayoutHistoryView />
          </section>
        ) : (
          <>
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
          </>
        )}
      </div>

      {pickerOpen && events.data && (
        <EventSwitcherDialog
          events={events.data}
          activeEventId={eventId}
          onSelect={select}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </div>
  );
}
