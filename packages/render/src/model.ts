/**
 * Real 3D models (binary glTF), read without a browser and lit by a picture of the place they
 * stand in: they take its colours, and what shines on them reflects it.
 */
import { readFileSync } from "node:fs";
import { tr } from "@cutkiller/core";
import { createCanvas, Image } from "canvas";
import type * as Three from "three";
import type { GLTFParser } from "three/examples/jsm/loaders/GLTFLoader.js";

type Lib = typeof Three;

/** Longest side of a texture (px): a gag is not looked at any closer. */
const MAP = 1024;
/** Largest file read, and most triangles drawn. */
const MOST_BYTES = 80e6;
const MOST_TRIANGLES = 1.5e6;

interface Json {
  images?: { uri?: string; bufferView?: number }[];
  buffers?: { uri?: string }[];
  textures?: { source?: number; sampler?: number }[];
  samplers?: { wrapS?: number; wrapT?: number }[];
  materials?: Record<string, unknown>[];
  animations?: unknown;
  extensionsRequired?: string[];
  [k: string]: unknown;
}

/** What a model may ask for that is read here, or can do without. */
const FINE = /^KHR_(materials_|texture_transform|mesh_quantization|lights_)/;

const OLD_MATERIALS = "KHR_materials_pbrSpecularGlossiness";

/** Its file, with old materials said the new way, and nothing it would fetch elsewhere. */
function prepared(file: Buffer): ArrayBuffer {
  if (file.length > MOST_BYTES) throw new Error("the model is too heavy");
  if (file.length < 20 || file.readUInt32LE(0) !== 0x46546c67 || file.readUInt32LE(16) !== 0x4e4f534a)
    throw new Error("not a binary glTF model (.glb)");
  const end = 20 + file.readUInt32LE(12);
  const json = JSON.parse(file.toString("utf8", 20, end)) as Json;
  if ([...(json.images ?? []), ...(json.buffers ?? [])].some((x) => x.uri && !x.uri.startsWith("data:")))
    throw new Error("the model refers to other files");
  const unknown = (json.extensionsRequired ?? []).find((x) => !FINE.test(x));
  if (unknown) throw new Error(`the model needs ${unknown}, which is not read here`);
  delete json.animations;
  for (const m of json.materials ?? []) {
    const old = (m.extensions as Record<string, Record<string, unknown>> | undefined)?.[OLD_MATERIALS];
    if (!old) continue;
    m.pbrMetallicRoughness = {
      baseColorFactor: old.diffuseFactor ?? [1, 1, 1, 1],
      ...(old.diffuseTexture ? { baseColorTexture: old.diffuseTexture } : {}),
      metallicFactor: 0,
      roughnessFactor: 1 - 0.8 * Number(old.glossinessFactor ?? 0.5),
    };
    delete m.extensions;
  }
  // Said above in the words of today.
  if (Array.isArray(json.extensionsUsed))
    json.extensionsUsed = json.extensionsUsed.filter((x) => x !== OLD_MATERIALS);
  let text = JSON.stringify(json);
  while (Buffer.byteLength(text) % 4) text += " ";
  const head = Buffer.alloc(20);
  file.copy(head, 0, 0, 20);
  const body = Buffer.concat([head, Buffer.from(text), file.subarray(end)]);
  body.writeUInt32LE(body.length, 8);
  body.writeUInt32LE(Buffer.byteLength(text), 12);
  return body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer;
}

