/**
 * Contact sheet of the 12 animations, over a drawn speaker (nobody real): one detailed sheet
 * per animation (9:16 and 16:9, short and long texts, light and dark picture, start, strong
 * moment, end), the overviews to show, and a film of the twelve in a row.
 *
 *   pnpm tsx fixtures/motion-board.ts --out out/motion-board [--only swap,ring] [--no-film]
 *   pnpm tsx fixtures/motion-board.ts --readme animations.png
 */
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { ffmpeg } from "@cutkiller/media";
import {
  type Box,
  cueCount,
  type Edl,
  type EdlInput,
  type MotionContent,
  parseEdl,
} from "../packages/core/src";
import {
  type Canvas,
  type CanvasRenderingContext2D,
  createCanvas,
} from "../packages/render/node_modules/canvas";
import { GraphicsPainter } from "../packages/render/src";
import { drawText, registerFonts, textWidth } from "../packages/render/src/motion/kit";
import { renderVideo } from "../packages/render/src/video";
import { PresetRegistry, themeOf } from "../packages/style/src";

const FPS = 30;
const THEMES = ["magazine", "minimal", "cinema", "cinema-bold"] as const;
type Theme = (typeof THEMES)[number];
type Tone = "light" | "dark";
type Length = "short" | "long";
type GraphicInput = NonNullable<EdlInput["graphics"]>[number];

interface Format {
  name: "vertical" | "horizontal";
  W: number;
  H: number;
  /** Middle of the face and half its height, as fractions of the frame's width and height. */
  face: { x: number; y: number; r: number };
  /** Where an animation goes, clear of the face; that of the name strip. */
  box: Box;
  low: Box;
}
const VERTICAL: Format = {
  name: "vertical",
  W: 1080,
  H: 1920,
  face: { x: 0.5, y: 0.3, r: 0.105 },
  box: { x: 0.07, y: 0.49, w: 0.86, h: 0.31 },
  low: { x: 0.07, y: 0.64, w: 0.74, h: 0.14 },
};
const HORIZONTAL: Format = {
  name: "horizontal",
  W: 1920,
  H: 1080,
  face: { x: 0.27, y: 0.38, r: 0.17 },
  box: { x: 0.49, y: 0.13, w: 0.46, h: 0.74 },
  low: { x: 0.05, y: 0.72, w: 0.5, h: 0.2 },
};

// ---------------------------------------------------------------- the speaker

const TONES = {
  light: {
    wall: ["#F1EEE8", "#CFC8BC"],
    lights: [
      ["#FFFFFF", 0.82, 0.2, 0.4],
      ["#8FA38A", 0.08, 0.55, 0.22],
      ["#B98F6B", 0.95, 0.78, 0.2],
    ],
    skin: ["#E9B897", "#C98E6C"],
    hair: "#3A2A22",
    top: ["#3E5C76", "#2B4257"],
  },
  dark: {
    wall: ["#1D2733", "#0A0E14"],
    lights: [
      ["#E08A3C", 0.86, 0.24, 0.2],
      ["#2F6F8F", 0.1, 0.4, 0.42],
      ["#8A3F2B", 0.95, 0.8, 0.25],
    ],
    skin: ["#C98F6D", "#6F4836"],
    hair: "#17120F",
    top: ["#6E2F35", "#33161B"],
  },
} as const;

