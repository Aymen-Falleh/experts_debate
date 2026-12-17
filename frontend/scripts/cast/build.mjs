// Builds public/cast/ from Microsoft Rocketbox (MIT): six characters and two sets of acted clips.
// See README.md in this folder for the sources and tools it needs.
import { Accessor, Document, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, KHRTextureBasisu } from "@gltf-transform/extensions";
import { dedup, meshopt, prune, resample } from "@gltf-transform/functions";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";
import { Quaternion } from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";

const [src, out, what = "all"] = process.argv.slice(2);
globalThis.window ??= globalThis;

const CAST = {
  moderator: "Business_Female_01", marketing: "Female_Adult_05", sales: "Business_Male_05",
  product: "Male_Adult_03", teamlead: "Business_Female_02", engineer: "Male_Adult_09",
};
// Our name -> Rocketbox clip. Long clips are cut: no line lasts longer than this, and clips are crossfaded.
const MAX_SECONDS = 15;
const CLIPS = {
  idle: "idle_neutral_01",
  talk_calm: "gestic_talk_neutral_01", talk_explain: "gestic_talk_neutral_02", talk_plain: "gestic_talk_neutral_03",
  talk_relaxed: "gestic_talk_relaxed_01", talk_excited: "gestic_talk_excited_01", talk_eager: "gestic_talk_excited_02",
  talk_angry: "gestic_talk_angry_01", talk_nervous: "gestic_talk_nervous_01", talk_grave: "gestic_talk_sad_01",
  talk_assured: { f: "gestic_talk_self-assured_01", m: "gestic_talk_self_assured_01" },
  listen: "gestic_listen_neutral_01", listen_alt: "gestic_listen_neutral_02", listen_relaxed: "gestic_listen_relaxed_01",
  listen_tense: "gestic_listen_nervous_01", listen_angry: "gestic_listen_angry_01",
  nod: "gestic_listen_accept_01", nod_long: "gestic_listen_accept_03",
  refuse: "gestic_listen_deny_01", refuse_long: "gestic_listen_deny_03",
  shrug: "gestic_shrug_01", think: "gestic_thoughtful_01", present: "gestic_presentation_left_01",
};

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
const tmp = mkdtempSync(join(tmpdir(), "cast-"));
mkdirSync(out, { recursive: true });

async function ktx2(texture, size, { srgb, sharpest }) {
  const png = join(tmp, "t.png"), ktx = join(tmp, "t.ktx2");
  const img = sharp(Buffer.from(texture.getImage()));
  const { width, height } = await img.metadata();
  const k = Math.min(1, size / Math.max(width, height));
  await img.resize(Math.round(width * k), Math.round(height * k), { kernel: "lanczos3" }).ensureAlpha().png().toFile(png);
  execFileSync("ktx", ["create", "--format", srgb ? "R8G8B8A8_SRGB" : "R8G8B8A8_UNORM", "--assign-tf", srgb ? "srgb" : "linear",
    "--assign-primaries", srgb ? "bt709" : "none", "--generate-mipmap",
    ...(sharpest ? ["--encode", "uastc", "--uastc-quality", "2", "--uastc-rdo", "--uastc-rdo-l", "4", "--zstd", "19"] : ["--encode", "basis-lz", "--clevel", "3", "--qlevel", "255"]),
    png, ktx]);
  texture.setImage(new Uint8Array(readFileSync(ktx))).setMimeType("image/ktx2").setURI("");
}