/** A picture of a model as a texture: its sides powers of two, as this OpenGL wants to repeat it. */
function mapOf(T: Lib, bytes: ArrayBuffer): Three.DataTexture {
  const image = new Image();
  image.src = Buffer.from(bytes);
  const side = (v: number) => Math.min(MAP, 2 ** Math.round(Math.log2(Math.max(1, v))));
  const [w, h] = [side(image.width), side(image.height)];
  const ctx = createCanvas(w, h).getContext("2d");
  ctx.quality = "best";
  ctx.drawImage(image, 0, 0, w, h);
  const map = new T.DataTexture(new Uint8Array(ctx.getImageData(0, 0, w, h).data.buffer), w, h, T.RGBAFormat);
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

/** Where the light comes from around an object: a panorama, sharp in its first row, softer in each next. */
export interface Around {
  map: Three.DataTexture;
}
const PANO = { w: 128, h: 64, rows: 4 } as const;

/**
 * The surroundings made out of a picture of the place (RGBA): in front of the object as it is,
 * behind the camera turned over, with a large soft light above on the left as in a studio.
 */
export function around(T: Lib, rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): Around {
  const { w, h, rows } = PANO;
  const linear = (v: number) => (v / 255) ** 2.2;
  let level = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      // The camera looks at the middle: the place goes around once each way.
      const u = Math.abs(((((x + 0.5) / w) * 2 + 0.5) % 2) - 1);
      const v = Math.min(1, Math.max(0, ((y + 0.5) / h - 0.5) * 1.3 + 0.5));
      const at = 4 * (Math.floor(v * (height - 1)) * width + Math.floor(u * (width - 1)));
      const box = (cx: number, cy: number, rx: number, ry: number) => {
        const d = Math.max(Math.abs((x + 0.5) / w - cx) / rx, Math.abs((y + 0.5) / h - cy) / ry);
        return 1 / (1 + Math.exp((d - 1) * 14));
      };
      // Longitudes: 0.25 is behind the camera, on its left before it.
      const lamp = 5.5 * box(0.12, 0.24, 0.07, 0.13) + 2.2 * box(0.42, 0.34, 0.03, 0.2);
      for (let k = 0; k < 3; k++)
        level[3 * (y * w + x) + k] = 1.15 * linear(rgba[at + k] as number) + lamp + 0.12;
    }
  const data = new Float32Array(w * h * rows * 4);
  for (let row = 0; row < rows; row++) {
    for (let i = 0; i < w * h; i++) {
      const to = 4 * (row * w * h + i);
      data.set(level.subarray(3 * i, 3 * i + 3), to);
      data[to + 3] = 1;
    }
    for (let n = 0; n < 2; n++) level = softer(level, w, h, [2, 5, 14][row] ?? 0);
  }
  const map = new T.DataTexture(data, w, h * rows, T.RGBAFormat, T.FloatType);
  map.minFilter = T.LinearFilter;
  map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return { map };
}

/** A panorama blurred over `r` px: it goes around sideways, and stops above and below. */
function softer(from: Float32Array<ArrayBuffer>, w: number, h: number, r: number): Float32Array<ArrayBuffer> {
  const pass = (src: Float32Array, sideways: boolean) => {
    const out = new Float32Array(src.length);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        for (let k = 0; k < 3; k++) {
          let sum = 0;
          for (let d = -r; d <= r; d++) {
            const [a, b] = sideways ? [(x + d + w) % w, y] : [x, Math.min(h - 1, Math.max(0, y + d))];
            sum += src[3 * (b * w + a) + k] as number;
          }
          out[3 * (y * w + x) + k] = sum / (2 * r + 1);
        }
    return out;
  };
  return pass(pass(from, true), false);
}

const AROUND_PARS = `
uniform sampler2D aroundMap;
vec3 aroundRow(vec2 uv, float row) {
  float y = clamp(uv.y, 0.5 / ${PANO.h}.0, 1.0 - 0.5 / ${PANO.h}.0);
  return texture2D(aroundMap, vec2(uv.x, (row + y) / ${PANO.rows}.0)).rgb;
}
vec3 aroundLight(vec3 d, float rough) {
  vec2 uv = vec2(fract(atan(d.z, d.x) / 6.2831853), acos(clamp(d.y, -1.0, 1.0)) / 3.1415927);
  float at = clamp(rough, 0.0, 1.0) * ${PANO.rows - 1}.0;
  float low = min(floor(at), ${PANO.rows - 2}.0);
  return mix(aroundRow(uv, low), aroundRow(uv, low + 1.0), at - low);
}
`;
const AROUND_LIT = `
#include <lights_fragment_end>
{
  vec3 seen = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix);
  vec3 facing = inverseTransformDirection(geometryNormal, viewMatrix);
  reflectedLight.indirectDiffuse += 0.8 * aroundLight(facing, 1.0) * material.diffuseColor;
  reflectedLight.indirectSpecular += aroundLight(seen, sqrt(material.roughness)) *
    EnvironmentBRDF(geometryNormal, geometryViewDir, material.specularColor, material.specularF90, material.roughness);
}
`;

