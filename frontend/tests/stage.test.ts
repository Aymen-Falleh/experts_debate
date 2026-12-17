import gsap from "gsap";
import { describe, expect, it, vi } from "vitest";
import { toMarkdown } from "@/lib/markdown";
import { citedSources } from "@/lib/sources";
import { absentIn, type Beat, buildScript, pieces, thinkingIn } from "@/lib/stage/script";
import { seating } from "@/components/stage/cast";
import { lineShot, newDirection, setThinking, thinkingShot, wideShot } from "@/components/stage/direction";
import { VoicePlayer } from "@/lib/stage/voice";
import type { DebateView, Line, Scene, StreamEvent } from "@/lib/types";
import { applyEvent, emptyView } from "@/lib/view";

const page = { url: "https://www.a.test/x", title: "A" };
const say = (speaker: string, text = "Hm."): Line => ({ speaker, to: "all", mood: "calm", text, source: null });
const scene = (round: number, ...lines: Line[]): Scene => ({ round, lines });
const answer = (agent: string, round: number, stance: "support" | "oppose" = "support", summary = "Yes."): StreamEvent =>
  ({ type: "node", node: "call_agent", agent, round, availability: "ok", summary, position: { stance, reasons: [{ text: "r", source: page }] } });
const kinds = (v: DebateView) => buildScript(v).map((b) => (b.kind === "wait" ? `wait:${b.for}` : b.kind));

const started = applyEvent(emptyView("d", "idea"), { type: "status", status: "running" });
const cast = applyEvent(started, { type: "node", node: "select_agents", selected: ["sales", "product"] });

describe("buildScript", () => {
  it("grows while the debate runs, always ending on what is being waited for", () => {
    expect(kinds(started)).toEqual(["opening", "wait:casting"]);
    expect(kinds(cast)).toEqual(["opening", "casting", "act", "wait:round"]);
    const one = applyEvent(cast, { type: "node", node: "write_scene", scenes: [scene(1, say("moderator"), say("sales"))] });
    expect(kinds(one)).toEqual(["opening", "casting", "act", "line", "line", "act", "wait:round"]);
    const two = applyEvent(one, { type: "node", node: "write_scene", scenes: [scene(2, say("product"))] });
    expect(kinds(two).slice(-2)).toEqual(["line", "wait:verdict"]);
    const end = applyEvent(two, { type: "node", node: "synthesize", verdict: { verdict: "Go", confidence: 1, dissent_summary: "" }, scenes: [scene(3, say("moderator", "Go."))] });
    expect(kinds(end).slice(-3)).toEqual(["line", "line", "report"]);
  });

  it("never moves a beat that was already played", () => {
    const one = applyEvent(cast, { type: "node", node: "write_scene", scenes: [scene(1, say("sales"))] });
    const before = buildScript(cast).slice(0, -1).map((b) => b.id);
    expect(buildScript(one).slice(0, before.length).map((b) => b.id)).toEqual(before);
  });

  it("shows a stance on someone's first line of a round, and a change of mind", () => {
    let v = [answer("sales", 1), answer("sales", 2, "oppose")].reduce(applyEvent, cast);
    v = applyEvent(v, { type: "node", node: "write_scene", scenes: [scene(1, say("sales"), say("sales")), scene(2, say("sales"))] });
    const lines = buildScript(v).filter((b): b is Extract<Beat, { kind: "line" }> => b.kind === "line");
    expect(lines.map((l) => l.stance)).toEqual([{ now: "support", before: null }, null, { now: "oppose", before: "support" }]);
  });

  it("plays written answers when a debate has no scenes", () => {
    let v = [answer("sales", 1, "support", "Owners pay well for this kind of thing today. Nobody else does it."), answer("product", 2, "oppose", "Sales is wrong.")].reduce(applyEvent, cast);
    v = { ...v, status: "completed", verdict: { verdict: "Go", confidence: 1, dissent_summary: "" } };
    const lines = buildScript(v).flatMap((b) => (b.kind === "line" ? [b] : []));
    expect(lines.every((l) => !l.recorded)).toBe(true);
    expect(lines.at(-1)!.line).toMatchObject({ speaker: "product", to: "sales", text: "Sales is wrong." });
  });

  it("ends a paused debate on a way to finish it", () => {
    expect(kinds({ ...cast, status: "paused" }).at(-1)).toBe("stopped");
  });
});

