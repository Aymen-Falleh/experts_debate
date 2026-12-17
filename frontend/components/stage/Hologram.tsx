"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, type Group, InstancedBufferAttribute, type InstancedMesh, Object3D, PlaneGeometry, type PointLight, ShaderMaterial, Vector3 } from "three";
import { CAST } from "./cast";
import type { Direction } from "./direction";

const CORE = new Vector3(0, 1.72, 0);
const PAGES = 9;

const NOISE = `
  vec3 swirl(vec3 p, float t){ return vec3(sin(p.y*3.1+t)+sin(p.z*2.3-t*.7), sin(p.z*2.9+t*.8)+sin(p.x*2.1+t*.6), sin(p.x*3.3-t*.9)+sin(p.y*2.5+t*.5)); }`;

const seeded = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/** The shared thought: a restless cloud that tightens as more of the panel works on it. */
function cloud(): { geometry: BufferGeometry; material: ShaderMaterial } {
  const n = 2400, at = new Float32Array(n * 3), rnd = new Float32Array(n), next = seeded(11);
  for (let i = 0; i < n; i++) {
    const z = next() * 2 - 1, a = next() * Math.PI * 2, r = Math.sqrt(1 - z * z), d = i % 5 === 0 ? next() : 0.92 + next() * 0.08;
    at.set([r * Math.cos(a) * d, z * d, r * Math.sin(a) * d], i * 3);
    rnd[i] = next();
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(at, 3));
  geometry.setAttribute("aRnd", new BufferAttribute(rnd, 1));
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPower: { value: 0 }, uFlash: { value: 0 }, uPx: { value: 1 } },
    vertexShader: `attribute float aRnd; uniform float uTime,uPower,uFlash,uPx; varying float vA; varying float vHot; ${NOISE}
      void main(){ vec3 p=position; float t=uTime;
        p+=swirl(p*1.4,t*.9)*.13; float pulse=.5+.5*sin(t*2.2+p.y*5.+aRnd*2.); p*=.30+.05*pulse+uFlash*.22*aRnd;
        float c=cos(t*.35),s=sin(t*.35); p.xz=mat2(c,-s,s,c)*p.xz;
        vec4 mv=modelViewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv;
        vHot=pow(pulse,6.)*step(.8,aRnd)+uFlash; vA=uPower*(.22+.5*aRnd*pulse); gl_PointSize=uPx*(.7+aRnd*1.5+vHot)*(5.2/-mv.z); }`,
    fragmentShader: `varying float vA,vHot; void main(){ float d=length(gl_PointCoord-.5); if(d>.5) discard; vec3 c=mix(vec3(.28,.86,.92),vec3(1.,.93,.78),clamp(vHot,0.,1.)); gl_FragColor=vec4(c*(1.+vHot*2.),vA*smoothstep(.5,.05,d)); }`,
  });
  return { geometry, material };
}

/** What one expert adds: sparks that rise from their forehead and fall into the cloud. */
function stream(color: string, seed: number): { geometry: BufferGeometry; material: ShaderMaterial } {
  const n = 130, along = new Float32Array(n * 3), next = seeded(seed * 7919);
  for (let i = 0; i < n; i++) along.set([next(), next(), next()], i * 3);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(along, 3));
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPower: { value: 0 }, uFrom: { value: new Vector3() }, uTo: { value: CORE }, uTint: { value: new Color(color) }, uPx: { value: 1 } },
    vertexShader: `uniform float uTime,uPower,uPx; uniform vec3 uFrom,uTo; varying float vA;
      void main(){ float t=fract(position.x+uTime*(.16+.12*position.y)); vec3 up=mix(uFrom,uTo,.42)+vec3(0.,.48,0.);
        vec3 p=mix(mix(uFrom,up,t),mix(up,uTo,t),t); float w=(1.-t)*.06+.015; float a=position.z*40.+uTime*2.4+t*9.;
        p+=vec3(cos(a),sin(a*1.3),sin(a))*w; vec4 mv=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv;
        vA=uPower*smoothstep(0.,.12,t)*smoothstep(1.,.75,t); gl_PointSize=uPx*(1.+position.y*1.7)*(5.4/-mv.z); }`,
    fragmentShader: `uniform vec3 uTint; varying float vA; void main(){ float d=length(gl_PointCoord-.5); if(d>.5) discard; gl_FragColor=vec4(uTint*1.7,vA*smoothstep(.5,.0,d)); }`,
  });
  return { geometry, material };
}

