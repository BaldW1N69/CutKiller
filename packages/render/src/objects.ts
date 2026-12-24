/**
 * The things of the 3D scenes, made here out of simple solids in the satin of the titles. Each is
 * about 1 unit in radius around its middle, faces the camera, and moves on its own.
 */
import { readFileSync } from "node:fs";
import { fontPath } from "@cutkiller/captions";
import type { Graphic } from "@cutkiller/core";
import { createCanvas, Image } from "canvas";
import type * as Three from "three";
import { clamp01, ease } from "./motion/kit";

type Lib = typeof Three;
type Scene = Extract<Graphic, { type: "space" }>["scene"];
export type ThingKind = Extract<Scene, { model: "object" }>["object"];

export interface Thing {
  group: Three.Group;
  /** Colour of the light that comes back from it. */
  glow: string;
  /** Its own movement, `s` seconds after it came in. */
  live: (s: number) => void;
}
interface Made {
  T: Lib;
  /** Colour of the edit. */
  tint: string;
  /** Shapes of a sign, 1 unit high, in the font of the titles. */
  sign: (text: string) => Three.Shape[] | undefined;
}

const WHITE = "#EEF2F5";
const DARK = "#1B2430";

const satin = (T: Lib, color: string, roughness = 0.45) =>
  new T.MeshPhysicalMaterial({ color, roughness, clearcoat: 0.25, clearcoatRoughness: 0.5 });

