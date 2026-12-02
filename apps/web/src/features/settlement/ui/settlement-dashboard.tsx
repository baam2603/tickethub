import Link from "next/link";
import { AdminTransactionsView } from "./admin-transactions-view";
import { PayoutView } from "./payout-view";
import { ReconciliationView } from "./reconciliation-view";

const tabs = [
  {
    view: "transactions",
    label: "Giao dịch",
    component: AdminTransactionsView,
  },
  { view: "reconciliations", label: "Đối soát", component: ReconciliationView },
  { view: "payouts", label: "Chi trả", component: PayoutView },
] as const;

export function SettlementDashboard({ view }: { view?: string | undefined }) {
  const active = tabs.find((tab) => tab.view === view) ?? tabs[1];
  const View = active.component;

  return (
    <section className="space-y-5 p-4 sm:p-6">
      <h1 className="text-xl font-semibold">Đối soát và chi trả</h1>
      <nav
        aria-label="Nghiệp vụ quyết toán"
        className="flex flex-wrap gap-2 border-b pb-2 text-sm"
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
            className="rounded-md px-3 py-2 aria-[current=page]:bg-secondary aria-[current=page]:font-semibold"
          >
            {tab.label}
          </Link>
        ))}
      </nav>
      <View />
    </section>
  );
}
