import type { DebateView, Source } from "./types";

export function siteOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Every page that backs a claim in this debate, once each, in the order it was first cited. */
export function citedSources(v: DebateView): Source[] {
  const found = new Map<string, Source>();
  const add = (s?: Source | null) => s && !found.has(s.url) && found.set(s.url, s);
  for (const r of v.rounds) for (const m of r.messages) for (const reason of m.reasons ?? []) add(reason.source);
  for (const p of v.verdict?.points ?? []) add(p.source);
  return [...found.values()];
}
