import gsap from "gsap";
import { Vector3 } from "three";
import { MODERATOR } from "@/lib/roles";
import type { Frame } from "@/lib/stage/voice";
import type { Line, Mood } from "@/lib/types";
import { ACTING, type Place } from "./cast";

interface Lens { x: number; y: number; z: number; tx: number; ty: number; tz: number; fov: number }

/** Everything the director moves. Only this file writes to it; the render loop just reads. */
export interface Direction {
  camera: Lens;
  /** Distance to what must be sharp, and how quickly the rest falls out of focus. */
  focus: { distance: number; blur: number };
  /** The key spotlight: where it points, and how strong it is. */
  key: { x: number; z: number; power: number };
  /** The overhead ring, 0 (off) to 1. */
  ring: number;
  /** Full daylight on everyone: kept for the verdict. */
  day: number;
  board: number;
  /** 0 = at ease, 1 = open conflict. Turns the light from warm to cold. */
  heat: number;
  speaker: string | null;
  /** Who the speaker talks to: an expert, or "all". */
  addressing: string | null;
  /** Whom everyone watches while nobody speaks. */
  eyes: string | null;
  mood: Mood;
  /** Counts the lines, so characters notice a new one. */
  line: number;
  /** The speaker has the floor but has not started yet. */
  holding: boolean;
  /** Written by the voice, every frame. */
  voice: number;
  viseme: number;
  /** Per expert, 0-1: still working on an answer. Drives the light over the table. */
  thinking: Record<string, { power: number }>;
  heads: Record<string, { x: number; y: number; z: number }>;
}

export const newDirection = (): Direction => ({
  camera: { x: 0, y: 7.5, z: 6.5, tx: 0, ty: 0.6, tz: 0, fov: 38 },
  focus: { distance: 6, blur: 0 },
  key: { x: 0, z: 0, power: 0 },
  ring: 0, day: 0, board: 0, heat: 0, speaker: null, addressing: null, eyes: null, mood: "calm", line: 0, holding: false, voice: 0, viseme: 0,
  thinking: {}, heads: {},
});

// Components must not modify state objects themselves, so their writes go through here.
export function setVoice(d: Direction, f: Frame): void {
  d.voice = f.level;
  d.viseme = f.viseme;
}
export function hold(d: Direction, on: boolean): void {
  d.holding = on;
}
export function quiet(d: Direction): void {
  d.voice = 0;
  d.viseme = 0;
}
export function noteHead(d: Direction, agent: string, at: Vector3): void {
  const h = (d.heads[agent] ??= { x: 0, y: 0, z: 0 });
  h.x = at.x; h.y = at.y; h.z = at.z;
}
export function setThinking(d: Direction, agents: string[]): void {
  // One object per expert: GSAP leaves a private marker on whatever it animates, so a shared
  // object could not be looped over safely.
  for (const a of agents) d.thinking[a] ??= { power: 0 };
  for (const a in d.thinking) {
    gsap.to(d.thinking[a], { power: agents.includes(a) ? 1 : 0, duration: 1.1, ease: "power2.out", overwrite: true });
  }
}

type Timeline = gsap.core.Timeline;
/** Start a shot. Whatever was still moving the camera lets go first. */
function cue(d: Direction): Timeline {
  gsap.killTweensOf(d.camera);
  return gsap.timeline();
}
const fly = (tl: Timeline, d: Direction, to: Partial<Lens>, duration: number, at: number | string, ease = "power3.inOut") =>
  tl.to(d.camera, { ...to, duration, ease }, at);

const WIDE: Lens = { x: 0.35, y: 1.95, z: 5.3, tx: 0, ty: 1.5, tz: -1, fov: 42 };

const nobody = (d: Direction, eyes: string | null = null) => () => { d.speaker = null; d.addressing = null; d.eyes = eyes; d.holding = false; quiet(d); };

/** The lights wake up while the camera sinks through the ring to the table. */
export function openingShot(d: Direction, still: boolean): Timeline {
  const tl = cue(d);
  tl.call(nobody(d));
  tl.to(d, { day: 0, heat: 0, duration: 0.3 }, 0);
  tl.to(d, { ring: 1, duration: 0.5, ease: "rough({ strength: 2, points: 14, randomize: false })" }, 0.5);
  tl.to(d, { board: 1, duration: 1.6, ease: "power2.out" }, 1.3);
  tl.to(d.key, { power: 0, duration: 0.3 }, 0).to(d.focus, { blur: 0, duration: 0.3 }, 0);
  fly(tl, d, WIDE, still ? 0.01 : 4.6, 0, "power2.inOut");
  return tl;
}

/** Where a head is, or will be: shots are planned before the characters have moved. */
const head = (d: Direction, places: Record<string, Place>, a: string) => {
  const h = d.heads[a];
  return new Vector3(places[a].x, h?.y ?? 1.6, places[a].z);
};

