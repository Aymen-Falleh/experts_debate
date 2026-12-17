import { siteOf } from "./sources";
import type { DebateView, Source, Stance } from "./types";
import { messageOf } from "./view";

export interface Vote {
  agent: string;
  /** Stance in the first round they answered, and in the last one. */
  first: Stance | null;
  last: Stance | null;
  changed: boolean;
}

/** How each expert at the table voted, and whether they changed their mind. */
export function votes(v: DebateView): Vote[] {
  const rounds = v.rounds.map((r) => r.round).sort((a, b) => a - b);
  return v.selected.map((agent) => {
    const said = rounds.map((n) => messageOf(v, agent, n)?.stance ?? null).filter((s): s is Stance => !!s);
    const first = said[0] ?? null;
    const last = said[said.length - 1] ?? null;
    return { agent, first, last, changed: said.length > 1 && first !== last };
  });
}

/** "3 for, 1 mixed, 1 against", leaving out sides nobody took. */
export function tally(list: Vote[]): string {
  const count = (s: Stance) => list.filter((x) => x.last === s).length;
  const parts = ([["support", "for"], ["mixed", "mixed"], ["oppose", "against"]] as const)
    .map(([s, word]) => [count(s), word] as const)
    .filter(([n]) => n > 0)
    .map(([n, word]) => `${n} ${word}`);
  return parts.join(", ");
}

export interface SiteGroup {
  site: string;
  pages: Source[];
}

function bySite(pages: Iterable<Source>): SiteGroup[] {
  const groups = new Map<string, Source[]>();
  for (const s of pages) {
    const site = siteOf(s.url);
    groups.set(site, [...(groups.get(site) ?? []), s]);
  }
  return [...groups].map(([site, list]) => ({ site, pages: list })).sort((a, b) => b.pages.length - a.pages.length || a.site.localeCompare(b.site));
}

/** The pages that back a claim, and the other pages the experts read, once each, grouped by site. */
export function sourceGroups(v: DebateView): { cited: SiteGroup[]; citedCount: number; read: SiteGroup[]; readCount: number } {
  const cited = new Map<string, Source>();
  const read = new Map<string, Source>();
  const add = (to: Map<string, Source>, s?: Source | null) => {
    if (s && /^https?:\/\//.test(s.url) && !to.has(s.url)) to.set(s.url, s);
  };
  for (const r of v.rounds) for (const m of r.messages) for (const reason of m.reasons ?? []) add(cited, reason.source);
  for (const p of v.verdict?.points ?? []) add(cited, p.source);
  for (const sc of v.scenes) for (const l of sc.lines) add(cited, l.source);
  for (const r of v.rounds) for (const m of r.messages) for (const s of m.sources ?? []) if (!cited.has(s.url)) add(read, s);
  return { cited: bySite(cited.values()), citedCount: cited.size, read: bySite(read.values()), readCount: read.size };
}

/** A word for the confidence, so the number is never read alone. */
export function sureWord(confidence: number): string {
  if (confidence < 0.4) return "Unsure";
  if (confidence < 0.6) return "Leaning";
  if (confidence < 0.75) return "Fairly sure";
  if (confidence < 0.9) return "Confident";
  return "Very sure";
}
