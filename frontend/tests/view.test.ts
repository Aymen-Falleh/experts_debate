import { describe, expect, it } from "vitest";
import { dayGroup } from "@/lib/history";
import { toMarkdown } from "@/lib/markdown";
import { applyEvent, emptyView, fromApi, stageOf } from "@/lib/view";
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
    expect(v.rounds[0].messages[0]).toMatchObject({ stance: "support", researched: true });
    expect(v.verdict?.confidence).toBe(0.5);
  });
});

describe("sources", () => {
  const withGrounding = (grounding: object[]) =>
    applyEvent(emptyView("d"), { type: "node", node: "call_agent", agent: "sales", round: 1, summary: "x", grounding_used: grounding })
      .rounds[0].messages[0].sources;

  it("uses structured sources and drops unsafe links", () => {
    expect(withGrounding([{ sources: [{ url: "https://a.test", title: "A" }, { url: "javascript:alert(1)", title: "B" }] }]))
      .toEqual([{ url: "https://a.test", title: "A" }]);
  });
  it("finds links in debates saved before sources were stored", () => {
    expect(withGrounding([{ summary: '[{"url": "https://zelos.tn/en/blog", "snippet": "..."}]' }]))
      .toEqual([{ url: "https://zelos.tn/en/blog", title: "" }]);
  });
});

describe("stageOf", () => {
  it("moves from casting through both rounds to the verdict", () => {
    let v = applyEvent(emptyView("d"), { type: "status", status: "running" });
    expect(stageOf(v)).toBe("casting");
    v = applyEvent(v, { type: "node", node: "select_agents", selected: ["sales"] });
    expect(stageOf(v)).toBe(1);
    v = applyEvent(v, { type: "node", node: "call_agent", agent: "sales", round: 1, summary: "x" });
    expect(stageOf(v)).toBe(2);
    v = applyEvent(v, { type: "node", node: "call_agent", agent: "sales", round: 2, availability: "unavailable" });
    expect(stageOf(v)).toBe("verdict");
    expect(stageOf(applyEvent(v, { type: "done", status: "failed", error: null }))).toBe("over");
  });
});

it("exports a debate as Markdown", () => {
  const md = toMarkdown({
    ...emptyView("d", "Dog walking"), selected: ["sales"],
    rounds: [{ round: 1, messages: [{ agent: "sales", availability: "ok", content: "Good margins", stance: "support" }] }],
    verdict: { verdict: "Build it", confidence: 0.7, dissent_summary: "GPS" },
  });
  expect(md).toContain("# Dog walking");
  expect(md).toContain("**Sales** (for): Good margins");
  expect(md).toContain("## Verdict (70% confidence)");
});

it("groups history by calendar day", () => {
  const now = new Date(2026, 11, 16, 0, 30);
  expect(dayGroup(new Date(2026, 11, 16, 0, 5).toISOString(), now)).toBe("Today");
  expect(dayGroup(new Date(2026, 11, 15, 23, 50).toISOString(), now)).toBe("Yesterday");
  expect(dayGroup(new Date(2026, 11, 10).toISOString(), now)).toBe("Last 7 days");
  expect(dayGroup(new Date(2026, 10, 1).toISOString(), now)).toBe("Older");
});
