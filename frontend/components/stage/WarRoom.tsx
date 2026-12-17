"use client";

import { Environment, Lightformer, MeshReflectorMaterial } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending, BackSide, CanvasTexture, Color, CylinderGeometry, DoubleSide, type InstancedMesh, type Mesh, MeshBasicMaterial,
  Object3D, type DirectionalLight, type HemisphereLight, type Points, type PointLight, ShaderMaterial, SpotLight, SRGBColorSpace,
} from "three";
import { CAST, type Place } from "./cast";
import type { Direction } from "./direction";

const RING_Y = 4.15, RING_R = 2.2, TABLE_R = 1.62, TABLE_Y = 1.02;
const TUNGSTEN = new Color("#ffdfad");

/** The idea, huge on the wall, over a field of dots like an old situation map. */
function useBoard(idea: string) {
  const texture = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 2048; c.height = 820;
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, []);
  useEffect(() => {
    let live = true;
    const draw = () => {
      if (!live) return;
      const c = texture.image as HTMLCanvasElement, g = c.getContext("2d")!;
      g.fillStyle = "#06100d"; g.fillRect(0, 0, c.width, c.height);
      for (let y = 14; y < c.height; y += 22) for (let x = 14; x < c.width; x += 22) {
        const land = Math.sin(x * 0.0043 + 1.2) * Math.cos(y * 0.0088 - 0.6) + Math.sin(x * 0.011 + y * 0.006) * 0.45;
        g.fillStyle = land > 0.15 ? "rgba(126,214,178,0.30)" : "rgba(126,214,178,0.07)";
        g.beginPath(); g.arc(x, y, land > 0.15 ? 4.2 : 2.6, 0, 7); g.fill();
      }
      const words = idea.trim().split(/\s+/);
      let size = 190, lines: string[] = [];
      for (; size > 54; size -= 6) {
        g.font = `700 ${size}px "Familjen Grotesk Variable", sans-serif`;
        lines = []; let line = "";
        for (const w of words) {
          const next = line ? `${line} ${w}` : w;
          if (g.measureText(next).width > c.width - 220 && line) { lines.push(line); line = w; } else line = next;
        }
        lines.push(line);
        if (lines.length * size * 1.08 < c.height - 150) break;
      }
      if (size <= 54) lines = [...lines.slice(0, 11), "…"];
      g.fillStyle = "#f6f4ea"; g.textBaseline = "middle";
      g.shadowColor = "#06100d"; g.shadowBlur = 34;
      lines.forEach((l, i) => g.fillText(l, 110, c.height / 2 + (i - (lines.length - 1) / 2) * size * 1.08));
      g.shadowBlur = 0;
      texture.needsUpdate = true;
    };
    draw();
    void document.fonts.load('700 100px "Familjen Grotesk Variable"').then(draw);
    return () => { live = false; };
  }, [idea, texture]);
  return texture;
}

function Walls({ idea, direction }: { idea: string; direction: Direction }) {
  const board = useBoard(idea);
  const screen = useRef<MeshBasicMaterial>(null);
  const ribs = useRef<InstancedMesh>(null);
  const COUNT = 46;
  useEffect(() => {
    const o = new Object3D();
    for (let i = 0; i < COUNT; i++) {
      const a = (i / COUNT) * Math.PI * 2;
      o.position.set(Math.sin(a) * 10.4, 4, -Math.cos(a) * 10.4);
      o.rotation.set(0.16 * Math.cos(a), -a, 0.16 * Math.sin(a));
      o.updateMatrix();
      ribs.current!.setMatrixAt(i, o.matrix);
    }
    ribs.current!.instanceMatrix.needsUpdate = true;
  }, []);
  useFrame(() => screen.current?.color.setScalar(0.04 + direction.board * 0.95));
  return (
    <>
      <mesh position-y={4}><cylinderGeometry args={[11, 11, 9, 46, 1, true]} /><meshStandardMaterial color="#15191a" roughness={0.95} side={BackSide} /></mesh>
      <instancedMesh ref={ribs} args={[undefined, undefined, COUNT]}><boxGeometry args={[0.34, 9, 0.7]} /><meshStandardMaterial color="#2b3538" roughness={0.85} /></instancedMesh>
      <group position={[0, 3.2, -7.4]} rotation-x={0.1}>
        <mesh position-z={-0.08}><boxGeometry args={[11.3, 4.72, 0.12]} /><meshStandardMaterial color="#0c0f10" roughness={0.5} metalness={0.4} /></mesh>
        <mesh><planeGeometry args={[11, 4.4]} /><meshBasicMaterial ref={screen} map={board} toneMapped={false} /></mesh>
      </group>
    </>
  );
}

