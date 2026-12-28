// The way round of `ruban.py`: node ribbon.cjs ribbon.json ribbon.png (Playwright, its browser installed)
// ribbon.json: { "font": "x.ttf", "blue": "#2F5BFF", "ink": "#0B1540", "small": "icon.webp", "panels": 11,
//   "words": [{ "text": "ON THE GROUND", "picture": "icon.webp", "turn": 0, "bend": false }] }
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const [list, out] = process.argv.slice(2);
const r = JSON.parse(fs.readFileSync(list, "utf8"));
const url = (p) =>
  `data:application/octet-stream;base64,${fs.readFileSync(path.resolve(path.dirname(list), p)).toString("base64")}`;
const img = (p) => url(p).replace("application/octet-stream", `image/${path.extname(p).slice(1)}`);
const text = (s) => s.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);
const [w, h] = [1400, 480];
const said = r.words.map(
  (x) =>
    `<div class=p><img src="${img(x.picture)}" style="transform:rotate(${x.turn ?? 0}deg)"><b>${text(x.text).replace("\n", "<br>")}</b></div>`,
);
const filler = `<div class="p f">${`<img src="${img(r.small)}">`.repeat(4)}</div>`;
const panels = [...said, ...Array(Math.max(0, (r.panels ?? 11) - said.length)).fill(filler)];
const html = `<style>@font-face{font-family:T;src:url("${url(r.font)}")}*{margin:0;box-sizing:border-box}
body{display:flex;width:${w * panels.length}px;height:${h}px;background:#fff;border-top:26px solid ${r.blue};border-bottom:26px solid ${r.blue};box-shadow:inset 0 0 0 6px #fff}
.p{width:${w}px;height:100%;display:flex;align-items:center;justify-content:center;gap:52px;border-left:5px dashed ${r.blue}44}
.p img{height:300px;filter:drop-shadow(0 12px 12px #0003)}.f{gap:120px}.f img{height:150px;opacity:.55}
b{font:176px/.9 T;letter-spacing:-.035em;color:${r.ink}}</style>${panels.join("")}`;
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: w * panels.length, height: h } });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: out });
  await browser.close();
})();