/** Somebody in front of a camera, in a room out of focus. Drawn, and nobody in particular. */
function speaker(f: Format, tone: Tone): Canvas {
  const { W, H } = f;
  const look = TONES[tone];
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  const wall = ctx.createLinearGradient(0, 0, W, H);
  wall.addColorStop(0, look.wall[0]);
  wall.addColorStop(1, look.wall[1]);
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, W, H);
  for (const [color, x, y, r] of look.lights) {
    const radius = r * Math.max(W, H) * 0.8;
    const glow = ctx.createRadialGradient(x * W, y * H, 0, x * W, y * H, radius);
    glow.addColorStop(0, `${color}E0`);
    glow.addColorStop(0.5, `${color}66`);
    glow.addColorStop(1, `${color}00`);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
  }
  const u = f.face.r * H;
  ctx.translate(f.face.x * W, f.face.y * H);
  ctx.scale(u, u);
  const shape = (fill: string | CanvasGradient, draw: () => void) => {
    ctx.beginPath();
    draw();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  const across = (from: string, to: string, x0: number, x1: number) => {
    const g = ctx.createLinearGradient(x0, -0.3, x1, 0.3);
    g.addColorStop(0, from);
    g.addColorStop(1, to);
    return g;
  };
  const skin = across(look.skin[0], look.skin[1], -0.5, 0.95);
  // Shoulders, neck, collar.
  shape(across(look.top[0], look.top[1], -2, 2), () => {
    ctx.moveTo(-2.75, 9);
    ctx.bezierCurveTo(-2.7, 3, -2.4, 2.05, -1.35, 1.72);
    ctx.bezierCurveTo(-0.7, 1.5, -0.5, 1.45, -0.42, 1.2);
    ctx.lineTo(0.42, 1.2);
    ctx.bezierCurveTo(0.5, 1.45, 0.7, 1.5, 1.35, 1.72);
    ctx.bezierCurveTo(2.4, 2.05, 2.7, 3, 2.75, 9);
  });
  shape(look.skin[1], () => {
    ctx.moveTo(-0.4, 0.5);
    ctx.lineTo(-0.44, 1.42);
    ctx.bezierCurveTo(-0.3, 1.78, 0.3, 1.78, 0.44, 1.42);
    ctx.lineTo(0.4, 0.5);
  });
  // Hair behind, ears, head, hair in front.
  shape(look.hair, () => ctx.ellipse(0, -0.24, 0.83, 0.92, 0, 0, 2 * Math.PI));
  for (const side of [-1, 1])
    shape(skin, () => ctx.ellipse(side * 0.74, 0.08, 0.11, 0.2, side * 0.15, 0, 2 * Math.PI));
  shape(skin, () => {
    ctx.moveTo(-0.72, -0.25);
    ctx.bezierCurveTo(-0.74, 0.45, -0.45, 0.98, 0, 1);
    ctx.bezierCurveTo(0.45, 0.98, 0.74, 0.45, 0.72, -0.25);
    ctx.bezierCurveTo(0.68, -0.95, -0.68, -0.95, -0.72, -0.25);
  });
  shape(look.hair, () => {
    ctx.moveTo(-0.76, 0.02);
    ctx.bezierCurveTo(-0.95, -1.05, -0.2, -1.22, 0.15, -1.14);
    ctx.bezierCurveTo(0.75, -1.12, 0.92, -0.6, 0.76, 0.02);
    ctx.bezierCurveTo(0.72, -0.3, 0.62, -0.48, 0.42, -0.6);
    ctx.bezierCurveTo(0.05, -0.42, -0.4, -0.45, -0.58, -0.52);
    ctx.bezierCurveTo(-0.7, -0.35, -0.72, -0.2, -0.76, 0.02);
  });
  const ink = tone === "light" ? "#2A1C16" : "#0F0907";
  ctx.lineCap = "round";
  ctx.strokeStyle = ink;
  for (const side of [-1, 1]) {
    shape(ink, () => ctx.ellipse(side * 0.29, 0.02, 0.055, 0.07, 0, 0, 2 * Math.PI));
    ctx.lineWidth = 0.055;
    ctx.beginPath();
    ctx.moveTo(side * 0.17, -0.18);
    ctx.quadraticCurveTo(side * 0.3, -0.25, side * 0.44, -0.17);
    ctx.stroke();
  }
  ctx.strokeStyle = look.skin[1];
  ctx.lineWidth = 0.045;
  ctx.beginPath();
  ctx.moveTo(0.02, 0.08);
  ctx.quadraticCurveTo(0.12, 0.32, -0.03, 0.34);
  ctx.stroke();
  ctx.strokeStyle = "#8E4A40";
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  ctx.moveTo(-0.2, 0.58);
  ctx.quadraticCurveTo(0, 0.69, 0.22, 0.56);
  ctx.stroke();
  return canvas;
}
type CanvasGradient = ReturnType<CanvasRenderingContext2D["createLinearGradient"]>;

// ---------------------------------------------------------------- the twelve

interface Animation {
  key: string;
  /** What the user calls it. */
  name: string;
  /** Its graphic, starting at frame 0, and the frame it is at its best. */
  make: (f: Format, length: Length) => { graphic: GraphicInput; best: number };
}

const DURATION = 4 * FPS;

