"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  type AnimationAction, type AnimationClip, AnimationMixer, type Bone, type Group, MathUtils, type Material, Mesh, type Object3D, Quaternion,
  ShaderChunk, Vector3,
} from "three";
import { ACTING, CAST, type Clip, type Place } from "./cast";
import { type Direction, noteHead } from "./direction";
import { Face, HEARING, SPEAKING } from "./face";
import { useModel } from "./models";
import { dress } from "./skin";

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const TURNED = ["Bip01_Spine1", "Bip01_Spine2", "Bip01_Neck", "Bip01_Head"] as const;
type Joint = (typeof TURNED)[number];
const FADE = 0.55;
/** Pelvis height of the bodies the clips were acted on, in metres. */
const ACTED_AT = { f: 0.9194, m: 0.8952 };

/** Plays one clip at a time, always crossfading, and never lets one run into its own end. */
class Acting {
  readonly mixer: AnimationMixer;
  private actions = new Map<string, AnimationAction>();
  private now: AnimationAction | null = null;
  private list: Clip[] = [];
  private turn = 0;

  constructor(root: Object3D, clips: AnimationClip[], scale: number) {
    this.mixer = new AnimationMixer(root);
    for (const c of clips) {
      const own = c.clone();
      for (const t of own.tracks) if (t.name.endsWith(".position")) t.values = t.values.map((v) => v * scale);
      this.actions.set(c.name, this.mixer.clipAction(own));
    }
  }

  perform(list: Clip[], from = 0): void {
    if (list === this.list) return;
    this.list = list;
    this.turn = 0;
    this.start(from);
  }

  private start(from: number): void {
    const next = this.actions.get(this.list[this.turn % this.list.length])!;
    if (next === this.now) return;
    next.reset().setEffectiveWeight(1).play();
    next.time = from * next.getClip().duration * 0.5;
    if (this.now) next.crossFadeFrom(this.now, FADE, false);
    this.now = next;
  }

  update(dt: number): void {
    this.mixer.update(dt);
    const a = this.now;
    if (a && a.time > a.getClip().duration - FADE - 0.1) {
      this.turn++;
      this.start(0);
    }
  }

  stop(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot());
  }
}

const THINKING: Clip[] = ["think", "idle", "listen_tense"];
const NODS: Clip[] = ["nod", "nod_long"], SHAKES: Clip[] = ["refuse", "refuse_long"];
const DISAGREE = new Set(["firm", "doubtful", "confident"]);

interface Props { agent: string; place: Place; places: Record<string, Place>; direction: Direction; still: boolean; seed: number; absent: boolean }