/** A picture as a texture; its rows are turned over, as spheres want them. */
function texture(T: Lib, file: string): Three.DataTexture {
  const image = new Image();
  image.src = readFileSync(fontPath(file));
  const { width, height } = image;
  const ctx = createCanvas(width, height).getContext("2d");
  ctx.translate(0, height);
  ctx.scale(1, -1);
  ctx.drawImage(image, 0, 0);
  const map = new T.DataTexture(
    new Uint8Array(ctx.getImageData(0, 0, width, height).data.buffer),
    width,
    height,
    T.RGBAFormat,
  );
  map.colorSpace = T.SRGBColorSpace;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

/** The Earth, its air, and something that goes around it. */
function earth({ T, tint }: Made): Thing {
  const group = new T.Group();
  const globe = new T.Mesh(
    new T.SphereGeometry(1, 96, 64),
    new T.MeshStandardMaterial({ map: texture(T, "assets/3d/earth.jpg"), roughness: 0.7 }),
  );
  const air = new T.Mesh(
    new T.SphereGeometry(1.08, 64, 48),
    new T.ShaderMaterial({
      transparent: true,
      side: T.BackSide,
      depthWrite: false,
      vertexShader:
        "varying vec3 n; void main() { n = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader:
        "varying vec3 n; void main() { float a = pow(max(0.0, -n.z) * 1.9, 2.2); gl_FragColor = vec4(0.33, 0.77, 1.0, clamp(a, 0.0, 0.75)); }",
    }),
  );
  const far = 1.32;
  const path = new T.CatmullRomCurve3(
    Array.from({ length: 121 }, (_, i) => {
      const a = (i / 120) * Math.PI * 2;
      return new T.Vector3(Math.cos(a) * far, 0, Math.sin(a) * far);
    }),
  );
  const line = new T.TubeGeometry(path, 300, 0.012, 8);
  const lineAll = line.index?.count ?? 0;
  const plain = () => new T.MeshBasicMaterial({ color: tint });
  const dot = new T.Mesh(new T.SphereGeometry(0.052, 24, 16), plain());
  const orbit = new T.Group();
  orbit.add(new T.Mesh(line, plain()), dot);
  orbit.rotation.set(0.5, 0, -0.4);
  group.add(globe, air, orbit);
  return {
    group,
    glow: "#8FC7F0",
    live: (s) => {
      globe.rotation.set(0.5, -0.35 + 0.3 * s, 0);
      const drawn = ease("ease-out-cubic", clamp01((s - 0.45) / 1.4));
      line.setDrawRange(0, Math.floor((lineAll * drawn) / 6) * 6);
      const a = drawn * Math.PI * 2 + Math.max(0, s - 1.85) * 0.5;
      dot.position.set(Math.cos(a) * far, 0, Math.sin(a) * far);
      orbit.visible = s > 0.45;
    },
  };
}

function rocket({ T, tint }: Made): Thing {
  const group = new T.Group();
  const ship = new T.Group();
  const lathe = (points: [number, number][], color: string) =>
    new T.Mesh(
      new T.LatheGeometry(new T.SplineCurve(points.map(([x, y]) => new T.Vector2(x, y))).getPoints(40), 64),
      satin(T, color),
    );
  const hull = lathe(
    [
      [0.22, -0.56],
      [0.33, -0.25],
      [0.34, 0.1],
      [0.24, 0.5],
    ],
    WHITE,
  );
  const nose = lathe(
    [
      [0.24, 0.5],
      [0.14, 0.76],
      [0.001, 0.96],
    ],
    tint,
  );
  const nozzle = new T.Mesh(new T.CylinderGeometry(0.17, 0.23, 0.13, 48), satin(T, DARK));
  nozzle.position.y = -0.61;
  const rim = new T.Mesh(new T.TorusGeometry(0.13, 0.035, 20, 48), satin(T, tint));
  rim.position.set(0, 0.2, 0.31);
  const glass = new T.Mesh(new T.SphereGeometry(0.13, 32, 24), satin(T, "#2C4A66", 0.15));
  glass.scale.z = 0.35;
  glass.position.set(0, 0.2, 0.3);
  ship.add(hull, nose, nozzle, rim, glass);
  const outline = new T.Shape();
  outline.moveTo(0.26, -0.12);
  outline.quadraticCurveTo(0.62, -0.32, 0.6, -0.8);
  outline.quadraticCurveTo(0.42, -0.6, 0.22, -0.54);
  outline.closePath();
  const fin = new T.ExtrudeGeometry(outline, {
    depth: 0.05,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 4,
    curveSegments: 16,
  });
  fin.translate(0, 0, -0.025);
  for (let i = 0; i < 4; i++) {
    const one = new T.Mesh(fin, satin(T, tint));
    one.rotation.y = 0.5 + (i * Math.PI) / 2;
    ship.add(one);
  }
  const flame = (color: string, r: number, h: number) => {
    const shape = new T.ConeGeometry(r, h, 32);
    shape.rotateX(Math.PI);
    shape.translate(0, -h / 2, 0);
    const one = new T.Mesh(shape, new T.MeshBasicMaterial({ color }));
    one.position.y = -0.66;
    return one;
  };
  const fire = [flame("#FF8A1F", 0.17, 0.52), flame("#FFE08A", 0.1, 0.3)];
  // The inner one, in front of the other.
  if (fire[1]) fire[1].position.z = 0.1;
  ship.add(...fire);
  group.add(ship);
  return {
    group,
    glow: "#FFD9A8",
    live: (s) => {
      // Its window stays in sight.
      ship.rotation.set(0.12, 0.6 * Math.sin(1.1 * s) - 0.15, 0);
      group.rotation.z = -0.42;
      ship.position.y = 0.05 * Math.sin(s * 2.2);
      for (const [i, one] of fire.entries())
        one.scale.y = 1 + 0.16 * Math.sin(s * 31 + i) + 0.1 * Math.sin(s * 47 + 2 * i);
    },
  };
}

function coin(made: Made, text: string): Thing {
  const { T, sign } = made;
  const GOLD = "#F2B632";
  const group = new T.Group();
  // Seen from the side: a disc whose edge stands out on both faces.
  const [r, t] = [1, 0.1];
  const half: [number, number][] = [
    [0, 0.6 * t],
    [0.8 * r, 0.6 * t],
    [0.83 * r, t],
    [0.96 * r, t],
    [r, 0.7 * t],
  ];
  const side = [...half, ...half.map(([x, y]) => [x, -y] as [number, number]).reverse()];
  const disc = new T.LatheGeometry(
    side.map(([x, y]) => new T.Vector2(x, y)),
    96,
  );
  disc.rotateX(Math.PI / 2);
  // From the inside out, its faces look inwards.
  const skin = satin(T, GOLD, 0.38);
  skin.side = T.DoubleSide;
  group.add(new T.Mesh(disc.toNonIndexed(), skin));
  const shapes = sign(text);
  if (shapes?.length) {
    const raised = new T.ExtrudeGeometry(shapes, {
      depth: 0.09,
      bevelThickness: 0.015,
      bevelSize: 0.012,
      bevelSegments: 3,
      curveSegments: 16,
    });
    raised.computeBoundingBox();
    const { min, max } = raised.boundingBox as Three.Box3;
    raised.translate(-(min.x + max.x) / 2, -(min.y + max.y) / 2, 0);
    const k = 1.02 / Math.max(max.y - min.y, max.x - min.x);
    raised.scale(k, k, 1);
    for (const back of [false, true]) {
      const one = new T.Mesh(raised, satin(T, "#FFF0C2", 0.38));
      one.position.z = (back ? -1 : 1) * 0.6 * t;
      if (back) one.rotation.y = Math.PI;
      group.add(one);
    }
  }
  return {
    group,
    glow: "#FFD98A",
    live: (s) => group.rotation.set(0.12, 0.62 * Math.cos(0.9 * s), 0),
  };
}

function clock({ T, tint }: Made): Thing {
  const group = new T.Group();
  const round = (r: number, depth: number, color: string, z: number) => {
    const shape = new T.CylinderGeometry(r, r, depth, 96);
    shape.rotateX(Math.PI / 2);
    const one = new T.Mesh(shape, satin(T, color));
    one.position.z = z;
    return one;
  };
  const rim = new T.Mesh(new T.TorusGeometry(0.93, 0.085, 28, 96), satin(T, tint));
  group.add(round(0.93, 0.12, WHITE, -0.02), rim);
  const bar = (w: number, h: number, color: string, z: number, up: number) => {
    const shape = new T.CapsuleGeometry(w / 2, h - w, 6, 16);
    shape.translate(0, up, 0);
    const one = new T.Mesh(shape, satin(T, color));
    one.position.z = z;
    one.scale.z = 0.5;
    return one;
  };
  for (let i = 0; i < 12; i++) {
    const long = i % 3 === 0;
    const mark = bar(long ? 0.055 : 0.035, long ? 0.17 : 0.1, DARK, 0.05, long ? 0.71 : 0.745);
    mark.rotation.z = (-i * Math.PI) / 6;
    group.add(mark);
  }
  const hour = bar(0.085, 0.46, DARK, 0.085, 0.18);
  const minute = bar(0.065, 0.72, DARK, 0.115, 0.29);
  const second = bar(0.03, 0.82, tint, 0.145, 0.27);
  group.add(hour, minute, second, round(0.065, 0.1, tint, 0.13));
  return {
    group,
    glow: "#D8E2EA",
    live: (s) => {
      group.rotation.set(-0.08, -0.38 + 0.28 * Math.sin(0.8 * s), 0);
      // Time goes by: from ten past ten, faster than it should.
      const turns = 10 + 1 / 6 + 0.5 * s;
      hour.rotation.z = (-turns / 12) * Math.PI * 2;
      minute.rotation.z = -turns * Math.PI * 2;
      second.rotation.z = -(0.55 + 0.9 * s) * Math.PI * 2;
    },
  };
}

function heart({ T }: Made): Thing {
  const group = new T.Group();
  const shape = new T.Shape();
  shape.moveTo(0, -0.86);
  shape.bezierCurveTo(-0.3, -0.56, -0.92, -0.16, -0.92, 0.34);
  shape.bezierCurveTo(-0.92, 0.72, -0.64, 0.86, -0.45, 0.86);
  shape.bezierCurveTo(-0.22, 0.86, -0.06, 0.72, 0, 0.52);
  shape.bezierCurveTo(0.06, 0.72, 0.22, 0.86, 0.45, 0.86);
  shape.bezierCurveTo(0.64, 0.86, 0.92, 0.72, 0.92, 0.34);
  shape.bezierCurveTo(0.92, -0.16, 0.3, -0.56, 0, -0.86);
  // Blown up from its middle: its outline, smaller and smaller towards the front and the back.
  const outline = shape.getSpacedPoints(160);
  const [rows, middle] = [40, 0.08];
  const at: number[] = [];
  const faces: number[] = [];
  for (let r = 0; r <= rows; r++) {
    const a = Math.PI * (r / rows - 0.5);
    const [wide, z] = [Math.max(0, Math.cos(a)) ** 0.7, 0.42 * Math.sin(a)];
    for (const q of outline) at.push(q.x * wide, middle + (q.y - middle) * wide, z);
  }
  const n = outline.length;
  for (let r = 0; r < rows; r++)
    for (let i = 0; i < n - 1; i++) {
      const [a, b] = [r * n + i, (r + 1) * n + i];
      faces.push(a, a + 1, b, b, a + 1, b + 1);
    }
  const body = new T.BufferGeometry();
  body.setAttribute("position", new T.Float32BufferAttribute(at, 3));
  body.setIndex(faces);
  body.computeVertexNormals();
  const skin = satin(T, "#E5383B", 0.35);
  skin.side = T.DoubleSide;
  group.add(new T.Mesh(body, skin));
  return {
    group,
    glow: "#FF9C9C",
    live: (s) => {
      group.rotation.set(0, -0.4 + 0.35 * Math.sin(0.9 * s), 0);
      // Two beats, then a rest.
      const at = (s % 1.1) / 1.1;
      const beat = (from: number) => Math.exp(-(((at - from) / 0.06) ** 2));
      group.scale.setScalar(1 + 0.07 * beat(0.18) + 0.05 * beat(0.42));
    },
  };
}

export function thing(kind: ThingKind, sign: string, made: Made): Thing {
  if (kind === "earth") return earth(made);
  if (kind === "rocket") return rocket(made);
  if (kind === "coin") return coin(made, sign);
  if (kind === "clock") return clock(made);
  return heart(made);
}
