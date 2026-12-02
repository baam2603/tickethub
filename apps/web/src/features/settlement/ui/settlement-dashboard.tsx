import Link from "next/link";
import { cn } from "@/shared/lib/utils";
import { AdminTransactionsView } from "./admin-transactions-view";
import { FeeSettingsView } from "./fee-settings-view";
import { PayoutView } from "./payout-view";
import { ReconciliationView } from "./reconciliation-view";

const tabs = [
  {
    view: "transactions",
    label: "Giao dịch",
    component: AdminTransactionsView,
  },
  {
    view: "reconciliations",
    label: "Đối soát",
    component: ReconciliationView,
  },
  {
    view: "payouts",
    label: "Chi trả",
    component: PayoutView,
  },
  {
    view: "fees",
    label: "Cấu hình mức phí",
    component: FeeSettingsView,
  },
] as const;

export function SettlementDashboard({ view }: { view?: string | undefined }) {
  const active = tabs.find((tab) => tab.view === view) ?? tabs[1];
  const View = active.component;

  return (
    <section className="mx-auto w-full max-w-[1200px] space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <h1 className="text-[28px] font-semibold tracking-tight text-foreground">
        Đối soát và chi trả
      </h1>

      <nav
        aria-label="Nghiệp vụ quyết toán"
        className="flex flex-wrap items-center gap-6 border-b border-control-border/60"
      >
        {tabs.map((tab) => (
          <Link
            key={tab.view}
            href={
              tab.view === "reconciliations"
                ? "/admin/dashboard"
                : `/admin/dashboard?view=${tab.view}`
            }
            aria-current={tab === active ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 items-center border-b-2 text-[15px] font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none",
              tab === active
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
          </Link>
        ))}
      </nav>

      <View />
    </section>
  );
}
