"use client";

import Link from "next/link";
import { useEffect } from "react";
import { DECISION } from "@/lib/view";
import type { DebateView } from "@/lib/types";
import { CaseFile } from "../report/CaseFile";

export { SourceLink } from "../report/CaseFile";

/** When each point lands, after the decision has had the room to itself. Matches the CSS. */
export const POINTS_AT_MS = 4300;
const POINT_GAP_MS = 220;

interface Props { view: DebateView; onReplay: () => void; onPoint: (i: number) => void; still: boolean }

/** The verdict in the room: the decision alone, then the case file over the lit, blurred room. */
export function Report({ view, onReplay, onPoint, still }: Props) {
  const v = view.verdict!;
  const total = (v.points ?? []).filter((p) => p.side === "pro" || p.side === "con").length;
  const decision = v.decision ?? null;

  useEffect(() => {
    if (still) return;
    const timers = Array.from({ length: Math.min(total, 6) }, (_, i) => setTimeout(() => onPoint(i), POINTS_AT_MS + i * POINT_GAP_MS));
    return () => timers.forEach(clearTimeout);
  }, [total, onPoint, still]);

  return (
    <>
      {decision && <p className="report-flash" data-decision={decision} aria-hidden="true">{DECISION[decision]}</p>}
      <div className="report-veil" aria-hidden="true" />
      <div className="report">
        <CaseFile view={view} mode="room" actions={<>
          <Link href="/new" className="room-next">Debate another idea</Link>
          <a href={`/debate/${view.id}/report?print=1`} target="_blank" rel="noopener">Download PDF</a>
          <button type="button" onClick={onReplay}>Watch again</button>
          <Link href={`/debate/${view.id}/transcript`}>Read the transcript</Link>
        </>} />
      </div>
    </>
  );
}