async function character(role, id) {
  const doc = await io.read(join(src, "high", `${id}.high.glb`));
  for (const e of doc.getRoot().listExtensionsUsed()) if (e.extensionName === "EXT_texture_webp") e.dispose();
  doc.createExtension(KHRTextureBasisu).setRequired(true);
  for (const m of doc.getRoot().listMaterials()) {
    const part = { body: "body", head: "head", opacity: "hair", glasses: "glasses" }[m.getName().split("_").pop()];
    m.setName(part);
    const close = part !== "body";
    const colour = m.getBaseColorTexture(), normal = m.getNormalTexture(), rough = m.getMetallicRoughnessTexture();
    if (colour) await ktx2(colour, close ? 2048 : 1024, { srgb: true });
    if (normal) await ktx2(normal, 1024, { srgb: false, sharpest: true });
    if (rough) await ktx2(rough, close ? 1024 : 512, { srgb: false });
  }
  await doc.transform(dedup(), prune({ keepAttributes: true }), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  save(`${role}.glb`, await io.writeBinary(doc));
}

/** Bone rotations are the same in the FBX files and the models; only the pelvis needs the root folded in. */
const UP = new Quaternion(0.4859, 0.5137, 0.5137, 0.4859).normalize();
async function clips(sex) {
  const doc = new Document(), scene = doc.createScene(), buffer = doc.createBuffer(), nodes = new Map();
  const node = (name) => {
    if (!nodes.has(name)) { const n = doc.createNode(name); scene.addChild(n); nodes.set(name, n); }
    return nodes.get(name);
  };
  let fix = null;
  for (const [name, file] of Object.entries(CLIPS)) {
    const raw = readFileSync(join(src, "fbx", `${sex}_${file[sex] ?? file}.max.fbx`));
    const fbx = new FBXLoader().parse(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length), "");
    const take = fbx.animations[0], root = fbx.getObjectByName("Bip01"), find = (n) => take.tracks.find((t) => t.name === n);
    const rootTurn = find("Bip01.quaternion"), rootMove = find("Bip01.position"), hips = find("Bip01_Pelvis.quaternion");
    const anim = doc.createAnimation(name);
    const add = (bone, path, times, values, size) => {
      const keep = times.filter((t) => t <= MAX_SECONDS).length;
      const input = doc.createAccessor().setType(Accessor.Type.SCALAR).setArray(new Float32Array(times.slice(0, keep))).setBuffer(buffer);
      const output = doc.createAccessor().setType(size === 4 ? Accessor.Type.VEC4 : Accessor.Type.VEC3).setArray(new Float32Array(values.slice(0, keep * size))).setBuffer(buffer);
      const s = doc.createAnimationSampler().setInput(input).setOutput(output).setInterpolation("LINEAR");
      anim.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(node(bone)).setTargetPath(path).setSampler(s));
    };
    const q = new Quaternion(), r = new Quaternion(), turned = new Float32Array(hips.values.length), n = hips.times.length;
    const at = (track, i, rest) => track ? Array.from(track.values.slice(Math.min(i, track.times.length - 1) * rest.length, (Math.min(i, track.times.length - 1) + 1) * rest.length)) : rest;
    for (let i = 0; i < n; i++) {
      r.fromArray(at(rootTurn, i, root.quaternion.toArray()));
      q.fromArray(hips.values, i * 4).premultiply(r);
      fix ??= UP.clone().multiply(q.clone().invert());
      q.premultiply(fix).toArray(turned, i * 4);
    }
    add("Bip01_Pelvis", "rotation", hips.times, turned, 4);
    const moved = new Float32Array(n * 3), first = at(rootMove, 0, root.position.toArray());
    for (let i = 0; i < n; i++) {
      const p = at(rootMove, i, root.position.toArray());
      moved.set([(p[0] - first[0]) / 100, p[1] / 100, (p[2] - first[2]) / 100], i * 3);
    }
    add("Bip01_Pelvis", "translation", hips.times, moved, 3);
    for (const t of take.tracks) {
      const m = /^(Bip01_(?:Spine\d?|Neck|Head|[LR]_(?:Thigh|Calf|Foot|Toe0|Clavicle|UpperArm|Forearm|Hand|Finger\d+)))\.quaternion$/.exec(t.name);
      if (m) add(m[1], "rotation", t.times, t.values, 4);
    }
  }
  await doc.transform(resample({ tolerance: 4e-4 }), dedup(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  save(`clips-${sex}.glb`, await io.writeBinary(doc));
}

function save(name, bytes) {
  writeFileSync(join(out, name), bytes);
  console.log(name, `${(statSync(join(out, name)).size / 2 ** 20).toFixed(2)} MB`);
}

if (what !== "clips") for (const [role, id] of Object.entries(CAST)) await character(role, id);
if (what !== "cast") for (const sex of ["f", "m"]) await clips(sex);
rmSync(tmp, { recursive: true });