export const CASTING_STEP = 1.75;

/** Each expert steps out of the dark for a moment, and looks up at us. */
export function castingShot(d: Direction, places: Record<string, Place>, cast: string[], still: boolean, onFace: (agent: string | null) => void): Timeline {
  const tl = cue(d);
  tl.call(nobody(d, "camera"));
  tl.to(d, { ring: 0.12, board: 0.1, heat: 0, duration: 0.5 }, 0);
  cast.forEach((a, i) => {
    const at = 0.35 + i * CASTING_STEP;
    const p = head(d, places, a), out = new Vector3(p.x, 0, p.z).normalize(), side = new Vector3(-out.z, 0, out.x).multiplyScalar(i % 2 ? 1 : -1);
    const eye = p.clone().addScaledVector(out, -1.45).addScaledVector(side, 0.5);
    const start: Lens = { x: eye.x, y: p.y - 0.06, z: eye.z, tx: p.x - side.x * 0.2, ty: p.y - 0.06, tz: p.z - side.z * 0.2, fov: 27 };
    tl.call(() => { d.key.x = p.x; d.key.z = p.z; d.focus.distance = 1.5; onFace(a); }, undefined, at);
    tl.set(d.camera, start, at).set(d.key, { power: 0 }, at);
    tl.to(d.key, { power: 1, duration: 0.16, ease: "power4.out" }, at + 0.05);
    if (!still) fly(tl, d, { x: eye.x + side.x * 0.12, z: eye.z + side.z * 0.12, fov: 25 }, CASTING_STEP, at, "none");
  });
  const end = 0.35 + cast.length * CASTING_STEP;
  tl.call(() => { onFace(null); d.eyes = null; }, undefined, end);
  tl.set(d.camera, { ...WIDE, y: 2.3, z: 5.9 }, end).set(d.key, { power: 0 }, end);
  tl.to(d, { ring: 1, duration: 0.5 }, end);
  fly(tl, d, WIDE, still ? 0.01 : 2.4, end, "power2.out");
  return tl;
}

export function wideShot(d: Direction, still: boolean): Timeline {
  const tl = cue(d);
  tl.call(nobody(d));
  tl.to(d.key, { power: 0, duration: 0.6 }, 0).to(d, { ring: 1, board: 0, day: 0, duration: 0.8 }, 0); // the round title takes the wall's place
  tl.to(d.focus, { blur: 0, duration: 0.5 }, 0);
  fly(tl, d, WIDE, still ? 0.01 : 2.2, 0);
  return tl;
}

/** Nobody speaks: everyone works in the light of the table, and the camera circles them. */
export function thinkingShot(d: Direction, agents: string[], still: boolean): Timeline {
  const tl = cue(d);
  tl.call(nobody(d));
  setThinking(d, agents);
  tl.to(d.key, { power: 0, duration: 0.8 }, 0).to(d, { ring: 0.16, board: 0.12, heat: 0.2, day: 0, duration: 1.6 }, 0);
  tl.to(d.focus, { blur: 0, duration: 0.5 }, 0);
  const orbit = { a: 0.25 };
  const place = () => {
    const r = 3.35;
    Object.assign(d.camera, { x: Math.sin(orbit.a) * r, y: 2.15 + Math.sin(orbit.a * 2) * 0.18, z: Math.cos(orbit.a) * r, tx: 0, ty: 1.34, tz: -0.35 });
  };
  const r = 3.35;
  fly(tl, d, { x: Math.sin(orbit.a) * r, y: 2.15 + Math.sin(0.5) * 0.18, z: Math.cos(orbit.a) * r, tx: 0, ty: 1.34, tz: -0.35, fov: 46 }, still ? 0.01 : 2.4, 0);
  // Swing back and forth across the open front of the table, never through a person.
  if (!still) tl.to(orbit, { a: -0.32, duration: 13, ease: "sine.inOut", yoyo: true, repeat: -1, onUpdate: place }, ">");
  return tl;
}

