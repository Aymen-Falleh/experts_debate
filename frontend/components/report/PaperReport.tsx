"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { useDebate } from "@/lib/useDebate";
import { CaseFile } from "./CaseFile";

/** The report on paper: light, plain, every source written out. ?print=1 opens the print dialog once. */
export function PaperReport({ id }: { id: string }) {
  const { view, error, reload } = useDebate(id);
  const ask = useSearchParams().get("print") === "1";
  const asked = useRef(false);
  const ready = !!view?.verdict;

  useEffect(() => {
    if (!ask || !ready || asked.current) return;
    asked.current = true;
    void document.fonts.ready.then(() => setTimeout(() => window.print(), 300));
  }, [ask, ready]);

  return (
    <div className="paper">
      <nav className="paper-bar" aria-label="Report">
        <Link href={`/debate/${id}`}>Back to the room</Link>
        <Link href={`/debate/${id}/transcript`}>Transcript</Link>
        <button type="button" className="btn" onClick={() => window.print()} disabled={!ready}>Save as PDF or print</button>
      </nav>
      <main id="page">
        <h1 className="paper-brand">Experts Debate report</h1>
        {error && <div className="paper-message"><p role="alert">{error}</p><button type="button" className="btn" onClick={reload}>Load again</button></div>}
        {!error && !view && <p className="paper-message">Opening the report</p>}
        {view && !view.verdict && <p className="paper-message">This debate has no verdict yet. <Link href={`/debate/${id}`}>Watch it in the room</Link>.</p>}
        {view?.verdict && <CaseFile view={view} mode="paper" />}
      </main>
    </div>
  );
}