const motion = (
  key: string,
  name: string,
  texts: Record<Length, MotionContent>,
  o: {
    cues?: Partial<Record<Length, number[]>>;
    zone?: "over" | "full";
    best?: number;
    box?: (f: Format) => Box;
  } = {},
): Animation => ({
  key,
  name,
  make: (f, length) => {
    const content = texts[length];
    const n = cueCount(content);
    const cues =
      o.cues?.[length] ?? Array.from({ length: n }, (_, i) => 18 + Math.round((i * 54) / Math.max(1, n - 1)));
    const zone = o.zone ?? "over";
    const box = o.box?.(f) ?? (zone === "full" ? { x: 0, y: 0, w: 1, h: 1 } : f.box);
    const graphic: GraphicInput = {
      id: key,
      type: "motion",
      fromFrame: 0,
      toFrame: DURATION,
      content,
      cues,
      zone,
      box,
      origin: "manual",
      hides: [],
    };
    return { graphic, best: o.best ?? 105 };
  },
});

/** A title over the shot, a word every few frames. */
const title = (
  key: string,
  name: string,
  lines: Record<Length, [string, boolean][]>,
  mark?: "underline" | "highlight" | "circle",
): Animation => ({
  key,
  name,
  make: (f, length) => {
    let k = 0;
    return {
      best: 105,
      graphic: {
        id: key,
        type: "title",
        style: "over",
        fromFrame: 0,
        toFrame: DURATION,
        box: f.box,
        ...(mark && { mark }),
        lines: lines[length].map(([text, accent]) => ({
          accent,
          words: text.split(" ").map((word) => ({ text: word, fromFrame: 6 + 8 * k++ })),
        })),
      },
    };
  },
});

