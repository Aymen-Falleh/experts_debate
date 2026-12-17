import { MathUtils, type Mesh, type Object3D } from "three";
import type { Mood } from "@/lib/types";

/** ARKit face shapes, by the short names used below. */
type Shape = string;
export type Expression = Partial<Record<Shape, number>>;

const both = (name: string, v: number): Expression => ({ [`${name}Left`]: v, [`${name}Right`]: v });

/** How a mood looks, for the one who speaks. Kept small: real faces say a lot with little. */
export const SPEAKING: Record<Mood, Expression> = {
  calm: { BrowInnerUp: 0.08, ...both("MouthSmile", 0.06) },
  eager: { BrowInnerUp: 0.3, ...both("BrowOuterUp", 0.35), ...both("MouthSmile", 0.34), ...both("CheekSquint", 0.2), ...both("EyeWide", 0.12) },
  confident: { ...both("BrowOuterUp", 0.14), ...both("MouthSmile", 0.2), ...both("EyeSquint", 0.14) },
  doubtful: { BrowDownLeft: 0.35, BrowOuterUpRight: 0.5, ...both("EyeSquint", 0.28), MouthLeft: 0.14, ...both("MouthPress", 0.12) },
  worried: { BrowInnerUp: 0.62, ...both("MouthFrown", 0.24), ...both("EyeWide", 0.16), ...both("MouthStretch", 0.12) },
  firm: { ...both("BrowDown", 0.55), ...both("EyeSquint", 0.24), ...both("NoseSneer", 0.14), ...both("MouthPress", 0.1) },
  amused: { ...both("MouthSmile", 0.48), ...both("CheekSquint", 0.36), ...both("BrowOuterUp", 0.2), ...both("EyeSquint", 0.16) },
  thoughtful: { BrowInnerUp: 0.22, BrowDownRight: 0.2, ...both("EyeSquint", 0.18), ...both("MouthPress", 0.14) },
  agreeing: { BrowInnerUp: 0.16, ...both("MouthSmile", 0.26), ...both("CheekSquint", 0.14) },
};

/** What the person being spoken to looks like while they take it in. */
export const HEARING: Record<Mood, Expression> = {
  calm: { BrowInnerUp: 0.08 },
  eager: { ...both("MouthSmile", 0.12), BrowOuterUpRight: 0.22 },
  confident: { ...both("EyeSquint", 0.2), ...both("MouthPress", 0.12) },
  doubtful: { ...both("BrowDown", 0.22), ...both("MouthPress", 0.22) },
  worried: { BrowInnerUp: 0.4, ...both("MouthFrown", 0.1) },
  firm: { ...both("BrowDown", 0.4), ...both("MouthPress", 0.34), ...both("EyeSquint", 0.14) },
  amused: { ...both("MouthSmile", 0.34), ...both("CheekSquint", 0.2) },
  thoughtful: { BrowInnerUp: 0.18, ...both("EyeSquint", 0.12) },
  agreeing: { ...both("MouthSmile", 0.22) },
};

const VISEMES = ["Sil", "PP", "FF", "TH", "DD", "KK", "CH", "SS", "nn", "RR", "aa", "E", "I", "O", "U"];
// Full shapes look shouted at conversation volume; lips still have to meet on p, b, m, f and v.
const STRENGTH = [0, 1, 0.9, 0.62, 0.6, 0.55, 0.72, 0.62, 0.55, 0.55, 0.58, 0.56, 0.52, 0.7, 0.72];

/** Every face shape of one character, eased toward its target a little each frame. */
export class Face {
  private slots: { influences: number[]; index: number }[][] = [];
  private names = new Map<string, number>();
  private value: number[] = [];
  private target: number[] = [];
  private speed: number[] = [];
  private visemes: number[];

  constructor(root: Object3D) {
    root.traverse((o) => {
      const mesh = o as Mesh;
      for (const [full, index] of Object.entries(mesh.morphTargetDictionary ?? {})) {
        const name = full.replace(/^(?:AK_\d+|AA_VI_\d+)_/, "");
        let at = this.names.get(name);
        if (at === undefined) {
          at = this.slots.length;
          this.names.set(name, at);
          this.slots.push([]);
          this.value.push(0);
          this.target.push(0);
          this.speed.push(6);
        }
        this.slots[at].push({ influences: mesh.morphTargetInfluences!, index });
      }
    });
    this.visemes = VISEMES.map((v) => this.names.get(v) ?? -1);
  }

  /** Start a new frame: every shape heads back to rest unless something asks for it. */
  relax(): void {
    this.target.fill(0);
    this.speed.fill(5);
  }

  want(name: string, v: number, speed = 5): void {
    const i = this.names.get(name);
    if (i === undefined) return;
    this.target[i] = Math.min(1, this.target[i] + v);
    this.speed[i] = speed;
  }

  express(e: Expression, amount: number): void {
    for (const name in e) this.want(name, e[name]! * amount);
  }

  say(viseme: number, level: number): void {
    for (let i = 1; i < this.visemes.length; i++) {
      const at = this.visemes[i];
      if (at < 0) continue;
      if (i === viseme) this.target[at] = STRENGTH[i] * (i <= 2 ? 1 : 0.66 + level * 0.5);
      this.speed[at] = i === viseme ? 24 : 15; // shapes arrive fast and leave softer, so they overlap
    }
  }

  blink(closed: number): void {
    for (const n of ["EyeBlinkLeft", "EyeBlinkRight"]) this.want(n, closed, 60);
  }

  /** Eyes within the head: x to the character's left, y up, both about -1 to 1. */
  look(x: number, y: number): void {
    const s = 22;
    this.want("EyeLookOutLeft", Math.max(0, x), s); this.want("EyeLookInRight", Math.max(0, x), s);
    this.want("EyeLookInLeft", Math.max(0, -x), s); this.want("EyeLookOutRight", Math.max(0, -x), s);
    for (const side of ["Left", "Right"]) {
      this.want(`EyeLookUp${side}`, Math.max(0, y), s);
      this.want(`EyeLookDown${side}`, Math.max(0, -y), s);
    }
  }

  update(dt: number): void {
    for (let i = 0; i < this.slots.length; i++) {
      const v = (this.value[i] = MathUtils.damp(this.value[i], this.target[i], this.speed[i], dt));
      for (const s of this.slots[i]) s.influences[s.index] = v < 0.002 ? 0 : v;
    }
  }
}
