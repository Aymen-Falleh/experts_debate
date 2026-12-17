import { describe, expect, it } from "vitest";
import { checkBrief, LINK, nextAsk, splitLinks } from "@/lib/brief";
import { sourceGroups, sureWord, tally, votes } from "@/lib/report";
import type { AgentMsg, DebateView, Stance } from "@/lib/types";

const met = (text: string) => Object.fromEntries(checkBrief(text).map((c) => [c.key, c.met]));

describe("the brief check", () => {
  it("finds customer, place, price and problem", () => {
    expect(met("An app selling restaurants' leftover food to students in Tunis, with a 20% fee.")).toEqual({ customer: true, place: true, price: true, problem: true });
    expect(met("A WhatsApp maths tutor for high-school students, $3/month premium")).toMatchObject({ customer: true, price: true, place: false });
    expect(met("Bike tours for families around Djerba at 45 dinars")).toMatchObject({ customer: true, place: true, price: true });
    expect(met("Something cool")).toEqual({ customer: false, place: false, price: false, problem: false });
  });

  it("asks for the first missing piece, or nothing once all are there", () => {
    expect(nextAsk(checkBrief("Something cool"))).toBe("Who is it for?");
    expect(nextAsk(checkBrief("Help students who struggle with paperwork in Berlin, 49 euros"))).toBeNull();
  });

  it("splits pasted links and accepts only http(s)", () => {
    expect(splitLinks("https://a.co\nhttps://b.co, https://c.co")).toEqual(["https://a.co", "https://b.co", "https://c.co"]);
    expect(LINK.test("https://a.co/x")).toBe(true);
    expect(LINK.test("a.co")).toBe(false);
    expect(LINK.test("ftp://a.co")).toBe(false);
  });
});

const msg = (agent: string, stance: Stance | null, over: Partial<AgentMsg> = {}): AgentMsg =>
  ({ agent, availability: "ok", content: "", stance, reasons: [], sources: [], ...over });
const view = (over: Partial<DebateView>): DebateView =>
  ({ id: "d", idea: "i", links: [], status: "completed", selected: [], rounds: [], scenes: [], verdict: null, error: null, ...over });

describe("the report", () => {
  it("shows who changed their mind, and copes with a missing round", () => {
    const v = view({
      selected: ["sales", "engineer", "product"],
      rounds: [
        { round: 1, messages: [msg("sales", "support"), msg("engineer", "mixed"), msg("product", "oppose")] },
        { round: 2, messages: [msg("sales", "support"), msg("engineer", "support")] },
      ],
    });
    expect(votes(v)).toEqual([
      { agent: "sales", first: "support", last: "support", changed: false },
      { agent: "engineer", first: "mixed", last: "support", changed: true },
      { agent: "product", first: "oppose", last: "oppose", changed: false },
    ]);
    expect(tally(votes(v))).toBe("2 for, 1 against");
    expect(votes(view({ selected: ["sales"] }))).toEqual([{ agent: "sales", first: null, last: null, changed: false }]);
  });

  it("separates cited pages from pages only read, grouped by site", () => {
    const a = { url: "https://www.a.test/1", title: "A1" };
    const v = view({
      rounds: [{ round: 1, messages: [
        msg("sales", "support", { sources: [a, { url: "https://b.test/1", title: "B" }], reasons: [{ text: "r", source: a }] }),
        msg("engineer", "support", { sources: [{ url: "https://a.test/2", title: "A2" }, { url: "not a link", title: "" }] }),
      ] }],
      verdict: { verdict: "v", confidence: 0.7, dissent_summary: "", points: [{ side: "pro", text: "p", expert: "sales", source: { url: "https://c.test", title: "C" } }] },
    });
    const { cited, citedCount, read, readCount } = sourceGroups(v);
    expect([citedCount, readCount]).toEqual([2, 2]);
    expect(cited.map((g) => [g.site, g.pages.length])).toEqual([["a.test", 1], ["c.test", 1]]);
    expect(read.map((g) => [g.site, g.pages.length])).toEqual([["a.test", 1], ["b.test", 1]]);
  });

  it("puts confidence into words", () => {
    expect([0.3, 0.5, 0.7, 0.8, 0.95].map(sureWord)).toEqual(["Unsure", "Leaning", "Fairly sure", "Confident", "Very sure"]);
  });
});
