import { roleLabel } from "./roles";
import type { DebateView } from "./types";
import { STANCE_WORD } from "./view";

/** The whole debate as Markdown, for pasting into notes or a document. */
export function toMarkdown(v: DebateView): string {
  const out = [`# ${v.idea}`];
  for (const r of v.rounds) {
    out.push(`## Round ${r.round}`);
    for (const m of r.messages) {
      const stance = m.stance ? ` (${STANCE_WORD[m.stance]})` : "";
      out.push(`**${roleLabel(m.agent)}**${stance}: ${m.availability === "ok" ? m.content : "unavailable this round"}`);
      if (m.sources?.length) out.push(`Sources: ${m.sources.map((s) => s.url).join(", ")}`);
    }
  }
  if (v.verdict) {
    out.push(`## Verdict (${Math.round(v.verdict.confidence * 100)}% confidence)`, v.verdict.verdict);
    for (const [side, title] of [["pro", "Pros"], ["con", "Cons"]] as const) {
      const points = v.verdict.points?.filter((p) => p.side === side) ?? [];
      if (points.length) out.push(`### ${title}`, points.map((p) => `- ${p.text} (${roleLabel(p.expert)})`).join("\n"));
    }
    if (v.verdict.dissent_summary) out.push(`**Dissent:** ${v.verdict.dissent_summary}`);
  }
  return out.join("\n\n") + "\n";
}
