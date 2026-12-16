import { Suspense } from "react";
import { Sidebar } from "@/components/Sidebar";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <a href="#page" className="skip">Skip to the debate</a>
      <Suspense fallback={<aside className="cover" data-open="true" />}>
        <Sidebar />
      </Suspense>
      <main id="page" className="min-w-0 flex-1">{children}</main>
    </div>
  );
}