function Table() {
  const papers = useMemo(() => Array.from({ length: 11 }, (_, i) => {
    const a = (i / 11) * Math.PI * 2 + 0.2, r = 1.05 + ((i * 37) % 10) / 34;
    return { p: [Math.sin(a) * r, TABLE_Y + 0.032 + i * 0.0004, -Math.cos(a) * r] as const, r: -a + (((i * 53) % 10) - 5) / 12, folder: i % 3 === 0 };
  }), []);
  return (
    <group>
      <mesh position-y={TABLE_Y} receiveShadow castShadow><cylinderGeometry args={[TABLE_R, TABLE_R, 0.06, 72]} /><meshStandardMaterial color="#0f3a2e" roughness={1} /></mesh>
      <mesh position-y={TABLE_Y} rotation-x={Math.PI / 2} castShadow><torusGeometry args={[TABLE_R + 0.03, 0.07, 14, 90]} /><meshStandardMaterial color="#0d0b0a" roughness={0.22} metalness={0.2} /></mesh>
      <mesh position-y={0.5} castShadow><cylinderGeometry args={[1.0, 1.28, 1, 48]} /><meshStandardMaterial color="#0e1011" roughness={0.45} metalness={0.3} /></mesh>
      <mesh position-y={TABLE_Y + 0.034} rotation-x={-Math.PI / 2}><ringGeometry args={[0.62, 0.645, 64]} /><meshStandardMaterial color="#d8b467" roughness={0.4} metalness={0.7} /></mesh>
      {papers.map(({ p, r, folder }, i) => (
        <mesh key={i} position={p} rotation={[-Math.PI / 2, 0, r]} receiveShadow>
          <planeGeometry args={folder ? [0.27, 0.36] : [0.21, 0.297]} />
          <meshStandardMaterial color={folder ? "#4d3a20" : "#8f908a"} roughness={0.9} />
        </mesh>
      ))}
    </group>
  );
}

/** One at every seat. The collar glows for whoever has the floor. */
function Microphones({ places, direction }: { places: Record<string, Place>; direction: Direction }) {
  const collars = useRef<Record<string, MeshBasicMaterial | null>>({});
  const on = useMemo(() => new Color("#ff5a3c").multiplyScalar(2.4), []), off = useMemo(() => new Color("#1d0f0c"), []);
  useFrame(() => {
    for (const a in places) collars.current[a]?.color.lerp(direction.speaker === a ? on : off, 0.16);
  });
  return (
    <>
      {Object.entries(places).map(([agent, p]) => (
        <group key={agent} position={[p.x * 0.6, TABLE_Y + 0.03, p.z * 0.6]} rotation-y={p.facing + Math.PI}>
          <mesh position-y={0.012}><cylinderGeometry args={[0.05, 0.06, 0.024, 24]} /><meshStandardMaterial color="#101213" roughness={0.35} metalness={0.7} /></mesh>
          <mesh position={[0, 0.1, 0.035]} rotation-x={0.35}><cylinderGeometry args={[0.005, 0.005, 0.2, 8]} /><meshStandardMaterial color="#2a2d2f" roughness={0.3} metalness={0.9} /></mesh>
          <mesh position={[0, 0.2, 0.072]} rotation-x={0.35}><cylinderGeometry args={[0.0105, 0.0105, 0.01, 16]} /><meshBasicMaterial ref={(m) => void (collars.current[agent] = m)} color="#1d0f0c" toneMapped={false} /></mesh>
          <mesh position={[0, 0.226, 0.081]} rotation-x={0.35}><capsuleGeometry args={[0.012, 0.03, 6, 12]} /><meshStandardMaterial color="#0c0d0e" roughness={0.8} /></mesh>
        </group>
      ))}
    </>
  );
}