export function Character({ agent, place, places, direction, still, seed, absent }: Props) {
  const role = CAST[agent];
  const { scene } = useModel(agent);
  const { animations } = useModel(`clips-${role.clips}`);
  const group = useRef<Group>(null);

  const rig = useMemo(() => {
    const joints = {} as Record<Joint, Bone>;
    let pelvis: Object3D | undefined;
    const dressed = new Map<Material, Material>();
    scene.traverse((o) => {
      if (TURNED.includes(o.name as Joint)) joints[o.name as Joint] = o as Bone;
      if (o.name === "Bip01_Pelvis") pelvis = o;
      if (o instanceof Mesh) {
        const m = o.material as Material;
        if (!dressed.has(m)) dressed.set(m, dress(m, ShaderChunk.lights_physical_pars_fragment));
        o.material = dressed.get(m)!;
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false; // skinned bounds are wrong once posed
        if (m.name === "hair") o.renderOrder = 1;
      }
    });
    // Measured once on the untouched model: the mixer moves the pelvis afterwards.
    const height = (scene.userData.pelvis ??= pelvis!.position.y) as number;
    const acting = new Acting(scene, animations, height / ACTED_AT[role.clips]);
    const base = Object.fromEntries(TURNED.map((n) => [n, joints[n].quaternion.clone()])) as Record<Joint, Quaternion>;
    const own: Record<string, Clip[]> = {};
    for (const [mood, a] of Object.entries(ACTING)) own[mood] = mood === "calm" ? role.own : seed % 2 ? a.talk : [...a.talk].reverse();
    return { joints, acting, base, own, face: new Face(scene) };
  }, [scene, animations, role, seed]);

  useEffect(() => () => rig.acting.stop(), [rig]);

  const s = useRef({ yaw: 0, pitch: 0, talk: 0, beat: 0, blinkAt: seed * 0.7, blink: 0, dartAt: 0, dartX: 0, dartY: 0, line: -1, reactAt: 0, reactUntil: 0, react: NODS });
  const tmp = useMemo(() => ({ world: new Quaternion(), parent: new Quaternion(), turn: new Quaternion(), axis: new Vector3(), head: new Vector3() }), []);

  useFrame((state, rawDt) => {
    if (absent) return;
    const dt = Math.min(rawDt, 0.05), t = state.clock.elapsedTime + seed * 7.3, p = s.current, { face, acting, joints, base } = rig;
    const speaking = direction.speaker === agent, talking = speaking && !direction.holding;
    const spokenTo = !speaking && (direction.addressing === agent || (direction.addressing === "all" && !!direction.speaker));
    const thinking = direction.thinking[agent]?.power ?? 0;
    const loud = speaking ? direction.voice : 0;
    p.talk = MathUtils.damp(p.talk, talking ? 1 : 0, 4, dt);
    p.beat = MathUtils.damp(p.beat, loud, 12, dt);

    // A listener takes a moment, then shows what they make of it.
    if (direction.line !== p.line) {
      p.line = direction.line;
      const roll = Math.abs(Math.sin(seed * 12.9 + direction.line * 78.2));
      const aimed = direction.addressing === agent;
      p.react = aimed && DISAGREE.has(direction.mood) ? SHAKES : NODS;
      p.reactAt = !direction.speaker || speaking ? Infinity : aimed ? t + 1 + roll * 1.2 : roll > 0.62 ? t + 1.5 + roll * 2 : Infinity;
      p.reactUntil = p.reactAt + 2.6;
    }
    const clips = talking ? rig.own[direction.mood] : speaking ? role.rest : thinking > 0.5 ? THINKING : t > p.reactAt && t < p.reactUntil ? p.react : role.rest;
    acting.perform(clips, speaking ? Math.abs(Math.sin(direction.line * 3.7 + seed)) * 0.6 : (seed % 3) * 0.3);

    // The mixer only writes joints whose value changed, so give it back its own last result first.
    for (const n of TURNED) joints[n].quaternion.copy(base[n]);
    acting.update(still ? (acting.mixer.time === 0 ? 0.01 : 0) : dt);
    for (const n of TURNED) base[n].copy(joints[n].quaternion);

    // Where to look: the person being answered, whoever is talking, the light over the table, or us.
    let tx = 0, ty = 1.25, tz = 0;
    const toward = speaking ? direction.addressing : direction.speaker ?? direction.eyes;
    if (toward && toward !== "all" && toward !== agent && places[toward]) {
      const h = direction.heads[toward];
      tx = places[toward].x; tz = places[toward].z; ty = h?.y ?? 1.6;
    } else if (toward) {
      tx = direction.camera.x; ty = direction.camera.y; tz = direction.camera.z;
    }
    const dx = tx - place.x, dz = tz - place.z, eyeY = direction.heads[agent]?.y ?? 1.6;
    const want = MathUtils.clamp(MathUtils.euclideanModulo(Math.atan2(dx, dz) - place.facing + Math.PI, Math.PI * 2) - Math.PI, -1.5, 1.5);
    const tilt = MathUtils.clamp(Math.atan2(eyeY - ty, Math.hypot(dx, dz)), -0.5, 0.5);
    p.yaw = MathUtils.damp(p.yaw, want * 0.86, speaking ? 3.6 : 2 + (seed % 3) * 0.6, dt);
    p.pitch = MathUtils.damp(p.pitch, tilt * 0.8, 3, dt);

    const facing = group.current!.quaternion;
    /** Turn a joint around an axis of the whole character, whatever the joint's own axes are. */
    const turn = (n: Joint, axis: Vector3, angle: number) => {
      const bone = joints[n];
      bone.parent!.getWorldQuaternion(tmp.parent);
      tmp.axis.copy(axis).applyQuaternion(facing).applyQuaternion(tmp.world.copy(tmp.parent).invert());
      bone.quaternion.premultiply(tmp.turn.setFromAxisAngle(tmp.axis.normalize(), angle));
      bone.updateMatrixWorld(true);
    };
    turn("Bip01_Spine1", Y, p.yaw * 0.14);
    turn("Bip01_Spine2", Y, p.yaw * 0.2);
    turn("Bip01_Neck", Y, p.yaw * 0.26);
    turn("Bip01_Head", Y, p.yaw * 0.4);
    turn("Bip01_Head", X, p.pitch + p.beat * 0.07 * role.energy + thinking * 0.06);
    turn("Bip01_Head", Z, p.talk * Math.sin(t * 1.1) * 0.035 * role.energy + (spokenTo ? 0.04 * Math.sin(t * 0.4) : 0));
    joints.Bip01_Head.getWorldPosition(tmp.head);
    noteHead(direction, agent, tmp.head);

    face.relax();
    if (speaking) {
      face.express(SPEAKING[direction.mood], 0.75 + p.beat * 0.5);
      face.say(direction.viseme, direction.voice);
      face.want("JawOpen", direction.voice * 0.1, 18);
      face.want("BrowInnerUp", p.beat * 0.16, 9);
    } else if (direction.speaker) {
      face.express(HEARING[direction.mood], direction.addressing === agent ? 1 : 0.4);
    } else if (thinking > 0.1) {
      face.express({ BrowDownLeft: 0.2, BrowDownRight: 0.26, EyeSquintLeft: 0.2, EyeSquintRight: 0.2, MouthPressLeft: 0.16, MouthPressRight: 0.16, MouthShrugUpper: 0.12 }, thinking);
    }
    // Eyes get there before the head does, and never sit perfectly still.
    if (t > p.dartAt) {
      p.dartAt = t + 0.5 + Math.random() * (thinking ? 0.9 : 2.2);
      const range = thinking > 0.5 ? 0.35 : speaking ? 0.14 : 0.07;
      p.dartX = (Math.random() - 0.5) * 2 * range;
      p.dartY = (Math.random() - 0.5) * range;
    }
    face.look(MathUtils.clamp((want - p.yaw) * 1.5, -0.8, 0.8) + (still ? 0 : p.dartX), MathUtils.clamp((p.pitch - tilt) * 1.2, -0.6, 0.6) + (still ? 0 : p.dartY));
    if (t > p.blinkAt) {
      p.blink = 1;
      p.blinkAt = t + 1.8 + Math.random() * 3.8;
    }
    p.blink = Math.max(0, p.blink - dt * 6.5);
    face.blink(still ? 0 : Math.sin(Math.min(1, p.blink) * Math.PI));
    face.update(dt);
  });

  return (
    <group ref={group} visible={!absent} position={[place.x, 0, place.z]} rotation-y={place.facing}>
      <primitive object={scene} />
    </group>
  );
}
