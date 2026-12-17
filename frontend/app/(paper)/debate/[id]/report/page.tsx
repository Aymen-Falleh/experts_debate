import type { Metadata } from "next";
import { Suspense } from "react";
import { PaperReport } from "@/components/report/PaperReport";

export const metadata: Metadata = { title: "Report | Experts Debate" };

async function Load({ params }: { params: Promise<{ id: string }> }) {
  return <PaperReport id={(await params).id} />;
}

export default function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense fallback={<p className="paper-message">Opening the report</p>}><Load params={params} /></Suspense>;
}
