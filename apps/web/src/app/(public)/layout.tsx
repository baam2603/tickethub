import { Suspense } from "react";
import { PublicLayout } from "@/features/event";
import { QueryProvider } from "@/shared/providers/query-provider";
import { HoldExpiredNotice } from "@/shared/ui/hold-expired-notice";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <QueryProvider>
      <PublicLayout>
        <Suspense>
          <HoldExpiredNotice />
        </Suspense>
        {children}
      </PublicLayout>
    </QueryProvider>
  );
}
