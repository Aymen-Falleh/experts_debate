import { describe, expect, it } from "vitest";
import { applyEvent, emptyView, fromApi } from "@/lib/view";
import type { ApiDebate, StreamEvent } from "@/lib/types";

describe("applyEvent", () => {
  it("builds the transcript live from stream events", () => {
    const events: StreamEvent[] = [
      { type: "status", status: "running" },
      { type: "node", node: "select_agents", selected: ["product", "engineer"] },
      { type: "node", node: "call_agent", agent: "engineer", round: 1, availability: "ok", summary: "Hard but doable" },
      { type: "node", node: "call_agent", agent: "product", round: 1, availability: "unavailable", summary: null },
      { type: "node", node: "call_agent", agent: "engineer", round: 2, availability: "ok", summary: "Rebuttal" },
      { type: "node", node: "synthesize", verdict: { verdict: "Go", confidence: 0.7, dissent_summary: "none" } },
      { type: "done", status: "completed", error: null },
    ];
    const v = events.reduce(applyEvent, emptyView("d1", "idea"));
    expect(v.status).toBe("completed");
    expect(v.selected).toEqual(["product", "engineer"]);
    expect(v.rounds.map((r) => r.round)).toEqual([1, 2]);
    expect(v.rounds[0].messages[1].availability).toBe("unavailable");
    expect(v.verdict?.verdict).toBe("Go");
  });

  it("does not mutate the previous view", () => {
    const a = emptyView("d");
    const b = applyEvent(a, { type: "node", node: "call_agent", agent: "sales", round: 1, summary: "x" });
    expect(a.rounds).toHaveLength(0);
    expect(b.rounds).toHaveLength(1);
  });
});

describe("fromApi", () => {
  it("maps persisted state, flagging researched messages", () => {
    const api: ApiDebate = {
      id: "1", created_at: "", idea_text: "idea", status: "completed", selected_agents: ["sales"],
      verdict: "Go", verdict_confidence: 0.5, dissent_summary: "d", error: null,
      rounds: [{ round: 1, messages: [{ agent: "sales", availability: "ok", content: "c", position: { stance: "support" }, grounding_used: [{}] }] }],
    };
    const v = fromApi(api);
    expect(v.rounds[0].messages[0]).toMatchObject({ stance: "support", grounded: true });
    expect(v.verdict?.confidence).toBe(0.5);
  });
});
