import { DoubleSide, type Material, type MeshStandardMaterial } from "three";

/** Light does not stop dead at the edge of a face: it travels under the skin and comes out red.
 *  Only the diffuse part may wrap around like this; highlights blow up where the light grazes. */
const AFTER_HIGHLIGHT = "// Light reflected by the specular interface";
const SOFT_EDGE = `
	vec3 bleed = vec3( 0.42, 0.16, 0.09 );
	irradiance = saturate( ( vec3( dot( geometryNormal, directLight.direction ) ) + bleed ) / ( 1.0 + bleed ) ) * directLight.color;
	`;

function underSkin(m: MeshStandardMaterial, chunk: string): void {
  m.onBeforeCompile = (shader) => {
    const physical = chunk.replace(AFTER_HIGHLIGHT, SOFT_EDGE + AFTER_HIGHLIGHT);
    shader.fragmentShader = shader.fragmentShader.replace("#include <lights_physical_pars_fragment>", physical);
  };
  m.customProgramCacheKey = () => "under-skin";
}

/** The models ship with plain materials; each part gets what its real counterpart needs. */
export function dress(source: Material, chunk: string): Material {
  const m = source as MeshStandardMaterial;
  if (m.name === "head") {
    const skin = m.clone();
    skin.roughness = 0.94;
    skin.envMapIntensity = 0.9;
    skin.normalScale.setScalar(1.15);
    underSkin(skin, chunk);
    return skin;
  }
  const c = m.clone();
  if (m.name === "hair") {
    c.side = DoubleSide;
    c.transparent = true;
    c.alphaTest = 0.28; // solid enough to sort, soft enough at the tips
    c.depthWrite = true;
    c.roughness = 0.55;
    c.envMapIntensity = 0.8;
  } else if (m.name === "body") {
    c.envMapIntensity = 0.7;
  }
  return c;
}
