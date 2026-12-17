import { roleLabel } from "./roles";
import { siteOf } from "./sources";
import type { DebateView } from "./types";
import { DECISION, STANCE_WORD } from "./view";

/** The whole debate as Markdown, for pasting into notes or a document. */
export function toMarkdown(v: DebateView): string {
  const out = [`# ${v.idea}`];
  for (const r of v.rounds) {
    out.push(`## Round ${r.round}`);
    for (const m of r.messages) {
      const stance = m.stance ? ` (${STANCE_WORD[m.stance]})` : "";
      out.push(`**${roleLabel(m.agent)}**${stance}: ${m.availability === "ok" ? m.content : "unavailable this round"}`);
      if (m.reasons?.length) out.push(m.reasons.map((r) => `- ${r.text}${r.source ? ` ([${siteOf(r.source.url)}](${r.source.url}))` : ""}`).join("\n"));
    }
  }
  if (v.verdict) {
    out.push(`## Verdict (${Math.round(v.verdict.confidence * 100)}% confidence)`, ...(v.verdict.decision ? [`**${DECISION[v.verdict.decision]}**`] : []), v.verdict.verdict);
    for (const [side, title] of [["reason", "Why"], ["pro", "Pros"], ["con", "Cons"], ["fix", "Fix first"]] as const) {
      const points = v.verdict.points?.filter((p) => p.side === side) ?? [];
      if (points.length) out.push(`### ${title}`, points.map((p) => `- ${p.text} (${roleLabel(p.expert)}${p.source ? `, [${siteOf(p.source.url)}](${p.source.url})` : ""})`).join("\n"));
    }
    if (v.verdict.first_test) out.push(`**Test first:** ${v.verdict.first_test}`);
    if (v.verdict.dissent_summary) out.push(`**Dissent:** ${v.verdict.dissent_summary}`);
  }
  return out.join("\n\n") + "\n";
}