const TWELVE: Animation[] = [
  title("phrase", "Phrase mot à mot", {
    short: [
      ["Et là,", false],
      ["tout change", true],
    ],
    long: [
      ["Ce que personne", false],
      ["ne t’avait expliqué", false],
      ["sur l’œil du monteur", true],
    ],
  }),
  title(
    "surligne",
    "Phrase surlignée",
    {
      short: [
        ["Garde", false],
        ["le silence", true],
      ],
      long: [
        ["Une coupe se décide", false],
        ["à l’écoute", true],
        ["bien avant l’étalonnage", false],
      ],
    },
    "highlight",
  ),
  {
    key: "nombre",
    name: "Nombre",
    make: (f, length) => ({
      best: 100,
      graphic: {
        id: "nombre",
        type: "counter",
        fromFrame: 0,
        toFrame: DURATION,
        to: length === "short" ? 1250 : 12_480.5,
        decimals: length === "short" ? 0 : 1,
        suffix: length === "short" ? "" : " km",
        label: length === "short" ? "plans à trier" : "parcourus à vélo pour les repérages",
        x: f.name === "vertical" ? 0.5 : 0.72,
        y: f.name === "vertical" ? 0.6 : 0.42,
        sizeRel: f.name === "vertical" ? 0.13 : 0.2,
      },
    }),
  },
  motion(
    "ring",
    "Anneau",
    {
      short: { model: "ring", percent: 42, label: "du temps passé à écouter" },
      long: { model: "ring", percent: 87.5, label: "des plans écartés au premier dérushage" },
    },
    { cues: { short: [48], long: [48] } },
  ),
  motion("chart", "Graphique", {
    short: {
      model: "chart",
      kind: "bars",
      items: [
        { label: "Tournage", value: 2 },
        { label: "Dérushage", value: 3 },
        { label: "Montage", value: 8 },
      ],
      unit: "h",
      emphasize: 2,
    },
    long: {
      model: "chart",
      kind: "bars",
      items: [
        { label: "Écriture", value: 4.5 },
        { label: "Repérages", value: 6 },
        { label: "Tournage", value: 12.5 },
        { label: "Montage", value: 31 },
        { label: "Étalonnage", value: 7.25 },
      ],
      unit: "heures par film",
      emphasize: 3,
    },
  }),
  motion("checklist", "Liste cochée", {
    short: {
      model: "checklist",
      title: "Avant de tourner",
      items: ["Batterie pleine", "Micro testé", "Carte vidée"],
    },
    long: {
      model: "checklist",
      title: "À vérifier avant chaque tournage",
      items: [
        "Écouter le micro au casque",
        "Régler la balance des blancs",
        "Éteindre le réfrigérateur",
        "Vérifier l’arrière-plan, côté fenêtre",
        "Garder dix secondes de silence",
      ],
    },
  }),
  motion("swap", "Mot qui change", {
    short: {
      model: "swap",
      prefix: "Un film, c’est",
      options: ["des images", "du rythme", "une histoire"],
      suffix: "",
    },
    long: {
      model: "swap",
      prefix: "Avant de filmer, j’écris toujours",
      options: ["une idée", "un déroulé", "la dernière phrase"],
      suffix: "et je m’y tiens jusqu’à la fin.",
    },
  }),
  motion("annotate", "Mot annoté", {
    short: {
      model: "annotate",
      text: "Le plus dur, c’est le dérushage",
      emphasis: "dérushage",
      note: "trier tout ce qu’on a filmé",
    },
    long: {
      model: "annotate",
      text: "Un raccord dans le mouvement se coupe pendant le geste, jamais une fois la main posée",
      emphasis: "pendant le geste",
      note: "L’œil suit la main : il ne voit pas la coupe",
    },
  }),
  motion("quote", "Citation", {
    short: {
      model: "quote",
      quote: "On coupe quand l’émotion est passée, jamais avant.",
      name: "Camille Exemple",
      role: "cheffe monteuse",
      emphasis: "jamais avant",
    },
    long: {
      model: "quote",
      quote:
        "J’ai longtemps cru qu’un bon montage se remarquait. Aujourd’hui, je préfère qu’on me dise à la fin : « Je n’ai pas vu le temps passer. »",
      name: "Maximilienne Exemple-Lefèvre",
      role: "réalisatrice et étalonneuse",
      emphasis: "Je n’ai pas vu le temps passer.",
    },
  }),
  motion(
    "lower-third",
    "Bandeau nom",
    {
      short: { model: "lower-third", name: "Camille Exemple", role: "Cheffe monteuse" },
      long: {
        model: "lower-third",
        name: "Maximilienne Exemple-Lefèvre",
        role: "Réalisatrice et étalonneuse indépendante",
      },
    },
    { box: (f) => f.low },
  ),
  motion("headline", "Grand titre", {
    short: {
      model: "headline",
      lines: [
        { text: "Moins de plans", voice: "display" },
        { text: "plus de sens", voice: "accent" },
      ],
      caption: "La règle des trois regards",
      align: "center",
    },
    long: {
      model: "headline",
      lines: [
        { text: "L’étalonnage commence", voice: "display" },
        { text: "bien avant la première caméra", voice: "accent" },
      ],
      caption: "Ce que la lumière décide à ta place, dès le repérage",
      align: "bottom-left",
    },
  }),
  motion(
    "chapitre",
    "Carton de chapitre",
    {
      short: {
        model: "headline",
        lines: [
          { text: "Le silence", voice: "display" },
          { text: "travaille pour toi", voice: "accent" },
        ],
        kicker: "Chapitre 2",
        align: "center",
      },
      long: {
        model: "headline",
        lines: [
          { text: "Écouter avant de couper", voice: "display" },
          { text: "ou comment un silence s’étire", voice: "accent" },
        ],
        kicker: "Troisième partie",
        caption: "Six exercices à faire avec tes propres rushes",
        align: "center",
      },
    },
    { zone: "full" },
  ),
];

/** Six of them in English, for the README. */
const inEnglish = (content: MotionContent) => motion(content.model, "", { short: content, long: content });
const README: Animation[] = [
  title("phrase", "", {
    short: [
      ["And then", false],
      ["it clicked", true],
    ],
    long: [],
  }),
  inEnglish({
    model: "chart",
    kind: "bars",
    items: [
      { label: "Filming", value: 2 },
      { label: "Sorting", value: 3 },
      { label: "Editing", value: 8 },
    ],
    unit: "h",
    emphasize: 2,
  }),
  inEnglish({
    model: "checklist",
    title: "Before you film",
    items: ["Battery full", "Mic tested", "Card empty"],
  }),
  inEnglish({ model: "ring", percent: 42, label: "of the time spent listening" }),
  inEnglish({
    model: "annotate",
    text: "The hard part is sorting",
    emphasis: "sorting",
    note: "watching all you filmed",
  }),
  inEnglish({
    model: "quote",
    quote: "Cut when the emotion has passed, never before.",
    name: "Camille Example",
    role: "film editor",
    emphasis: "never before",
  }),
];