/** A line of dialogue. Cuts between lines, like film; the camera only drifts while someone talks. */
export function lineShot(d: Direction, places: Record<string, Place>, line: Line, index: number, seconds: number, still: boolean): Timeline {
  const tl = cue(d);
  const a = line.speaker, p = head(d, places, a), heat = ACTING[line.mood].heat;
  const other = line.to !== "all" && line.to !== a && places[line.to] ? line.to : null;
  const o = other ? head(d, places, other) : null;
  const out = new Vector3(p.x, 0, p.z).normalize(); // from the table toward the speaker
  const eyeline = (o ? o.clone().sub(p) : out.clone().negate()).setY(0).normalize();
  const across = new Vector3(-eyeline.z, 0, eyeline.x);
  // Stay on the table side of the eyeline, so the film never crosses the line.
  const inner = Math.sign(across.dot(out)) * -1 || 1;

  const close = (): [Lens, Partial<Lens>] => {
    const near = 1.42 - heat * 0.14;
    const eye = p.clone().addScaledVector(eyeline, near * Math.cos(0.5)).addScaledVector(across, inner * near * Math.sin(0.5));
    const lead = eyeline.clone().multiplyScalar(0.13); // leave room in the direction they look
    const lens = { x: eye.x, y: p.y + 0.02, z: eye.z, tx: p.x + lead.x, ty: p.y + 0.015, tz: p.z + lead.z, fov: 30 };
    return [lens, { x: eye.x + (p.x - eye.x) * 0.1, z: eye.z + (p.z - eye.z) * 0.1, fov: 28 }];
  };
  const overShoulder = (): [Lens, Partial<Lens>] => {
    const eye = o!.clone().addScaledVector(eyeline, 0.62).addScaledVector(across, inner * 0.4);
    const lens = { x: eye.x, y: o!.y + 0.1, z: eye.z, tx: p.x + across.x * inner * 0.1, ty: p.y - 0.14, tz: p.z + across.z * inner * 0.1, fov: 30 };
    return [lens, { fov: 27 }];
  };
  const group = (): [Lens, Partial<Lens>] => {
    const eye = p.clone().addScaledVector(out, -2.55).addScaledVector(new Vector3(-out.z, 0, out.x), index % 2 ? 0.75 : -0.75);
    const lens = { x: eye.x, y: 1.72, z: eye.z, tx: p.x, ty: p.y - 0.2, tz: p.z, fov: 36 };
    return [lens, { fov: 33 }];
  };
  const pick = index === 0 ? group : o && index % 3 === 1 ? overShoulder : !o && index % 2 === 0 ? group : close;
  const [from, to] = pick();
  const far = Math.hypot(from.x - p.x, from.y - p.y, from.z - p.z);

  tl.call(() => {
    Object.assign(d, { speaker: a, addressing: line.to, eyes: null, mood: line.mood, line: d.line + 1 });
    d.key.x = p.x; d.key.z = p.z;
    d.focus.distance = far; d.focus.blur = 1;
    Object.assign(d.camera, from);
  });
  tl.fromTo(d.key, { power: 0.7 }, { power: 1, duration: 0.5, ease: "power2.out" }, 0);
  tl.to(d, { ring: 0.36 - heat * 0.12, board: 0.4, day: 0, heat, duration: 0.9 }, 0);
  if (!still) fly(tl, d, to, Math.max(3, seconds + 1.5), 0.02, "sine.inOut");

  // On a longer line, look at the person it lands on, then come back.
  if (o && !still && seconds > 6.2 && pick === close) {
    const back = eyeline.clone().negate();
    const seen = o.clone().addScaledVector(back, 1.3).addScaledVector(across, inner * 0.62);
    const cut = (lens: Lens, sharp: number, at: Vector3) => () => {
      gsap.killTweensOf(d.camera);
      Object.assign(d.camera, lens);
      d.focus.distance = sharp;
      d.key.x = at.x; d.key.z = at.z;
    };
    const listener = { x: seen.x, y: o.y + 0.02, z: seen.z, tx: o.x, ty: o.y + 0.01, tz: o.z, fov: 30 };
    tl.call(cut(listener, 1.45, o), undefined, seconds * 0.45);
    tl.call(() => { cut({ ...from, fov: 28 }, far, p)(); gsap.to(d.camera, { ...to, fov: 26, duration: 6, ease: "sine.out" }); }, undefined, seconds * 0.45 + 2.1);
  }
  return tl;
}

/** The only moment the whole room is lit. */
export function verdictShot(d: Direction, still: boolean): Timeline {
  const tl = cue(d);
  tl.call(nobody(d, MODERATOR));
  tl.to(d.key, { power: 0, duration: 0.5 }, 0).to(d, { ring: 0, board: 0, heat: 0, duration: 0.7 }, 0);
  tl.to(d.focus, { blur: 0, duration: 0.4 }, 0);
  tl.to(d, { day: 1, ring: 1, duration: still ? 0.01 : 2.2, ease: "power2.out" }, still ? 0 : 0.95);
  fly(tl, d, { x: 0, y: 2.7, z: 6.1, tx: 0, ty: 1.35, tz: -0.6, fov: 42 }, still ? 0.01 : 3.4, 0.5, "power2.inOut");
  return tl;
}

/** -1 (left) to 1 (right): where a voice should come from in the current shot. */
export function sideOf(d: Direction, p: Place): number {
  const fx = d.camera.tx - d.camera.x, fz = d.camera.tz - d.camera.z, px = p.x - d.camera.x, pz = p.z - d.camera.z;
  const cross = fx * pz - fz * px;
  return Math.max(-1, Math.min(1, cross / (Math.hypot(fx, fz) * Math.hypot(px, pz) || 1)));
}