/** The pages being read: sheets of light that turn around the cloud while a scan runs down them. */
const pageMaterial = () => new ShaderMaterial({
  transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
  uniforms: { uTime: { value: 0 }, uPower: { value: 0 } },
  vertexShader: `attribute float aSeed; varying vec2 vUv; varying float vSeed; void main(){ vUv=uv; vSeed=aSeed; gl_Position=projectionMatrix*viewMatrix*modelMatrix*instanceMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform float uTime,uPower; varying vec2 vUv; varying float vSeed;
    float h(float n){ return fract(sin(n*91.7+vSeed*37.)*4375.5); }
    void main(){ float rows=15.; float y=vUv.y*rows+floor(uTime*(1.+vSeed))*1.; float row=floor(y), f=fract(y);
      float len=.35+.5*h(row); float gap=step(.86,h(row+9.)); float text=step(.1,vUv.x)*step(vUv.x,.1+len*.85)*smoothstep(.2,.3,f)*smoothstep(.62,.5,f)*(1.-gap);
      float edge=max(step(.985,max(vUv.x,1.-vUv.x)),step(.99,max(vUv.y,1.-vUv.y)));
      float scan=smoothstep(.07,0.,abs(vUv.y-(1.-fract(uTime*.22+vSeed))));
      float found=step(.9,h(row+3.)); vec3 c=mix(vec3(.25,.8,.88),vec3(1.,.82,.5),found*text);
      gl_FragColor=vec4(c*(1.+scan*1.4),uPower*(.05+text*(.34+found*.5)+edge*.3+scan*.2)); }`,
});

const set = (m: ShaderMaterial, values: Record<string, number>) => { for (const k in values) m.uniforms[k].value = values[k]; };
const glow = (l: PointLight, power: number) => { l.intensity = power * 5.5; };

/** Shown while the panel works: their research made visible, in the middle of the table. */
export function Hologram({ agents, direction, still }: { agents: string[]; direction: Direction; still: boolean }) {
  const group = useRef<Group>(null), pages = useRef<InstancedMesh>(null), light = useRef<PointLight>(null);
  const core = useMemo(() => cloud(), []);
  const streams = useMemo(() => agents.map((a, i) => ({ agent: a, ...stream(CAST[a]?.accent ?? "#9fe", i + 1) })), [agents]);
  const sheet = useMemo(() => {
    const geometry = new PlaneGeometry(0.2, 0.27);
    geometry.setAttribute("aSeed", new InstancedBufferAttribute(new Float32Array(Array.from({ length: PAGES }, (_, i) => (i * 0.618) % 1)), 1));
    return { geometry, material: pageMaterial() };
  }, []);
  const o = useMemo(() => new Object3D(), []);
  const was = useRef({ count: 0, flash: 0 });

  useEffect(() => () => {
    for (const x of [core, sheet, ...streams]) { x.geometry.dispose(); x.material.dispose(); }
  }, [core, sheet, streams]);

  useFrame((state, dt) => {
    const busy = Object.values(direction.thinking).map((t) => t.power), power = busy.length ? Math.max(...busy) : 0, w = was.current;
    const count = busy.filter((v) => v > 0.98).length;
    if (count < w.count) w.flash = 1; // an answer just came in
    w.count = count;
    w.flash = Math.max(0, w.flash - dt * 1.3);
    group.current!.visible = power > 0.01;
    glow(light.current!, power * (1 + w.flash));
    if (power <= 0.01) return;
    const t = still ? 4 : state.clock.elapsedTime, uPx = state.gl.getPixelRatio() * (state.size.height / 800);
    set(core.material, { uTime: t, uPower: power, uFlash: w.flash, uPx: uPx * 2.1 });
    set(sheet.material, { uTime: t, uPower: power });
    for (const s of streams) {
      set(s.material, { uTime: t, uPower: direction.thinking[s.agent]?.power ?? 0, uPx: uPx * 2.1 });
      const h = direction.heads[s.agent];
      if (h) (s.material.uniforms.uFrom.value as Vector3).set(h.x * 0.97, h.y + 0.1, h.z * 0.97);
    }
    for (let i = 0; i < PAGES; i++) {
      const a = (i / PAGES) * Math.PI * 2 + t * (i % 2 ? 0.16 : 0.22), r = 0.58 + (i % 3) * 0.13;
      o.position.set(Math.cos(a) * r, CORE.y - 0.12 + Math.sin(t * 0.6 + i * 1.7) * 0.11 + (i % 3) * 0.09, Math.sin(a) * r);
      o.rotation.set(0, Math.PI / 2 - a, 0.04 * Math.sin(t + i));
      o.scale.setScalar(power * (0.8 + (i % 3) * 0.15));
      o.updateMatrix();
      pages.current!.setMatrixAt(i, o.matrix);
    }
    pages.current!.instanceMatrix.needsUpdate = true;
  });

  return (
    <group ref={group}>
      <points position={CORE} geometry={core.geometry} material={core.material} frustumCulled={false} />
      {streams.map((s) => <points key={s.agent} geometry={s.geometry} material={s.material} frustumCulled={false} />)}
      <instancedMesh ref={pages} args={[sheet.geometry, sheet.material, PAGES]} frustumCulled={false} />
      <pointLight ref={light} position={[0, 1.5, 0]} color="#6fe3ea" distance={5} decay={1.4} />
    </group>
  );
}