/** Drawn on the detailed sheets only: other models, and the other face of some. */
const OTHERS: Animation[] = [
  motion("texte-courbe", "Texte sur une courbe", {
    short: { model: "curve", text: "au fil de l'eau", shape: "wave" },
    long: { model: "curve", text: "et tout recommence ici", shape: "arch" },
  }),
  motion(
    "fenetre",
    "Vidéo dans les lettres",
    {
      short: { model: "window", lines: ["Tokyo"], ground: "dark", lettering: "poster" },
      long: { model: "window", lines: ["Bord", "de mer"], ground: "light", lettering: "heavy" },
    },
    { zone: "full" },
  ),
  motion("mot-change", "Un mot en devient un autre", {
    short: { model: "morph", words: ["Doute", "Route"] },
    long: { model: "morph", words: ["Comprendre", "Construire", "Recommencer"] },
  }),
  motion("carte", "Carte", {
    short: { model: "map", places: [{ name: "Japon" }], route: false },
    long: {
      model: "map",
      places: [{ name: "Chicago" }, { name: "Londres" }, { name: "Dubaï" }],
      route: true,
    },
  }),
  motion("frise", "Frise", {
    short: {
      model: "timeline",
      items: [
        { when: "1893", label: "Chicago" },
        { when: "2000", label: "Londres" },
      ],
    },
    long: {
      model: "timeline",
      items: [
        { when: "1893", label: "80 mètres" },
        { when: "2000", label: "135 mètres" },
        { when: "2021", label: "250 mètres" },
      ],
    },
  }),
  motion("schema", "Schéma", {
    short: { model: "diagram", shape: "chain", parts: ["Le moteur", "La roue"] },
    long: { model: "diagram", shape: "cycle", parts: ["Évaporation", "Nuages", "Pluie", "Rivières"] },
  }),
  motion("courbe", "Graphique en courbe", {
    short: {
      model: "chart",
      kind: "line",
      items: [
        { label: "Lundi", value: 3 },
        { label: "Mercredi", value: 5 },
        { label: "Vendredi", value: 14 },
      ],
      unit: "h",
      emphasize: 2,
    },
    long: {
      model: "chart",
      kind: "line",
      items: [
        { label: "Janvier", value: 1200 },
        { label: "Février", value: 900 },
        { label: "Mars", value: 1650 },
        { label: "Avril", value: 2100 },
        { label: "Mai", value: 1480 },
        { label: "Juin", value: 2875 },
      ],
      unit: "minutes montées",
    },
  }),
];

// ---------------------------------------------------------------- drawing

const registry = await PresetRegistry.load();
const params = (theme: Theme) => themeOf(registry, `${theme}@1`);
// The colours of these older graphics are stated by the edit: here, those of the theme.
const inTheme = (g: GraphicInput, theme: Theme): GraphicInput =>
  g.type === "motion" ||
  g.type === "lottie" ||
  g.type === "space" ||
  g.type === "decor" ||
  g.type === "filter" ||
  g.type === "cutout" ||
  g.type === "bars" ||
  g.type === "wordmark" ||
  g.type === "label" ||
  g.type === "tracker" ||
  g.type === "viewfinder"
    ? g
    : { ...g, color: params(theme).text, accent: params(theme).accent };

function edlOf(
  f: Format,
  theme: Theme,
  graphics: GraphicInput[],
  clips?: { path: string; at: number }[],
): Edl {
  const shots = clips ?? [{ path: "speaker.png", at: 0 }];
  const parsed = parseEdl({
    version: "1.6.0",
    output: {
      format: f.name === "vertical" ? "short" : "long",
      width: f.W,
      height: f.H,
      fps: FPS,
      video: { bitrateMbps: 2.4, preset: "medium", crf: 21 },
      audio: {},
      theme: `${theme}@1`,
      language: "fr",
    },
    sources: Object.fromEntries(
      shots.map(({ path }, i) => [`s${i}`, { path, still: true, hasAudio: false }]),
    ),
    video: [
      {
        id: "main",
        clips: shots.map(({ at }, i) => ({ id: `c${i}`, source: `s${i}`, in: 0, out: DURATION / FPS, at })),
      },
    ],
    graphics,
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics, null, 2));
  return parsed.edl;
}

