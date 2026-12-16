import type { ApiDebate, DebateView, StreamEvent } from "./types";

export function fromApi(d: ApiDebate): DebateView {
  return {
    id: d.id,
    idea: d.idea_text,
    status: d.status,
    selected: d.selected_agents,
    rounds: d.rounds.map((r) => ({
      round: r.round,
      messages: r.messages.map((m) => ({
        agent: m.agent,
        availability: m.availability,
        content: m.content,
        stance: m.position?.stance ?? null,
        grounded: (m.grounding_used?.length ?? 0) > 0,
      })),
    })),
    verdict:
      d.verdict != null
        ? { verdict: d.verdict, confidence: d.verdict_confidence ?? 0, dissent_summary: d.dissent_summary ?? "" }
        : null,
    error: d.error,
  };
}

export function emptyView(id: string, idea = ""): DebateView {
  return { id, idea, status: "queued", selected: [], rounds: [], verdict: null, error: null };
}

/** Folds one SSE event into the view, so the transcript grows live before anything is persisted. */
export function applyEvent(v: DebateView, e: StreamEvent): DebateView {
  if (e.type === "status") return { ...v, status: e.status };
  if (e.type === "done") return { ...v, status: e.status, error: e.error };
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
    round.messages.push({
      agent: e.agent,
      availability: e.availability ?? "ok",
      content: e.summary ?? "",
    });
    return { ...v, rounds };
  }
  return v;
}