const beamMaterial = (strength: number) => new ShaderMaterial({
  transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
  uniforms: { uPower: { value: 0 }, uTime: { value: 0 }, uTint: { value: TUNGSTEN }, uStrength: { value: strength } },
  vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vW;
    void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vN=normalize(mat3(modelMatrix)*normal); vV=normalize(cameraPosition-w.xyz); gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vW; uniform float uPower,uTime,uStrength; uniform vec3 uTint;
    float h(vec3 p){ return fract(sin(dot(p,vec3(17.1,113.5,71.7)))*43758.5); }
    float n(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
    void main(){ // clamped: a tiny negative here becomes NaN, which bloom spreads over the whole frame
      float edge=pow(clamp(abs(dot(normalize(vN),normalize(vV))),0.,1.),1.8); float fall=pow(clamp(vUv.y,0.,1.),1.7);
      float smoke=.62+.55*n(vW*1.3+vec3(uTime*.05,-uTime*.09,0.)); gl_FragColor=vec4(uTint,edge*fall*smoke*uPower*uStrength); }`,
});

const accent = new Color();

/** The key lamp: over the table, a little to one side so faces get shape, low enough to reach the eyes. */
function aim(light: SpotLight, k: Direction["key"]) {
  light.position.set(k.x * 0.1 + k.z * 0.28, 3.15, k.z * 0.1 - k.x * 0.28);
  light.target.position.set(k.x, 1.3, k.z);
  light.target.updateMatrixWorld();
  light.intensity = k.power * 15;
}

const WARM = new Color("#ffe6c8"), COLD = new Color("#cfe3ff"), CALM_AIR = new Color("#3f7d8c"), HOT_AIR = new Color("#8c3a2c");

/** Conflict drains the warmth out of the light, and the far walls redden. */
function temper(light: SpotLight, air: (PointLight | null)[], sky: HemisphereLight, sun: DirectionalLight, d: Direction) {
  light.color.lerpColors(WARM, COLD, d.heat * 0.85);
  for (const a of air) if (a) { a.color.lerpColors(CALM_AIR, HOT_AIR, d.heat * 0.8); a.intensity = 26 + d.day * 60; }
  sky.intensity = 0.42 + d.day * 2.3;
  sun.intensity = d.day * 3.2;
}

/** Behind and above the speaker, in their colour, to cut them out of the dark. */
function backlight(light: PointLight, fill: PointLight, d: Direction) {
  const { x, z, power } = d.key;
  light.position.set(x * 1.42 - z * 0.22, 2.35, z * 1.42 + x * 0.22);
  if (d.speaker && CAST[d.speaker]) light.color.lerp(accent.set(CAST[d.speaker]?.accent ?? "#ffffff"), 0.12);
  light.intensity = power * 11;
  fill.position.set(d.camera.x, 1.15, d.camera.z);
  fill.intensity = power * 0.9;
}

function animateBeam(m: ShaderMaterial, power: number, time: number) {
  m.uniforms.uPower.value = power;
  m.uniforms.uTime.value = time;
}

function Lights({ direction, still }: { direction: Direction; still: boolean }) {
  const ring = useRef<MeshBasicMaterial>(null), pool = useRef<PointLight>(null), beam = useRef<Mesh>(null), rim = useRef<PointLight>(null), fill = useRef<PointLight>(null), dust = useRef<Points>(null);
  const airA = useRef<PointLight>(null), airB = useRef<PointLight>(null), sky = useRef<HemisphereLight>(null), sun = useRef<DirectionalLight>(null);
  const hall = useMemo(() => beamMaterial(0.1), []), shaft = useMemo(() => beamMaterial(0.16), []);
  const cone = useMemo(() => new CylinderGeometry(0.1, 0.68, 3.1, 40, 1, true).rotateX(-Math.PI / 2), []);
  const key = useMemo(() => {
    const l = new SpotLight("#ffead0", 0, 9, 0.42, 0.8, 1.3);
    l.castShadow = true;
    l.shadow.mapSize.set(1024, 1024);
    l.shadow.radius = 5;
    l.shadow.camera.near = 0.6;
    l.shadow.bias = -0.0006;
    l.shadow.normalBias = 0.03;
    return l;
  }, []);
  const motes = useMemo(() => {
    const p = new Float32Array(260 * 3);
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 260; i++) {
      const a = rnd() * 6.28, r = Math.sqrt(rnd()) * 3.2;
      p.set([Math.sin(a) * r, 0.4 + rnd() * 3.2, Math.cos(a) * r], i * 3);
    }
    return p;
  }, []);

  useFrame((state) => {
    const t = still ? 0 : state.clock.elapsedTime, r = direction.ring;
    ring.current!.color.copy(TUNGSTEN).multiplyScalar(0.05 + r * 3.4);
    pool.current!.intensity = r * (20 + direction.day * 16);
    const k = direction.key;
    aim(key, k);
    temper(key, [airA.current, airB.current], sky.current!, sun.current!, direction);
    backlight(rim.current!, fill.current!, direction);
    beam.current!.position.copy(key.position).lerp(key.target.position, 0.5);
    beam.current!.lookAt(key.target.position);
    for (const [m, power] of [[hall, r], [shaft, k.power]] as const) {
      animateBeam(m, power, t);
    }
    dust.current!.rotation.y = t * 0.012;
    dust.current!.position.y = Math.sin(t * 0.1) * 0.12;
  });
  return (
    <>
      <hemisphereLight ref={sky} args={["#6f93ab", "#14110d", 0.42]} />
      <directionalLight ref={sun} position={[2.5, 6, 6]} color="#fff0da" />
      <pointLight ref={airA} position={[-7, 1.2, -6]} color="#3f7d8c" intensity={26} distance={9} decay={1.8} />
      <pointLight ref={airB} position={[7, 1.2, -6]} color="#3f7d8c" intensity={26} distance={9} decay={1.8} />
      <pointLight ref={pool} position={[0, RING_Y - 0.25, 0]} color="#ffdcab" distance={11} decay={1.7} />
      <directionalLight position={[-5, 4, -7]} color="#6fa3c4" intensity={0.85} />
      <directionalLight position={[6, 3, -5]} color="#4f7f8f" intensity={0.5} />
      <pointLight ref={rim} distance={4.5} decay={1.5} /><pointLight ref={fill} color="#a9c4cc" distance={4} decay={1.2} />
      <primitive object={key} /><primitive object={key.target} />
      <mesh position-y={RING_Y} rotation-x={Math.PI / 2}><torusGeometry args={[RING_R, 0.055, 12, 110]} /><meshBasicMaterial ref={ring} toneMapped={false} /></mesh>
      <mesh position-y={RING_Y + 0.07} rotation-x={Math.PI / 2}><torusGeometry args={[RING_R, 0.11, 10, 90]} /><meshStandardMaterial color="#121415" roughness={0.5} metalness={0.6} /></mesh>
      {[0.6, 2.2, 3.75, 5.3].map((a) => (
        <mesh key={a} position={[Math.sin(a) * RING_R, RING_Y + 2.1, Math.cos(a) * RING_R]}><cylinderGeometry args={[0.012, 0.012, 4, 5]} /><meshStandardMaterial color="#1d2122" /></mesh>
      ))}
      <mesh position-y={RING_Y / 2 + 0.1} material={hall}><cylinderGeometry args={[RING_R, RING_R + 0.75, RING_Y - 0.2, 64, 1, true]} /></mesh>
      <mesh ref={beam} geometry={cone} material={shaft} />
      <points ref={dust}><bufferGeometry><bufferAttribute attach="attributes-position" args={[motes, 3]} /></bufferGeometry><pointsMaterial color="#ffe9c9" size={0.014} transparent opacity={0.5} depthWrite={false} blending={AdditiveBlending} /></points>
    </>
  );
}

export function WarRoom({ idea, places, direction, still, rich }: { idea: string; places: Record<string, Place>; direction: Direction; still: boolean; rich: boolean }) {
  return (
    <>
      <color attach="background" args={["#050707"]} />
      <fog attach="fog" args={["#070b0b", 7, 19]} />
      <Environment resolution={128} frames={1}>
        <Lightformer form="ring" intensity={1.4} color="#ffdfad" position={[0, 5, 0]} rotation-x={Math.PI / 2} scale={4} />
        <Lightformer intensity={0.55} color="#5d8ea8" position={[0, 2, -8]} scale={[12, 4, 1]} />
        <Lightformer intensity={0.9} color="#ffe7cc" position={[-5, 2.6, 4]} rotation-y={2.4} scale={[2.4, 1.2, 1]} />
        <Lightformer intensity={0.5} color="#cfe6ff" position={[5, 2.4, 4]} rotation-y={-2.4} scale={[2, 1, 1]} />
      </Environment>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[11, 64]} />
        {rich ? (
          <MeshReflectorMaterial resolution={512} blur={[260, 70]} mixBlur={1} mixStrength={2.2} mirror={0.55} depthScale={0.6} minDepthThreshold={0.4} maxDepthThreshold={1.3} color="#0b0e0f" roughness={0.75} metalness={0.5} />
        ) : (
          <meshStandardMaterial color="#0d1112" roughness={0.35} metalness={0.5} />
        )}
      </mesh>
      <Walls idea={idea} direction={direction} />
      <Table />
      <Microphones places={places} direction={direction} />
      <Lights direction={direction} still={still} />
    </>
  );
}