const backgrounds = new Map<string, Canvas>();
const speakerOf = (f: Format, tone: Tone) => {
  const key = `${f.name} ${tone}`;
  const made = backgrounds.get(key) ?? speaker(f, tone);
  backgrounds.set(key, made);
  return made;
};

/** Frames of an animation over the speaker. */
function frames(
  a: Animation,
  f: Format,
  length: Length,
  tone: Tone,
  theme: Theme,
  at: (best: number) => number[],
) {
  const { graphic, best } = a.make(f, length);
  const painter = new GraphicsPainter(edlOf(f, theme, [inTheme(graphic, theme)]), f.W, f.H, params(theme));
  return at(best).map((t) => {
    const canvas = createCanvas(f.W, f.H);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(speakerOf(f, tone), 0, 0);
    painter.draw(ctx, t);
    return canvas;
  });
}

/** Whether something drawn over the shot could stand on the face. */
function clearOfFace(f: Format): boolean {
  const { x, y, r } = f.face;
  const w = (r * f.H * 0.85) / f.W;
  return [f.box, f.low].every(
    (b) => b.x > x + w || b.x + b.w < x - w || b.y > y + r || b.y + b.h < y - r * 1.2,
  );
}

const LABEL = {
  file: "assets/fonts/inter/Inter-ExtraBold.ttf",
  family: "Inter",
  weight: 800,
  italic: false,
};
const PAPER = "#F4F2EE";
const INK = "#15151A";

/** Pictures in columns, a line of text over each. */
function sheet(
  heading: string,
  cells: { label: string; picture: Canvas }[],
  o: { columns: number; width: number; labelPx: number },
): Canvas {
  const first = cells[0]?.picture;
  if (!first) throw new Error("planche vide");
  const gap = Math.round(o.width * 0.06);
  const h = Math.round((o.width * first.height) / first.width);
  const head = Math.round(o.labelPx * 1.75);
  const top = Math.round(o.labelPx * 3);
  const rows = Math.ceil(cells.length / o.columns);
  const canvas = createCanvas(gap + o.columns * (o.width + gap), top + rows * (h + head + gap));
  const ctx = canvas.getContext("2d");
  ctx.quality = "best";
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const style = { font: LABEL, tracking: -0.01, fill: INK };
  drawText(ctx, heading, gap, o.labelPx * 2, { ...style, px: o.labelPx * 1.35 });
  cells.forEach(({ label, picture }, i) => {
    const x = gap + (i % o.columns) * (o.width + gap);
    const y = top + Math.floor(i / o.columns) * (h + head + gap);
    let px = o.labelPx;
    while (textWidth(ctx, label, LABEL, px, -0.01) > o.width) px *= 0.97;
    drawText(ctx, label, x, y + o.labelPx * 1.05, { ...style, px });
    ctx.drawImage(picture, x, y + head, o.width, h);
  });
  return canvas;
}

const save = (path: string, canvas: Canvas) =>
  writeFile(path, canvas.toBuffer("image/png", { compressionLevel: 9 }));

/** Twelve pictures of an animation in a format: text × tone × moment. */
async function detail(out: string, a: Animation): Promise<void> {
  for (const f of [VERTICAL, HORIZONTAL]) {
    const cells = (["short", "long"] as const).flatMap((length) =>
      (["light", "dark"] as const).flatMap((tone) =>
        frames(a, f, length, tone, "magazine", (best) => [12, 40, best]).map((picture, i) => ({
          label: `${length === "short" ? "court" : "long"} · ${["début", "repère", "fin"][i]}`,
          picture,
        })),
      ),
    );
    const columns = f.name === "vertical" ? 6 : 3;
    const width = f.name === "vertical" ? 300 : 620;
    await save(
      join(out, `detail-${a.key}-${f.name}.png`),
      sheet(a.name, cells, { columns, width, labelPx: 26 }),
    );
  }
}

