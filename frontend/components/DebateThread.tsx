import type { DebateView } from "@/lib/types";
import { AgentMessage, roleLabel } from "./AgentMessage";
import { StatusBadge } from "./StatusBadge";
import { VerdictCard } from "./VerdictCard";

export function DebateThread({ view }: { view: DebateView }) {
  const waiting = (view.status === "queued" || view.status === "running") && !view.verdict;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-6">
      <header className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-sm font-medium text-muted">Idea</h1>
          <StatusBadge status={view.status} />
        </div>
        <p className="rounded-lg bg-accent/10 p-4 leading-relaxed">{view.idea}</p>
        {view.selected.length > 0 && (
          <p className="text-sm text-muted">Panel: {view.selected.map(roleLabel).join(", ")}</p>
        )}
      </header>

      {view.rounds.map((r) => (
        <section key={r.round} className="flex flex-col gap-3" aria-label={`Round ${r.round}`}>
          <h2 className="text-sm font-medium text-muted">
            {r.round === 1 ? "Round 1 · Opening positions" : `Round ${r.round} · Rebuttals`}
          </h2>
          {r.messages.map((m) => (
            <AgentMessage key={`${r.round}-${m.agent}`} msg={m} />
          ))}
        </section>
      ))}

      {waiting && <p className="animate-pulse text-sm text-muted" role="status">The panel is deliberating…</p>}
      {view.status === "failed" && (
        <p className="rounded-lg border border-bad p-4 text-sm text-bad" role="alert">
          This debate failed{view.error ? `: ${view.error}` : "."}
        </p>
      )}
      {view.verdict && <VerdictCard verdict={view.verdict} />}
    </div>
  );
}
