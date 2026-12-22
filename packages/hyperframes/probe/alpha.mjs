// Is a layer really transparent once laid on another picture? Pure checks on raw RGBA pixels.

/** Fixed before the first measurement: 6/255 is invisible, 24/255 is the most one edge pixel may be off. */
export const LIMITS = { meanEdgeError: 6, p99EdgeError: 24, colourError: 12 };

const channels = (pixels, i) => [pixels[i], pixels[i + 1], pixels[i + 2]];

/**
 * `layer`: RGBA of a still frame showing text of one colour. `onRed`: the same frame laid on pure red by
 * FFmpeg's `overlay` (RGBA too). A half-transparent edge must be a mix of the text colour and red:
 * darker means a black halo, lighter a white one.
 */
export function checkAlpha({ layer, onRed, width, height, text }) {
  const at = (x, y) => (y * width + x) * 4;
  const failures = [];

  // 1. Corners: fully transparent, 16 × 16 pixels each.
  let cornerAlpha = 0;
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++)
      for (const [cx, cy] of [
        [x, y],
        [width - 1 - x, y],
        [x, height - 1 - y],
        [width - 1 - x, height - 1 - y],
      ])
        cornerAlpha = Math.max(cornerAlpha, layer[at(cx, cy) + 3]);
  if (cornerAlpha !== 0) failures.push(`coins : alpha ${cornerAlpha} au lieu de 0`);

  // 2. Inside of a letter: pixels whose 5 × 5 neighbours are all opaque, in the text's colour.
  let inside = 0;
  let maxAlpha = 0;
  let colourError = 0;
  // 3. Edges: alpha between 1/8 and 7/8.
  const straight = [];
  const premultiplied = [];
  let signed = 0;
  let samples = 0;
  const red = [255, 0, 0];
  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      const i = at(x, y);
      const alpha = layer[i + 3];
      if (alpha === 0) continue;
      maxAlpha = Math.max(maxAlpha, alpha);
      if (alpha === 255) {
        let solid = true;
        for (let dy = -2; dy <= 2 && solid; dy++)
          for (let dx = -2; dx <= 2 && solid; dx++) solid = layer[at(x + dx, y + dy) + 3] === 255;
        if (!solid) continue;
        inside++;
        channels(layer, i).forEach((v, c) => {
          colourError = Math.max(colourError, Math.abs(v - text[c]));
        });
      } else if (alpha >= 32 && alpha <= 223) {
        const a = alpha / 255;
        const mixed = channels(onRed, i);
        let worst = 0;
        let worstPre = 0;
        mixed.forEach((v, c) => {
          const error = v - (a * text[c] + (1 - a) * red[c]);
          worst = Math.max(worst, Math.abs(error));
          signed += error;
          samples++;
          // What a premultiplied layer would give with the same `overlay`.
          worstPre = Math.max(worstPre, Math.abs(v - (a * a * text[c] + (1 - a) * red[c])));
        });
        straight.push(worst);
        premultiplied.push(worstPre);
      }
    }
  }
  if (inside === 0) failures.push(`intérieur des lettres : alpha ${maxAlpha} au plus, 255 attendu`);
  if (colourError > LIMITS.colourError)
    failures.push(`couleur du texte : écart de ${colourError}/255 (limite ${LIMITS.colourError})`);

  const mean = (list) => list.reduce((sum, v) => sum + v, 0) / Math.max(1, list.length);
  const p99 = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length * 0.99)] ?? 0;
  const edge = {
    pixels: straight.length,
    meanError: round(mean(straight)),
    p99Error: round(p99(straight)),
    signedError: round(signed / Math.max(1, samples)),
    meanErrorIfPremultiplied: round(mean(premultiplied)),
  };
  const kind = edge.meanError <= edge.meanErrorIfPremultiplied ? "droit" : "prémultiplié";
  if (edge.pixels < 100)
    failures.push(`bords : ${edge.pixels} pixels à demi transparents, trop peu pour juger`);
  if (kind !== "droit") failures.push("alpha prémultiplié : `overlay` attend un alpha droit");
  if (edge.meanError > LIMITS.meanEdgeError)
    failures.push(`bords : écart moyen ${edge.meanError}/255 (limite ${LIMITS.meanEdgeError})`);
  if (edge.p99Error > LIMITS.p99EdgeError)
    failures.push(`bords : écart au 99e centile ${edge.p99Error}/255 (limite ${LIMITS.p99EdgeError})`);
  return { kind, cornerAlpha, insidePixels: inside, colourError, edge, failures };
}

const round = (v) => Math.round(v * 100) / 100;