async function overviews(out: string): Promise<void> {
  const at = (a: Animation, f: Format, i: number, theme: Theme = "magazine") =>
    frames(a, f, "short", i % 2 ? "dark" : "light", theme, (best) => [best])[0] as Canvas;
  for (const f of [VERTICAL, HORIZONTAL])
    await save(
      join(out, `apercu-${f.name}.png`),
      sheet(
        "Les 12 animations",
        TWELVE.map((a, i) => ({
          label: `${i + 1}. ${a.name}`,
          picture: at(a, f, i + (Math.floor(i / 3) % 2)),
        })),
        { columns: 3, width: f.name === "vertical" ? 640 : 720, labelPx: 54 },
      ),
    );
  const NAMES: Record<Theme, string> = {
    magazine: "Magazine",
    minimal: "Minimal",
    cinema: "Cinéma",
    "cinema-bold": "Cinéma gras",
  };
  const three = ["headline", "chart", "quote"].map((key) => TWELVE.find((a) => a.key === key) as Animation);
  await save(
    join(out, "apercu-themes.png"),
    sheet(
      "Les 4 thèmes",
      three.flatMap((a, row) =>
        THEMES.map((theme) => ({ label: NAMES[theme], picture: at(a, VERTICAL, row, theme) })),
      ),
      { columns: 4, width: 520, labelPx: 50 },
    ),
  );
}

/** The twelve in a row, through the renderer of the edits. */
async function film(path: string): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "ck-board-"));
  try {
    const f = VERTICAL;
    const { display: font } = params("magazine");
    const clips: { path: string; at: number }[] = [];
    const graphics: GraphicInput[] = [];
    for (const [i, a] of TWELVE.entries()) {
      const at = i * DURATION;
      const picture = createCanvas(f.W, f.H);
      const ctx = picture.getContext("2d");
      ctx.drawImage(speakerOf(f, i % 2 ? "dark" : "light"), 0, 0);
      const fill = i % 2 ? "#FFFFFF" : INK;
      drawText(ctx, `${i + 1}/12  ${a.name}`, 76, 190, { font, px: 40, tracking: -0.01, fill });
      await writeFile(join(dir, `${i}.png`), picture.toBuffer("image/png"));
      clips.push({ path: `${i}.png`, at });
      graphics.push(shifted(inTheme(a.make(f, "short").graphic, "magazine"), at + 6, DURATION - 6));
    }
    const mute = join(dir, "mute.wav");
    const seconds = (TWELVE.length * DURATION) / FPS;
    await ffmpeg([
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "anullsrc=r=48000:cl=stereo",
      "-t",
      String(seconds),
      mute,
    ]);
    await renderVideo(edlOf(f, "magazine", graphics, clips), dir, mute, path, registry);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** A graphic that starts at 0 moved to `by`, ending `length` frames after the shot it is on starts. */
function shifted(g: GraphicInput, by: number, length: number): GraphicInput {
  const moved = { ...g, fromFrame: by, toFrame: by - 6 + length };
  if (moved.type === "motion") return { ...moved, cues: moved.cues.map((c) => c + by) };
  if (moved.type === "title")
    return {
      ...moved,
      lines: moved.lines.map((l) => ({
        ...l,
        words: l.words.map((w) => ({ ...w, fromFrame: w.fromFrame + by })),
      })),
    };
  return moved;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      out: { type: "string", default: "out/motion-board" },
      only: { type: "string" },
      "no-film": { type: "boolean", default: false },
      readme: { type: "string" },
    },
  });
  if (values.readme) {
    const pictures = README.map((a, i) => {
      const tone = (i + Math.floor(i / 3)) % 2 ? "dark" : "light";
      return frames(a, HORIZONTAL, "short", tone, "magazine", (best) => [best])[0] as Canvas;
    });
    const [w, h, gap] = [640, 360, 12];
    const canvas = createCanvas(3 * w + 2 * gap, 2 * h + gap);
    const ctx = canvas.getContext("2d");
    ctx.quality = "best";
    pictures.forEach((p, i) => {
      ctx.drawImage(p, (i % 3) * (w + gap), Math.floor(i / 3) * (h + gap), w, h);
    });
    return save(resolve(values.readme), canvas);
  }
  const out = resolve(values.out);
  await mkdir(out, { recursive: true });
  registerFonts([LABEL]);
  for (const f of [VERTICAL, HORIZONTAL])
    if (!clearOfFace(f)) throw new Error(`cadre sur le visage : ${f.name}`);
  const only = values.only?.split(",");
  for (const a of [...TWELVE, ...OTHERS]) if (!only || only.includes(a.key)) await detail(out, a);
  if (only) return;
  await overviews(out);
  if (values["no-film"]) return;
  const path = join(out, "apercu.mp4");
  await film(path);
  if (existsSync(path)) console.log(`${path} : ${((await stat(path)).size / 1e6).toFixed(1)} Mo`);
}

await main();
