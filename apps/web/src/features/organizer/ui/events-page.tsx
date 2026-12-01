"use client";

import { Suspense } from "react";
import { QueryProvider } from "@/shared/providers/query-provider";

import { EventPromotionDialog } from "./event-promotion-dialog";
import { EventsHeader } from "./events-header";
import { EventsSummaryStrip } from "./events-summary-strip";
import { EventsToolbar } from "./events-toolbar";
import { EventsTableViews } from "./events-table-views";
import { useOrganizerEventsScreen } from "./use-organizer-events-screen";

function OrganizerEventsContent() {
  const vm = useOrganizerEventsScreen();

  return (
    <div className="mx-auto max-w-[1200px] space-y-4 px-4 py-6 sm:px-6">
      <EventsHeader />
      <EventsSummaryStrip vm={vm} />
      <EventsToolbar vm={vm} />
      <EventsTableViews vm={vm} />
      <EventPromotionDialog
        key={vm.promotingEvent?.id ?? "closed"}
        event={vm.promotingEvent}
        onClose={() => vm.setPromotingEvent(null)}
      />
    </div>
  );
}

export function OrganizerEventsPage() {
  return (
    <QueryProvider>
      <Suspense
        fallback={
          <div className="mx-auto max-w-[1200px] px-4 py-6 text-[13px] text-muted-foreground sm:px-6">
            Đang tải trang sự kiện...
          </div>
        }
      >
        <OrganizerEventsContent />
      </Suspense>
    </QueryProvider>
  );
}
