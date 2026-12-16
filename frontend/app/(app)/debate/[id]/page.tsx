import type { Metadata } from "next";
import { Suspense } from "react";
import { DebateLive } from "@/components/DebateLive";

type Params = Promise<{ id: string }>;

async function Debate({ params }: { params: Params }) {
  const { id } = await params;
  return <DebateLive id={id} />;
}

export const metadata: Metadata = { title: "Debate | Experts Debate" };

export default function DebatePage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<p className="script aside">Opening the debate</p>}>
      <Debate params={params} />
    </Suspense>
  );
}
