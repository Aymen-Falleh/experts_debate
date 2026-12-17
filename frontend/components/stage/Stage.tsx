"use client";

import { PerformanceMonitor } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, DepthOfField, EffectComposer, Noise, ToneMapping, Vignette } from "@react-three/postprocessing";
import { type DepthOfFieldEffect, ToneMappingMode } from "postprocessing";
import gsap from "gsap";
import { memo, Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { PerspectiveCamera } from "three";
import { MODERATOR } from "@/lib/roles";
import { seating } from "./cast";
import { Character } from "./Character";
import type { Direction } from "./direction";
import { Hologram } from "./Hologram";
import { WarRoom } from "./WarRoom";

function Camera({ direction, still }: { direction: Direction; still: boolean }) {
  const { size } = useThree();
  useFrame((state) => {
    const c = state.camera as PerspectiveCamera, d = direction.camera, t = still ? 0 : state.clock.elapsedTime;
    // Held by a person, not bolted down; a little less steady when it gets heated.
    const shake = 1 + direction.heat * 0.7;
    c.position.set(d.x + Math.sin(t * 0.43) * 0.014 * shake, d.y + Math.sin(t * 0.61) * 0.009 * shake, d.z + Math.cos(t * 0.37) * 0.014 * shake);
    c.lookAt(d.tx + Math.sin(t * 0.9) * 0.003 * shake, d.ty, d.tz);
    // Framing is designed for wide screens; on narrow ones open the lens so heads stay in frame.
    const fov = d.fov * Math.max(1, Math.min(1.75, 1.45 / (size.width / size.height)));
    if (Math.abs(c.fov - fov) > 0.01) {
      c.fov = fov;
      c.updateProjectionMatrix();
    }
  });
  return null;
}

/** Keeps whoever matters sharp and lets the room behind them melt. */
function Focus({ direction }: { direction: Direction }) {
  const effect = useRef<DepthOfFieldEffect>(null);
  useFrame(() => {
    const e = effect.current;
    if (!e) return;
    e.cocMaterial.focusDistance = direction.focus.distance;
    e.cocMaterial.focusRange = 1.1 + (1 - direction.focus.blur) * 30;
  });
  return <DepthOfField ref={effect} bokehScale={2.6} resolutionScale={0.5} worldFocusDistance={6} worldFocusRange={3} />;
}

function Ready({ onReady }: { onReady: () => void }) {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    // Build every shader behind the curtain, so the first close-up does not stutter.
    let live = true;
    gl.compileAsync(scene, camera).catch(() => {}).then(() => live && onReady());
    return () => { live = false; };
  }, [gl, scene, camera, onReady]);
  return null;
}

/** What to give up first when the machine is struggling. Faces stay sharp until the very end. */
const TIERS = [
  { dpr: 1.5, reflections: true, focus: true, samples: 4 },
  { dpr: 1.25, reflections: false, focus: true, samples: 4 },
  { dpr: 1, reflections: false, focus: true, samples: 4 },
  { dpr: 1, reflections: false, focus: false, samples: 4 },
  { dpr: 0.8, reflections: false, focus: false, samples: 0 },
];

interface Props { idea: string; selected: string[]; absent: string[]; direction: Direction; still: boolean; onReady: () => void }

function Stage({ idea, selected, absent, direction, still, onReady }: Props) {
  const places = useMemo(() => seating(selected), [selected]);
  // ?quality=0..4 pins a level, for testing and for screenshots.
  const [pinned] = useState(() => { const q = new URLSearchParams(location.search).get("quality"); return q && TIERS[+q] ? +q : null; });
  const [tier, setTier] = useState(pinned ?? 2);
  const q = TIERS[tier];
  return (
    <Canvas onCreated={(s) => { if (pinned !== null) Object.assign(window, { stage: s, direction, gsap, setTier }); }} shadows="percentage" dpr={q.dpr} camera={{ position: [0, 7.5, 6.5], fov: 38, near: 0.1, far: 40 }} gl={{ antialias: false, powerPreference: "high-performance" }} aria-hidden="true">
      {pinned === null && <PerformanceMonitor bounds={() => [38, 58]} flipflops={3} onDecline={() => setTier((t) => Math.min(TIERS.length - 1, t + 1))} onIncline={() => setTier((t) => Math.max(0, t - 1))} />}
      <Camera direction={direction} still={still} />
      <Suspense fallback={null}>
        <WarRoom idea={idea} places={places} direction={direction} still={still} rich={q.reflections} />
        {[MODERATOR, ...selected].map((a, i) => (
          <Character key={a} agent={a} place={places[a]} places={places} direction={direction} still={still} seed={i + 1} absent={absent.includes(a)} />
        ))}
        <Hologram agents={selected} direction={direction} still={still} />
        <Ready onReady={onReady} />
      </Suspense>
      {/* A new chain per level: taking the blur out of a running one leaves buffers that cannot be
          copied into each other, and the picture freezes. */}
      <EffectComposer key={`${q.focus}-${q.samples}`} multisampling={q.samples}>
        <>{q.focus && <Focus direction={direction} />}</>
        <Bloom mipmapBlur luminanceThreshold={1} intensity={0.85} radius={0.72} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        <Vignette offset={0.2} darkness={0.72} />
        <Noise premultiply opacity={0.3} />
      </EffectComposer>
    </Canvas>
  );
}

/** Memoised: subtitles change many times a second, and the scene must not be rebuilt for them. */
export default memo(Stage);
