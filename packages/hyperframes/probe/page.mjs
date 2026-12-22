// Host page of one transparent layer: our own markup, no HyperFrames block and no GSAP in it.
// Every block is mounted by the HyperFrames runtime from a file next to the page.
// `data-no-timeline`: only the blocks have a timeline. Without it the renderer may wait 45 s for ours.

/** Text comes from a transcript: it only ever reaches the page as an escaped attribute. */
const attribute = (value) =>
  value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/**
 * @typedef {object} Mount
 * @property {string} block name of the block, also its key in window.__timelines
 * @property {string} [src] block file, relative to the page (default `blocks/<block>.html`)
 * @property {Record<string, unknown>} variables content and cues (seconds from the mount's start)
 * @property {number} startS
 * @property {number} durationS
 * @property {{ x: number, y: number, w: number, h: number }} [box] fractions of the frame
 */

/**
 * @param {object} page
 * @param {number} page.width
 * @param {number} page.height
 * @param {number} page.fps
 * @param {number} page.durationS
 * @param {Record<string, string>} page.theme CSS variables read by the blocks (`--fg`, `--brand`…)
 * @param {readonly Mount[]} page.mounts
 * @param {string} [page.css] fonts and per-block adjustments
 */
export function buildPage({ width, height, fps, durationS, theme, mounts, css = "" }) {
  const variables = Object.entries(theme)
    .map(([name, value]) => `${name}: ${value};`)
    .join(" ");
  const layers = mounts.map(({ block, src, variables: values, startS, durationS: length, box }, i) => {
    const { x, y, w, h } = box ?? { x: 0, y: 0, w: 1, h: 1 };
    return `      <div
        id="layer-${i}"
        class="clip"
        style="position: absolute; left: ${x * 100}%; top: ${y * 100}%; width: ${w * 100}%; height: ${h * 100}%"
        data-composition-id="${block}"
        data-composition-src="${src ?? `blocks/${block}.html`}"
        data-variable-values="${attribute(JSON.stringify(values))}"
        data-start="${startS}"
        data-duration="${length}"
        data-track-index="0"
      ></div>`;
  });
  return `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${width}, height=${height}" />
    <title>CutKiller layer</title>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: ${width}px; height: ${height}px; overflow: hidden; background: transparent; }
      #root { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; background: transparent; ${variables} }
      ${css}
    </style>
  </head>
  <body>
    <div
      id="root"
      data-composition-id="cutkiller-layer"
      data-no-timeline
      data-start="0"
      data-width="${width}"
      data-height="${height}"
      data-duration="${durationS}"
      data-fps="${fps}"
    >
${layers.join("\n")}
    </div>
  </body>
</html>
`;
}
