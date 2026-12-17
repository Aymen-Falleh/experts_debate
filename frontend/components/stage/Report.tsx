"use client";

/* eslint-disable @next/next/no-img-element -- small local portraits; nothing to optimise */
import Link from "next/link";
import { useEffect } from "react";
import { castName, roleLabel } from "@/lib/roles";
import { siteOf } from "@/lib/sources";
import { DECISION } from "@/lib/view";
import type { DebateView, Source, VerdictPoint } from "@/lib/types";
import { CAST } from "./cast";

export function SourceLink({ source }: { source: Source }) {
  return <a href={source.url} target="_blank" rel="noreferrer noopener" title={source.title || source.url}>{siteOf(source.url)}</a>;
}

function Point({ p, order }: { p: VerdictPoint; order: number }) {
  return (
    <li style={{ "--i": order, "--accent": CAST[p.expert]?.accent } as React.CSSProperties}>
      <img src={`/cast/portraits/${p.expert}.webp`} alt="" width={44} height={44} />
      <div>
        <p>{p.text}</p>
        <small>{castName(p.expert)}, {roleLabel(p.expert)}{p.source ? <>. Source: <SourceLink source={p.source} /></> : ". Own judgement"}</small>
      </div>
    </li>
  );
}

interface Props { view: DebateView; onReplay: () => void; onPoint: (i: number) => void; still: boolean }

/** One screen a person can act on: the decision, why, both sides, what to fix and what to test. */
export function Report({ view, onReplay, onPoint, still }: Props) {
  const v = view.verdict!;
  const of = (side: VerdictPoint["side"]) => v.points?.filter((p) => p.side === side).slice(0, 3) ?? [];
  const pros = of("pro"), cons = of("con"), reasons = of("reason"), fixes = of("fix");
  const total = pros.length + cons.length;
  const pct = Math.round(v.confidence * 100);
  const decision = v.decision ?? null;

  useEffect(() => {
    if (still) return;
    const timers = Array.from({ length: total }, (_, i) => setTimeout(() => onPoint(i), 3300 + i * 260));
    return () => timers.forEach(clearTimeout);
  }, [total, onPoint, still]);

  return (
    <>
    {decision && <p className="report-flash" data-decision={decision} aria-hidden="true">{DECISION[decision]}</p>}
    <section className="report" aria-labelledby="report-title">
      <header data-decision={decision ?? "none"}>
        <h2 id="report-title">{decision ? DECISION[decision] : "The verdict"}</h2>
        <p>{v.verdict}</p>
        <div className="report-sure">
          <span>{pct}% sure</span>
          <div role="meter" aria-label="Confidence" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${pct}%` }} /></div>
        </div>
      </header>

      {total > 0 && (
        <div className="report-sides">
          <div className="report-pros"><h3>For</h3><ul>{pros.map((p, i) => <Point key={p.text} p={p} order={i * 2} />)}</ul></div>
          <div className="report-cons"><h3>Against</h3><ul>{cons.map((p, i) => <Point key={p.text} p={p} order={i * 2 + 1} />)}</ul></div>
        </div>
      )}

      {(fixes.length > 0 || v.first_test) && (
        <div className="report-next">
          {fixes.length > 0 && (
            <div><h3>{decision === "no_go" ? "What would have to change" : "Fix first"}</h3><ol>{fixes.map((p) => <li key={p.text}>{p.text}</li>)}</ol></div>
          )}
          {v.first_test && <div className="report-test"><h3>Test it before you build</h3><p>{v.first_test}</p></div>}
        </div>
      )}

      {(reasons.length > 0 || v.dissent_summary) && (
        <div className="report-why">
          {reasons.length > 0 && <div><h3>Why</h3><ul>{reasons.map((p) => <li key={p.text}>{p.text}{p.source && <> <SourceLink source={p.source} /></>}</li>)}</ul></div>}
          {v.dissent_summary && <div><h3>The best argument against this verdict</h3><p>{v.dissent_summary}</p></div>}
        </div>
      )}

      <footer>
        <Link href="/new" className="room-next">Debate another idea</Link>
        <button type="button" onClick={onReplay}>Watch again</button>
        <Link href={`/debate/${view.id}/transcript`}>Read transcript and sources</Link>
      </footer>
    </section>
    </>
  );
}
