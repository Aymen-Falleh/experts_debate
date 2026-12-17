import { MODERATOR, roleLabel } from "../roles";
import type { DebateView, Line, Mood, Stance } from "../types";
import { isSettled, messageOf, stageOf, stanceBefore, TOTAL_ROUNDS } from "../view";

/** One thing that happens on stage between two presses of Next. */
export type Beat =
  | { kind: "opening"; id: string }
  | { kind: "casting"; id: string }
  | { kind: "act"; id: string; round: number }
  | { kind: "line"; id: string; round: number; index: number; line: Line; recorded: boolean; stance: { now: Stance; before: Stance | null } | null }
  /** The debate is still being worked on; the next beats take this one's place when they arrive. */
  | { kind: "wait"; id: string; round: number; for: "casting" | "round" | "verdict" }
  | { kind: "report"; id: string }
  | { kind: "stopped"; id: string };

/** Spoken-length pieces: whole sentences, joined or split to what fits one breath. */
export function pieces(text: string, max = 150): string[] {
  const out: string[] = [];
  for (const sentence of text.match(/[^.!?]+(?:\.(?=\d)[^.!?]+)*[.!?]*\s*/g) ?? [text]) {
    let rest = sentence.trim();
    const last = out.at(-1);
    if (last && last.length + rest.length + 1 <= max && last.length < 45) {
      out[out.length - 1] = `${last} ${rest}`;
      continue;
    }
    while (rest.length > max) {
      const window = rest.slice(0, max);
      const cut = Math.max(window.lastIndexOf(", ") + 1, window.lastIndexOf("; ") + 1);
      const at = cut > max * 0.45 ? cut : window.lastIndexOf(" ");
      out.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    if (rest) out.push(rest);
  }
  return out;
}

/** The colleague a rebuttal is aimed at: the first other expert it names. */
export function answering(text: string, me: string, cast: string[]): string | null {
  const found = cast
    .filter((a) => a !== me)
    .map((a) => ({ a, at: text.toLowerCase().indexOf(roleLabel(a).toLowerCase()) }))
    .filter((x) => x.at >= 0)
    .sort((x, y) => x.at - y.at);
  return found[0]?.a ?? null;
}

const MOOD_OF: Record<Stance, Mood> = { support: "confident", mixed: "thoughtful", oppose: "firm" };

/** Debates from before scenes existed: the written answers, in short pieces. */
function linesFromAnswers(v: DebateView, round: number): Line[] {
  return v.selected.flatMap((agent) => {
    const msg = messageOf(v, agent, round);
    if (!msg || msg.availability !== "ok") return [];
    const to = (round > 1 && answering(msg.content, agent, v.selected)) || "all";
    return pieces(msg.content).map((text) => ({ speaker: agent, to, mood: msg.stance ? MOOD_OF[msg.stance] : "calm", text, source: null }));
  });
}

export function buildScript(v: DebateView): Beat[] {
  const beats: Beat[] = [{ kind: "opening", id: "opening" }];
  const over = isSettled(v.status);
  if (v.selected.length > 0) beats.push({ kind: "casting", id: "casting" });

  const stage = stageOf(v);
  const addLines = (round: number, lines: Line[], recorded: boolean) => {
    const heard = new Set<string>();
    lines.forEach((line, index) => {
      const now = messageOf(v, line.speaker, round)?.stance;
      const first = !heard.has(line.speaker);
      heard.add(line.speaker);
      beats.push({
        kind: "line", id: `line-${round}-${index}`, round, index, line, recorded,
        stance: now && first ? { now, before: stanceBefore(v, line.speaker, round) } : null,
      });
    });
  };

  let caughtUp = true; // every round so far can be played
  for (let round = 1; round <= TOTAL_ROUNDS && v.selected.length > 0 && caughtUp; round++) {
    const scene = v.scenes.find((s) => s.round === round);
    const answered = (v.rounds.find((r) => r.round === round)?.messages.length ?? 0) > 0;
    if (scene || !over || answered) beats.push({ kind: "act", id: `act-${round}`, round });
    if (scene) addLines(round, scene.lines, true);
    else if (over && answered) addLines(round, linesFromAnswers(v, round), false);
    else caughtUp = over;
  }

  if (!caughtUp) {
    const round = beats.filter((b) => b.kind === "act").length || 1;
    beats.push({ kind: "wait", id: `wait-${round}`, round, for: "round" });
  } else if (v.verdict) {
    const closing = v.scenes.find((s) => s.round > TOTAL_ROUNDS);
    if (closing) addLines(closing.round, closing.lines, true);
    beats.push({ kind: "report", id: "report" });
  } else if (over) {
    beats.push({ kind: "stopped", id: "stopped" });
  } else if (v.selected.length === 0) {
    beats.push({ kind: "wait", id: "wait-casting", round: 0, for: "casting" });
  } else {
    beats.push({ kind: "wait", id: "wait-verdict", round: TOTAL_ROUNDS + 1, for: stage === "casting" ? "casting" : "verdict" });
  }
  return beats;
}

/** Experts who were cast but gave no answer in this round. */
export function absentIn(v: DebateView, round: number): string[] {
  const messages = v.rounds.find((r) => r.round === Math.min(round, TOTAL_ROUNDS))?.messages ?? [];
  return messages.filter((m) => m.availability === "unavailable").map((m) => m.agent);
}

/** Experts whose answer for this round has not arrived yet. */
export function thinkingIn(v: DebateView, beat: Beat | undefined): string[] {
  if (beat?.kind !== "wait") return [];
  if (beat.for === "verdict") return [MODERATOR];
  return v.selected.filter((a) => !messageOf(v, a, beat.round));
}
