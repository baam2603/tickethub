import type { ReactNode } from "react";
import { GateHeader } from "@/features/gate";
import { QueryProvider } from "@/shared/providers/query-provider";

export default function GateLayout({ children }: { children: ReactNode }) {
  return (
    <QueryProvider>
      <div className="flex min-h-screen flex-col bg-checkout-page text-foreground">
        <GateHeader />
        <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 pt-6 pb-12 sm:px-6 sm:pt-8">
          {children}
        </main>
      </div>
    </QueryProvider>
  );
}
