import { MODERATOR } from "@/lib/roles";
import type { Mood } from "@/lib/types";

/** Clips in public/cast/clips-*.glb, acted by professionals (see public/cast/LICENSES.md). */
export type Clip =
  | "idle" | "talk_calm" | "talk_explain" | "talk_plain" | "talk_relaxed" | "talk_excited" | "talk_eager" | "talk_angry" | "talk_nervous"
  | "talk_grave" | "talk_assured" | "listen" | "listen_alt" | "listen_relaxed" | "listen_tense" | "listen_angry" | "nod" | "nod_long"
  | "refuse" | "refuse_long" | "shrug" | "think" | "present";

interface Player {
  /** Which set of clips fits this body. */
  clips: "f" | "m";
  /** Rim light and name colour. */
  accent: string;
  /** How this person stands and listens when nothing pulls them out of it. */
  rest: Clip[];
  /** What they reach for when a mood leaves it open. */
  own: Clip[];
  /** How much their head moves as they talk. */
  energy: number;
}

export const CAST: Record<string, Player> = {
  [MODERATOR]: { clips: "f", accent: "#f2ead8", rest: ["listen", "idle"], own: ["talk_calm", "talk_plain"], energy: 0.7 },
  marketing: { clips: "f", accent: "#ff8f7a", rest: ["listen_relaxed", "listen_alt"], own: ["talk_eager", "talk_excited"], energy: 1.3 },
  sales: { clips: "m", accent: "#ffc565", rest: ["listen_relaxed", "listen"], own: ["talk_assured", "present"], energy: 1 },
  product: { clips: "m", accent: "#8fc7ff", rest: ["listen", "listen_alt"], own: ["talk_explain", "talk_plain"], energy: 0.85 },
  teamlead: { clips: "f", accent: "#7fe0bb", rest: ["listen_alt", "listen_relaxed"], own: ["talk_relaxed", "talk_explain"], energy: 0.9 },
  engineer: { clips: "m", accent: "#c9a6ff", rest: ["listen_tense", "listen_alt"], own: ["talk_nervous", "talk_explain"], energy: 1.15 },
};

/** How a mood is acted. "own" falls back to the person's habits, so nobody moves like anybody else. */
export const ACTING: Record<Mood, { talk: Clip[]; heat: number }> = {
  calm: { talk: ["talk_calm", "talk_plain"], heat: 0.15 },
  eager: { talk: ["talk_eager", "talk_excited"], heat: 0.25 },
  confident: { talk: ["talk_assured", "present"], heat: 0.3 },
  doubtful: { talk: ["shrug", "talk_explain"], heat: 0.6 },
  worried: { talk: ["talk_nervous", "talk_grave"], heat: 0.75 },
  firm: { talk: ["talk_angry", "talk_assured"], heat: 1 },
  amused: { talk: ["talk_relaxed", "shrug"], heat: 0.05 },
  thoughtful: { talk: ["think", "talk_relaxed"], heat: 0.3 },
  agreeing: { talk: ["nod", "talk_relaxed"], heat: 0 },
};

const STAND = 2.16;
// Degrees around the table from the moderator at the back. The front stays open for the camera.
const SLOTS = [-48, 48, -96, 96, 144];

export interface Place { x: number; z: number; facing: number }

function place(deg: number): Place {
  const a = (deg * Math.PI) / 180;
  const x = Math.sin(a) * STAND;
  const z = -Math.cos(a) * STAND;
  return { x, z, facing: Math.atan2(-x, -z) };
}

export function seating(selected: string[]): Record<string, Place> {
  const out: Record<string, Place> = { [MODERATOR]: place(0) };
  selected.forEach((agent, i) => (out[agent] = place(SLOTS[i % SLOTS.length])));
  return out;
}
