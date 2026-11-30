import { OrganizerOperationsPage } from "@/features/organizer";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ eventId?: string }>;
}) {
  const { id } = await params;
  const { eventId = id } = await searchParams;
  return <OrganizerOperationsPage view="reports" initialEventId={eventId} />;
}
