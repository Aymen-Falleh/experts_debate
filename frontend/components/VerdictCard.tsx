import type { Verdict } from "@/lib/types";

export function VerdictCard({ verdict }: { verdict: Verdict }) {
  const pct = Math.round(verdict.confidence * 100);
  return (
    <section className="rounded-xl border-2 border-accent bg-surface p-5" aria-label="Final verdict">
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="text-lg font-semibold">Verdict</h2>
        <span className="text-sm text-muted">confidence {pct}%</span>
      </div>
      <p className="mb-4 leading-relaxed">{verdict.verdict}</p>
      {verdict.dissent_summary && (
        <div className="border-t border-line pt-3 text-sm">
          <h3 className="mb-1 font-medium">Dissent</h3>
          <p className="text-muted">{verdict.dissent_summary}</p>
        </div>
      )}
    </section>
  );
}
