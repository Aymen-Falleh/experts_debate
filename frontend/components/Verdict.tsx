"use client";

import { useState } from "react";
import { toMarkdown } from "@/lib/markdown";
import { roleLabel } from "@/lib/roles";
import type { DebateView, VerdictPoint } from "@/lib/types";

function CopyButton({ label, text }: { label: string; text: () => string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text());
      setState("copied");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 2000);
  }
  return (
    <button type="button" onClick={copy} className="btn-quiet">
      <span aria-live="polite">{state === "idle" ? label : state === "copied" ? "Copied" : "Copy failed"}</span>
    </button>
  );
}

function Points({ title, side, points }: { title: string; side: "pro" | "con"; points: VerdictPoint[] }) {
  const mine = points.filter((p) => p.side === side);
  if (mine.length === 0) return null;
  return (
    <div>
      <h3>{title}</h3>
      <ul>
        {mine.map((p) => <li key={p.text}>{p.text} <span>{roleLabel(p.expert)}</span></li>)}
      </ul>
    </div>
  );
}

export function Verdict({ view }: { view: DebateView }) {
  const v = view.verdict!;
  const pct = Math.round(v.confidence * 100);
  const silent = view.selected.filter(
    (a) => !view.rounds.some((r) => r.messages.some((m) => m.agent === a && m.availability === "ok")),
  );
  return (
    <section id="verdict" className="verdict" aria-labelledby="verdict-title">
      <h2 id="verdict-title">Final verdict</h2>
      <p className="verdict-text">{v.verdict}</p>
      {!!v.points?.length && (
        <div className="points">
          <Points title="Pros" side="pro" points={v.points} />
          <Points title="Cons" side="con" points={v.points} />
        </div>
      )}
      <div className="confidence">
        <span>{pct}% confidence</span>
        <div role="meter" aria-label="Confidence" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div style={{ width: `${pct}%` }} />
        </div>
        {silent.length > 0 && (
          <p>Lowered because {silent.map(roleLabel).join(" and ")} never answered.</p>
        )}
      </div>
      {v.dissent_summary && (
        <div className="dissent">
          <h3>Dissent</h3>
          <p>{v.dissent_summary}</p>
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        <CopyButton label="Copy link" text={() => window.location.href} />
        <CopyButton label="Copy as Markdown" text={() => toMarkdown(view)} />
      </div>
    </section>
  );
}
