import { HomePage, fetchHomepageDiscovery } from "@/features/event";

// Danh sach su kien doc luc co yeu cau: build khong can API.
export const dynamic = "force-dynamic";

export default async function Page() {
  const discovery = await fetchHomepageDiscovery();
  return (
    <HomePage
      events={discovery.items}
      spotlight={discovery.spotlight}
      featured={discovery.featured}
    />
  );
}
