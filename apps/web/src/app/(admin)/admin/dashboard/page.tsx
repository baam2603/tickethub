import { SettlementDashboard } from "@/features/settlement";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  return <SettlementDashboard view={(await searchParams).view} />;
}
