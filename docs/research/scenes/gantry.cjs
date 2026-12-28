// The signs of `portique.py`: node gantry.cjs signs.json outdir (Playwright, its browser installed)
// signs.json: { "font": "x.ttf", "green": "#0B6B45", "signs": [{ "text": "SPACE", "arrow": true, "width": 1050, "height": 780 }], "board": ["", "IT DEPENDS"] }
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const [list, out] = process.argv.slice(2);
const s = JSON.parse(fs.readFileSync(list, "utf8"));
const font = fs.readFileSync(path.resolve(path.dirname(list), s.font)).toString("base64");
const safe = (t) => t.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`).replaceAll("\n", "<br>");
const base = `<style>@font-face{font-family:T;src:url("data:font/ttf;base64,${font}")}*{margin:0;box-sizing:border-box}body{font-family:T}
.s{width:100vw;height:100vh;background:${s.green ?? "#0B6B45"};padding:22px}.s>div{width:100%;height:100%;border:14px solid #fff;border-radius:52px;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:26px;text-align:center;line-height:.98;letter-spacing:-.02em}
.b{width:100vw;height:100vh;background:#140D06;border:16px solid #3a3f45;display:grid;place-items:center;color:#FFB21A;letter-spacing:.03em}
.b:after{content:"";position:absolute;inset:0;background:radial-gradient(circle,transparent 42%,#140D06 56%) 0 0/11px 11px}</style>`;
const arrow =
  '<svg width=210 height=250 viewBox="0 0 210 250" fill="#fff"><path d="M105 0L205 112L170 142L128 96V250H82V96L40 142L5 112Z"/></svg>';
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const take = async (name, width, height, body) => {
    await page.setViewportSize({ width, height });
    await page.setContent(base + body);
    await page.evaluate(() => document.fonts.load("40px T"));
    // as large as its plate allows
    await page.evaluate(() => {
      const e = document.querySelector("span");
      const room = e.parentElement.getBoundingClientRect();
      for (let px = 400; px > 20; px -= 4) {
        e.style.fontSize = `${px}px`;
        const r = e.getBoundingClientRect();
        if (
          r.width < room.width - 110 &&
          r.height < room.height * (document.querySelector("svg") ? 0.42 : 0.74)
        )
          break;
      }
    });
    await page.screenshot({ path: path.join(out, name) });
  };
  for (const [i, x] of s.signs.entries())
    await take(
      `sign-${i + 1}.png`,
      x.width,
      x.height,
      `<div class=s><div>${x.arrow ? arrow : ""}<span>${safe(x.text)}</span></div></div>`,
    );
  for (const [i, x] of s.board.entries())
    await take(`board-${i + 1}.png`, 1640, 260, `<div class=b><span>${safe(x) || "&nbsp;"}</span></div>`);
  await browser.close();
})();
