import { Suspense } from "react";
import { DebateLive } from "@/components/DebateLive";

type Params = Promise<{ id: string }>;

async function Debate({ params }: { params: Params }) {
  const { id } = await params;
  return <DebateLive id={id} />;
}

export default function DebatePage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<p className="p-6 text-muted">Loading…</p>}>
      <Debate params={params} />
    </Suspense>
  );
}