it("knows who is still thinking and who is missing", () => {
  const v = applyEvent(cast, answer("sales", 1));
  expect(thinkingIn(v, buildScript(v).at(-1))).toEqual(["product"]);
  const gone = applyEvent(v, { type: "node", node: "call_agent", agent: "product", round: 1, availability: "unavailable" });
  expect(absentIn(gone, 1)).toEqual(["product"]);
});

it("splits long answers without cutting decimals", () => {
  expect(pieces("It grew 9.75 percent. Fine.")).toEqual(["It grew 9.75 percent. Fine."]);
  expect(pieces("word ".repeat(80)).every((p) => p.length <= 150)).toBe(true);
});

it("lists each cited page once, and links it in the Markdown", () => {
  const v = [answer("sales", 1), answer("product", 1)].reduce(applyEvent, cast);
  expect(citedSources(v)).toEqual([page]);
  expect(toMarkdown(v)).toContain("- r ([a.test](https://www.a.test/x))");
});

it("asks for lines one by one, and drops the ones that were skipped", async () => {
  const asked: { url: string; signal: AbortSignal }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((url, init) => {
    asked.push({ url: String(url), signal: init!.signal! });
    return new Promise((_, fail) => init!.signal!.addEventListener("abort", () => fail(new Error("aborted"))));
  });
  const player = new VoicePlayer();
  player.ctx = {} as AudioContext;
  player.prepare(["a", "b"]);
  expect(asked.map((x) => x.url)).toEqual(["a"]);
  player.prepare(["b", "c"]);
  await new Promise((r) => setTimeout(r, 5));
  expect(asked.map((x) => x.url)).toEqual(["a", "b"]);
  expect(asked.map((x) => x.signal.aborted)).toEqual([true, false]);
  vi.restoreAllMocks();
});

it("ends the previous camera move when the next person speaks", () => {
  const d = newDirection(), places = seating(["sales", "product"]);
  const line = (speaker: string, to: string): Line => ({ ...say(speaker, "word ".repeat(30)), to });
  gsap.ticker.sleep();
  const t = gsap.globalTimeline.time(), at = (s: number) => gsap.globalTimeline.time(t + s);
  const first = lineShot(d, places, line("sales", "product"), 3, 10, false);
  for (let s = 0; s <= 9; s += 0.5) at(s); // past the reaction shot and the cut back
  first.kill();
  lineShot(d, places, line("product", "sales"), 3, 3, true); // a still shot: nothing may move it
  at(9.1);
  const before = { ...d.camera };
  at(12);
  expect([d.camera.x, d.camera.z, d.camera.fov]).toEqual([before.x, before.z, before.fov]);
  gsap.ticker.wake();
});

describe("the thinking scene", () => {
  it("lets go of the camera and the light, however long it lasted", () => {
    const d = newDirection();
    const at = (seconds: number) => gsap.globalTimeline.time(seconds);
    const start = gsap.globalTimeline.time();
    gsap.ticker.sleep();
    const thinking = thinkingShot(d, ["sales", "product"], false);
    for (let s = 1; s < 40; s++) {
      if (s === 10) setThinking(d, ["product"]); // an answer arrives
      at(start + s);
    }
    expect(d.thinking.product.power).toBeCloseTo(1);
    expect(Object.keys(d.thinking)).toEqual(["sales", "product"]);
    thinking.kill();
    setThinking(d, []);
    wideShot(d, true);
    at(start + 44);
    expect(d.thinking.product.power).toBe(0);
    expect(d.camera.z).toBeCloseTo(5.3);
    at(start + 60);
    expect(d.camera.z).toBeCloseTo(5.3); // nothing is still moving it
    gsap.ticker.wake();
  });
});