/** Makes a material take its light from what is around. */
export function surrounded(material: Three.MeshStandardMaterial, from: Around): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.aroundMap = { value: from.map };
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <lights_physical_pars_fragment>",
        `#include <lights_physical_pars_fragment>${AROUND_PARS}`,
      )
      .replace("#include <lights_fragment_end>", AROUND_LIT);
  };
  material.customProgramCacheKey = () => "around";
}

/** A model in the middle of its group, 1 unit from there to its furthest point seen from any side. */
export async function readModel(T: Lib, path: string, from: Around): Promise<Three.Group> {
  const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
  const loader = new GLTFLoader();
  loader.register((parser: GLTFParser) => ({
    name: "pictures without a browser",
    async loadTexture(index: number) {
      const json = parser.json as Json;
      const asked = json.textures?.[index];
      const view = json.images?.[asked?.source ?? -1]?.bufferView;
      if (view === undefined) return new T.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
      const map = mapOf(T, (await parser.getDependency("bufferView", view)) as ArrayBuffer);
      const wrap = (v: number | undefined) =>
        v === 33071 ? T.ClampToEdgeWrapping : v === 33648 ? T.MirroredRepeatWrapping : T.RepeatWrapping;
      const sampler = json.samplers?.[asked?.sampler ?? -1];
      map.wrapS = wrap(sampler?.wrapS);
      map.wrapT = wrap(sampler?.wrapT);
      return map;
    },
  }));
  const { scene } = await loader.parseAsync(prepared(readFileSync(path)), "");
  scene.updateMatrixWorld(true);
  const group = new T.Group();
  let triangles = 0;
  scene.traverse((o) => {
    const mesh = o as Three.SkinnedMesh;
    if (!mesh.isMesh || !mesh.visible) return;
    const geometry = mesh.geometry;
    const at = geometry.getAttribute("position");
    triangles += (geometry.index?.count ?? at.count) / 3;
    if (triangles > MOST_TRIANGLES) throw new Error("the model has too many triangles");
    // As it stands: a skeleton is worked out once, here.
    const spot = new T.Vector3();
    const flat = new Float32Array(at.count * 3);
    for (let i = 0; i < at.count; i++)
      mesh
        .getVertexPosition(i, spot)
        .applyMatrix4(mesh.matrixWorld)
        .toArray(flat, 3 * i);
    const still = geometry.clone();
    still.morphAttributes = {};
    // Copied with it, they are those of before.
    still.boundingBox = null;
    still.boundingSphere = null;
    still.setAttribute("position", new T.BufferAttribute(flat, 3));
    for (const name of ["skinIndex", "skinWeight", "tangent"]) still.deleteAttribute(name);
    if (!mesh.isSkinnedMesh && still.getAttribute("normal"))
      still.getAttribute("normal").applyNormalMatrix(new T.Matrix3().getNormalMatrix(mesh.matrixWorld));
    else still.computeVertexNormals();
    // Turned inside out by a mirror, its triangles are read the other way round.
    const made = [mesh.material].flat().map((m) => dressed(T, m, from, mesh.matrixWorld.determinant() < 0));
    group.add(new T.Mesh(still, Array.isArray(mesh.material) ? made : (made[0] as Three.Material)));
  });
  const box = standing(T, group);
  if (box.isEmpty()) throw new Error("the model shows nothing");
  const middle = box.getCenter(new T.Vector3());
  const size = box.getSize(new T.Vector3());
  const inner = new T.Group();
  const k = 2 / Math.max(size.y, Math.hypot(size.x, size.z));
  group.position.copy(middle).multiplyScalar(-k);
  group.scale.setScalar(k);
  inner.add(group);
  inner.userData = { size: [size.x * k, size.y * k, size.z * k] };
  return inner;
}

