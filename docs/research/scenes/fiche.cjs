/* The pictures of `fiche.py`: node fiche.cjs out "Why does the moon look|larger|on the horizon?" "We don't|really know"
   The question on the card, cut by `|`: the plain words first, then what the marker goes over, one after the other. The last argument is the stamp.
   Nothing here is written that is not said. */
const { chromium } = require("playwright");
const path = require("node:path");
const [out, question, stamp] = process.argv.slice(2);
const fonts = path.join(__dirname, "../../../assets/fonts");
const css = `@font-face{font-family:T;src:url(file://${fonts}/instrument-sans/InstrumentSans-Medium.ttf)}@font-face{font-family:S;src:url(file://${fonts}/bebas-neue/BebasNeue-Regular.ttf)}
*{margin:0;box-sizing:border-box}body{background:transparent}`;
const [plain, ...marked] = question.split("|");
// the card, its window left empty: the moon is a real ball behind it
const card = (only) => `<style>${css}
.c{position:relative;width:1000px;height:1400px;border-radius:52px;overflow:hidden;font-family:T;letter-spacing:-.03em;${only ? "background:#000" : ""}}
.top{position:absolute;inset:0 0 auto 0;height:640px;${only ? "" : "background:radial-gradient(#0000,#0000)"}}
.paper{position:absolute;inset:0;${only ? "background:#000" : "background:#FBF7EE"};-webkit-mask:linear-gradient(#000,#000),url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1000' height='1400'%3E%3Crect x='56' y='56' width='888' height='560' rx='30'/%3E%3C/svg%3E");-webkit-mask-composite:xor}
p{position:absolute;left:62px;right:50px;top:672px;font-size:104px;line-height:1.14;color:${only ? "#0000" : "#17181C"}}
b{font-weight:400;white-space:nowrap;padding:0 14px;margin:0 -14px;border-radius:12px}
</style><div class="c"><div class="paper"></div><p>${plain} ${marked.map((m, i) => `<b style="${only === i + 1 ? "background:#fff" : ""}">${m}</b>`).join(" ")}</p></div>`;
const ink = `<style>${css}.s{width:900px;height:380px;display:grid;place-content:center;text-align:center;border:20px solid #D3202A;border-radius:34px;color:#D3202A;font:166px/.9 S;letter-spacing:.02em;text-transform:uppercase;filter:url(#w)}</style>
<svg width="0" height="0" style="position:absolute"><filter id="w"><feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="4" seed="4" result="n"/><feColorMatrix in="n" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -7 5.1" result="m"/><feComposite in="SourceGraphic" in2="m" operator="in"/></filter></svg><div class="s">${stamp
  .split("|")
  .map((l) => `<div>${l}</div>`)
  .join("")}</div>`;
const sky = `<style>${css}.k{width:1000px;height:640px;background:linear-gradient(#0B1434 0%,#243067 42%,#8A4D7E 72%,#F0905A 100%)}i{position:absolute;border-radius:50%;background:#fff}</style><div class="k">${Array.from(
  { length: 70 },
  (_, i) => {
    const r = (n) => (((Math.sin(i * 91.7 + n * 37.3) * 43758.5) % 1) + 1) % 1;
    const s = 2 + 4 * r(3) ** 3;
    return `<i style="left:${1000 * r(1)}px;top:${360 * r(2) ** 1.4}px;width:${s}px;height:${s}px;opacity:${0.35 + 0.6 * r(4)}"></i>`;
  },
).join("")}</div>`;
const hills = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="640"><path d="M0 470 C110 420 190 455 290 440 S470 380 580 425 S790 470 1000 400 V640 H0Z" fill="#251C3C"/><path d="M0 545 C160 500 300 560 470 530 S800 480 1000 535 V640 H0Z" fill="#130F24"/></svg>`;
const marks = Array.from({ length: 60 }, (_, i) => {
  const big = i % 5 === 0;
  return `<rect x="${big ? 493 : 496.5}" y="42" width="${big ? 14 : 7}" height="${big ? 54 : 30}" rx="3" fill="#17181C" transform="rotate(${i * 6} 500 500)"/>`;
}).join("");
const dial = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000"><circle cx="500" cy="500" r="500" fill="#FBF7EE"/>${marks}${Array.from(
  { length: 12 },
  (_, i) => {
    const a = ((i + 1) * Math.PI) / 6;
    return `<text x="${500 + 338 * Math.sin(a)}" y="${500 - 338 * Math.cos(a) + 38}" text-anchor="middle" font-family="T" font-size="108" fill="#17181C">${i + 1}</text>`;
  },
).join("")}</svg>`;
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1000, height: 1400 } });
  const shot = async (name, html, w, h) => {
    await p.goto(`file://${__dirname}/`);
    await p.setViewportSize({ width: w, height: h });
    await p.setContent(html.startsWith("<svg") ? `<style>${css}</style>${html}` : html);
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: `${out}/${name}.png`, omitBackground: true });
  };
  await shot("card", card(0), 1000, 1400);
  for (let i = 1; i <= marked.length; i++) await shot(`mark-${i}`, card(i), 1000, 1400);
  await shot("stamp", ink, 900, 380);
  await shot("sky", sky, 1000, 640);
  await shot("hills", hills, 1000, 640);
  await shot("dial", dial, 1000, 1000);
  await b.close();
})();
