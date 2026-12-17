import type { Metadata } from "next";
import { Suspense } from "react";
import { Room } from "@/components/stage/Room";

export const metadata: Metadata = { title: "The war room | Experts Debate" };

async function Load({ params }: { params: Promise<{ id: string }> }) {
  return <Room id={(await params).id} />;
}

export default function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense fallback={<p className="room-message">Opening the room</p>}><Load params={params} /></Suspense>;
}