/** Room a model takes on screen turned this much (degrees), in its own units. */
export function modelSize(model: Three.Group, turn: number): { w: number; h: number } {
  const [x, y, z] = (model.userData as { size: [number, number, number] }).size;
  const a = (turn * Math.PI) / 180;
  return { w: Math.abs(x * Math.cos(a)) + Math.abs(z * Math.sin(a)), h: y };
}

/** Width / height of a model turned this much; throws when it cannot be read. */
export async function modelShape(path: string, turn: number): Promise<number> {
  const T = await import("three");
  const { w, h } = modelSize(await readModel(T, path, around(T, new Uint8Array(4), 1, 1)), turn);
  return w / h;
}

/** Takes away the floor a model was shown on, and gives the room the rest takes. */
function standing(T: Lib, group: Three.Group): Three.Box3 {
  const boxes = group.children.map((part) => ({ part, box: new T.Box3().setFromObject(part) }));
  const all = (of: typeof boxes) => of.reduce((sum, b) => sum.union(b.box), new T.Box3());
  for (const one of boxes) {
    const rest = all(boxes.filter((b) => b !== one && b.part.parent));
    if (rest.isEmpty()) continue;
    const [a, b] = [one.box.getSize(new T.Vector3()), rest.getSize(new T.Vector3())];
    const under = one.box.max.y < rest.min.y + 0.12 * b.y;
    if (under && a.y < 0.08 * Math.max(a.x, a.z) && a.x * a.z > 1.5 * b.x * b.z) group.remove(one.part);
  }
  return all(boxes.filter((b) => b.part.parent));
}

function dressed(T: Lib, from: Three.Material, light: Around, mirrored: boolean): Three.Material {
  const m = from as Three.MeshPhysicalMaterial;
  if (!m.isMeshStandardMaterial) return from;
  // No clear glass here: what lets the light through is seen through.
  if (m.transmission > 0) {
    m.opacity = Math.min(m.opacity, 1 - 0.65 * m.transmission);
    m.transparent = true;
    m.transmission = 0;
  }
  m.side = mirrored && m.side === T.FrontSide ? T.BackSide : m.side;
  m.roughness = Math.max(0.08, m.roughness);
  surrounded(m, light);
  return m;
}

/** A model seen from several sides (degrees), as JPEG pictures. */
export async function objectViews(path: string, turns: readonly number[]): Promise<Buffer[]> {
  const { Space } = await import("./space");
  const [W, H] = [640, 440];
  const space = await Space.open(W, H);
  if (!space)
    throw new Error(
      tr("no OpenGL here (on Linux: xvfb-run -a)", "pas d'OpenGL ici (sous Linux : xvfb-run -a)"),
    );
  try {
    const { T } = space;
    const model = await readModel(T, path, around(T, new Uint8Array([150, 160, 170, 255]), 1, 1));
    const scene = new T.Scene();
    const key = new T.DirectionalLight(0xffffff, 1.5);
    key.position.set(-0.45, 0.7, 0.9);
    const root = new T.Group();
    root.add(model);
    root.scale.setScalar(0.44 * H);
    scene.add(key, root);
    return turns.map((turn) => {
      root.rotation.set(0.13, (turn * Math.PI) / 180, 0, "YXZ");
      const out = createCanvas(W, H);
      const ctx = out.getContext("2d");
      ctx.fillStyle = "#8D959E";
      ctx.fillRect(0, 0, W, H);
      ctx.drawImage(space.picture(scene, { x: 0, y: 0, w: W, h: H }, T.NeutralToneMapping), 0, 0, W, H);
      return out.toBuffer("image/jpeg");
    });
  } finally {
    space.dispose();
  }
}
