import { useGLTF } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import type { WebGLRenderer } from "three";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";

let textures: KTX2Loader | null = null;

/** Textures stay compressed on the graphics card; which format depends on the card. */
function withTextures(gl: WebGLRenderer) {
  textures ??= new KTX2Loader().setTranscoderPath("/basis/").setWorkerLimit(2).detectSupport(gl);
  return (loader: { setKTX2Loader: (l: KTX2Loader) => unknown }) => void loader.setKTX2Loader(textures!);
}

export function useModel(name: string) {
  const gl = useThree((s) => s.gl);
  return useGLTF(`/cast/${name}.glb`, false, true, withTextures(gl) as never);
}
