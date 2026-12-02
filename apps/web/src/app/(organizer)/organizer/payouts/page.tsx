import { OrganizerOperationsPage } from "@/features/organizer";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ eventId?: string }>;
}) {
  const { eventId } = await searchParams;
  return <OrganizerOperationsPage view="payouts" initialEventId={eventId} />;
}
