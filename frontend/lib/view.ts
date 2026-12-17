import type { AgentMsg, ApiDebate, ApiGrounding, ApiPosition, DebateView, Decision, Source, Stance, Status, StreamEvent } from "./types";

export const TOTAL_ROUNDS = 2;

export const STANCE_WORD: Record<Stance, string> = { support: "for", mixed: "mixed", oppose: "against" };

export const DECISION: Record<Decision, string> = { go: "Go", go_with_changes: "Go, with changes", no_go: "Don't build it" };

/** Pages an expert looked at. Debates saved before sources existed only have raw tool text. */
function toSources(used: ApiGrounding[] | null | undefined): Source[] {
  const found = new Map<string, Source>();
  for (const g of used ?? []) {
    const old = g.summary?.match(/https?:\/\/[^\s"'\\<>)\]]+/g) ?? [];
    for (const s of g.sources ?? old.map((url) => ({ url, title: "" }))) {
      if (/^https?:\/\//.test(s.url)) found.set(s.url, s);
    }
  }
  return [...found.values()];
}

function toMsg(m: {
  agent: string; availability?: AgentMsg["availability"]; content?: string | null;
  position?: ApiPosition | null; grounding_used?: ApiGrounding[] | null;
}): AgentMsg {
  return {
    agent: m.agent,
    availability: m.availability ?? "ok",
    content: m.content ?? "",
    stance: m.position?.stance ?? null,
    reasons: (m.position?.reasons ?? []).map((r) => (typeof r === "string" ? { text: r, source: null } : r)),
    researched: (m.grounding_used?.length ?? 0) > 0,
    sources: toSources(m.grounding_used),
    model: m.position?.model ?? null,
  };
}

export function fromApi(d: ApiDebate): DebateView {
  return {
    id: d.id,
    idea: d.idea_text,
    links: d.idea_links ?? [],
    status: d.status,
    selected: d.selected_agents,
    rounds: d.rounds.map((r) => ({ round: r.round, messages: r.messages.map(toMsg) })),
    scenes: d.scenes ?? [],
    verdict:
      d.verdict != null
        ? { verdict: d.verdict, confidence: d.verdict_confidence ?? 0, dissent_summary: d.dissent_summary ?? "",
            decision: d.decision ?? null, first_test: d.first_test ?? null, points: d.verdict_points ?? [], model: d.verdict_model ?? null }
        : null,
    error: d.error,
  };
}

export function emptyView(id: string, idea = ""): DebateView {
  return { id, idea, links: [], status: "queued", selected: [], rounds: [], scenes: [], verdict: null, error: null };
}

/** Folds one SSE event into the view, so the transcript grows live before anything is persisted. */
export function applyEvent(v: DebateView, e: StreamEvent): DebateView {
  if (e.type === "status") return { ...v, status: e.status };
  if (e.type === "done") return { ...v, status: e.status, error: e.error };
  if (e.scenes?.length) {
    // Replace, not append: a reconnected stream replays earlier events.
    const fresh = new Set(e.scenes.map((s) => s.round));
    const scenes = [...v.scenes.filter((s) => !fresh.has(s.round)), ...e.scenes].sort((a, b) => a.round - b.round);
    v = { ...v, scenes };
  }
  if (e.node === "select_agents") return { ...v, selected: e.selected ?? v.selected };
  if (e.node === "synthesize") return { ...v, verdict: e.verdict ?? v.verdict };
  if (e.node === "call_agent" && e.agent && e.round) {
    const rounds = v.rounds.map((r) => ({ ...r, messages: [...r.messages] }));
    let round = rounds.find((r) => r.round === e.round);
    if (!round) {
      round = { round: e.round, messages: [] };
      rounds.push(round);
      rounds.sort((a, b) => a.round - b.round);
    }
    // Replace, not append: a reconnected stream replays earlier events.
    round.messages = round.messages.filter((m) => m.agent !== e.agent);
    round.messages.push(toMsg({ ...e, agent: e.agent, content: e.summary }));
    return { ...v, rounds };
  }
  return v;
}

/** Nothing more will happen unless the user acts. */
export const isSettled = (s: Status) => s === "completed" || s === "failed" || s === "paused";

/** Where a debate is right now: "casting", a round number, "verdict", or "over". */
export function stageOf(v: DebateView): "casting" | number | "verdict" | "over" {
  if (v.verdict || isSettled(v.status)) return "over";
  if (v.selected.length === 0) return "casting";
  for (let n = 1; n <= TOTAL_ROUNDS; n++) {
    const spoken = v.rounds.find((r) => r.round === n)?.messages.length ?? 0;
    if (spoken < v.selected.length) return n;
  }
  return "verdict";
}

export function messageOf(v: DebateView, agent: string, round: number): AgentMsg | undefined {
  return v.rounds.find((r) => r.round === round)?.messages.find((m) => m.agent === agent);
}

/** The expert's most recent stance before this round, if they had one. */
export function stanceBefore(v: DebateView, agent: string, round: number): Stance | null {
  for (let n = round - 1; n >= 1; n--) {
    const s = messageOf(v, agent, n)?.stance;
    if (s) return s;
  }
  return null;
}
