// What the drawn screens share: a leaning card with its pattern, rays and lights, thick letters, and the drawing of the pictures.
// A screen gives `build()` and `draw(t)`, in the page; `t` is the second of the clip. Needs Playwright, its browser installed.
const { chromium } = require("playwright");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const FPS = 30;
const MOMENTS = 4; // moments averaged into one picture: the blur of what moves

const near = (list) => (p) => path.resolve(path.dirname(list), p);
const image = (at) =>
  `data:image/${path.extname(at).slice(1).replace("jpg", "jpeg")};base64,${fs.readFileSync(at).toString("base64")}`;

/** `s`: what the screen's file says; `given`: the same with its pictures ready for the page; `js`: its `build` and `draw`; `css`: its own look. */
function page(s, given, font, js, css = "") {
  const [W, H] = [s.width ?? 1280, s.height ?? 720];
  return `<!doctype html><style>
@font-face{font-family:T;src:url("data:font/ttf;base64,${fs.readFileSync(font).toString("base64")}")}
*{margin:0;box-sizing:border-box}body{width:${W}px;height:${H}px;overflow:hidden;background:${s.colours.back};font-family:T;perspective:1500px}
.card{position:absolute;inset:26px;border-radius:30px;overflow:hidden;background:${s.colours.card};border:6px solid ${s.colours.deep};box-shadow:-3px 0 0 #ff3d6e99,3px 0 0 #27e0ff99,0 24px 50px #0005}
.layer,.i{position:absolute;left:0;top:0}.layer{width:100%;height:100%}
.pat{inset:-200px;width:auto;height:auto;background-size:150px;opacity:.10;filter:grayscale(.5)}
.rays{left:50%;top:50%;width:2400px;height:2400px;margin:-1200px;background:repeating-conic-gradient(var(--r) 0 7.5deg,transparent 7.5deg 15deg);-webkit-mask:radial-gradient(#000 5%,transparent 48%)}
.i{white-space:nowrap;will-change:transform}.i img{display:block}
.fat{color:#fff;letter-spacing:-.02em;-webkit-text-stroke:.055em ${s.colours.deep};paint-order:stroke fill}
${css}</style><div class=card id=card><div class="layer pat" id=pat></div><div class="layer rays" id=rays></div><div class=layer id=glow></div><div class=layer id=all></div><div class=layer id=flash style="background:#fff"></div></div>
<script>
const S=${JSON.stringify({ ...given, font: undefined })};
const W=${W},H=${H},C=S.colours,$=(i)=>document.getElementById(i),cl=(x)=>Math.max(0,Math.min(1,x)),ease=(x)=>{x=cl(x);return x*x*(3-2*x)};
const pop=(x)=>x<=0?0:1-Math.exp(-6.5*x)*Math.cos(9.5*x);           // goes a little too far, comes back
const deep=(n,c)=>Array.from({length:n},(_,i)=>(i+1)*.8+"px "+(i+1)*1.1+"px 0 "+c).join(",");
const add=(html,cls="i")=>{const e=document.createElement("div");e.className=cls;e.innerHTML=html;$("all").append(e);return e};
const put=(e,x,y,z,r=0,o=1)=>{e.style.transform="translate("+x+"px,"+y+"px) translate(-50%,-50%) rotate("+r+"deg) scale("+Math.max(0,z)+")";e.style.opacity=o;e.style.visibility=z>.002&&o>.002?"visible":"hidden"};
const letters=(text,size)=>[...text].map((c)=>{const e=add(c===" "?"&nbsp;":c.replace("&","&amp;"));e.classList.add("fat");e.style.fontSize=size+"px";e.style.textShadow=deep(9,C.deep);return e});
const lay=(es,middle)=>{let x=0;const at=es.map((e)=>{const w=e.offsetWidth,m=x+w/2;x+=w;return m});return at.map((v)=>middle+v-x/2)};
const inner=[W-64,H-64];
if(S.pattern)$("pat").style.backgroundImage="url("+S.pattern+")";
/** The card falls in, then leans and breathes; \`hits\`: how hard it was just struck. Returns how far it has come. */
const sway=(T,hits)=>{const come=pop(T/.9);
  $("card").style.transform="translateY("+(1-Math.min(come,1.02))*-H*1.1+"px) rotateX("+(3.2*Math.sin(T*1.3)+(1-come)*30)+"deg) rotateY("+4.2*Math.cos(T*.95)+"deg) rotate("+(1.1*Math.sin(T*.8)+(1-come)*-7)+"deg) scale("+(.985+.012*hits)+")";
  $("pat").style.transform="translate("+T*-16+"px,"+T*-11+"px) rotate(-8deg)";$("rays").style.transform="rotate("+T*9+"deg)";return come};
${js}
</script>`;
}

/** `sharp`: 1.5 for a film of 1920 by 1080, everything drawn again finer, nothing enlarged. */
/** A bare picture to paint on, for what is not a card: `X` is its brush, `S.pictures` its images by name; `fonts`: `{ T: "a.ttf" }`. */
function canvas(s, fonts, js) {
  const [W, H] = [s.width ?? 1280, s.height ?? 720];
  const pictures = Object.entries(s.pictures ?? {}).map(([k, v]) => `<img id="p-${k}" src="${image(v)}">`);
  return `<!doctype html><style>${Object.entries(fonts)
    .map(
      ([k, v]) =>
        `@font-face{font-family:${k};src:url("data:font/ttf;base64,${fs.readFileSync(v).toString("base64")}")}`,
    )
    .join("")}
*{margin:0}body{width:${W}px;height:${H}px;overflow:hidden}img{display:none}</style><canvas id=c width=${W * (s.sharp ?? 1)} height=${H * (s.sharp ?? 1)} style="width:${W}px;height:${H}px"></canvas>${pictures.join("")}${Object.keys(
    fonts,
  )
    .map((k) => `<i style="font-family:${k}">.</i>`)
    .join("")}
<script>
const S=${JSON.stringify({ ...s, pictures: undefined })},W=${W},H=${H},X=document.getElementById("c").getContext("2d"),pic=(k)=>document.getElementById("p-"+k);
{const k=S.sharp??1,set=X.setTransform.bind(X);X.setTransform=(a,b,c,d,e,f)=>set(a*k,b*k,c*k,d*k,e*k,f*k);X.setTransform(1,0,0,1,0,0)}   // the brush always works on a picture of W by H
const cl=(x)=>Math.max(0,Math.min(1,x)),ease=(x)=>{x=cl(x);return x*x*(3-2*x)},pop=(x)=>x<=0?0:1-Math.exp(-6.5*x)*Math.cos(9.5*x),mix=(a,b,k)=>a+(b-a)*k;
const rnd=(n)=>{const v=Math.sin(n*127.1+311.7)*43758.5453;return v-Math.floor(v)};
const own=(w,h,f)=>{const c=document.createElement("canvas");c.width=w;c.height=h;f(c.getContext("2d"),w,h);return c};
const at=(x,y,z,r,f)=>{X.save();X.translate(x,y);X.rotate(r);X.scale(z,z);f();X.restore()};
${js}
</script>`;
}

/** Clean pictures of the clip to paint behind: each of `shots` has a `plate: [from, to]`, in seconds, free of any drawing of the source. Adds them to `s.pictures` as `0-0`, `0-1`... */
function plates(s, clip, shots, rate = 15, wide = 960) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "plates-"));
  s.pictures ??= {};
  shots.forEach((c, i) => {
    const [a, b] = c.plate;
    const cut = [
      "-v",
      "error",
      "-ss",
      `${a}`,
      "-t",
      `${b - a}`,
      "-i",
      clip,
      "-vf",
      `fps=${rate},scale=${wide}:-2`,
    ];
    execFileSync("ffmpeg", [...cut, "-q:v", "4", `${tmp}/${i}-%03d.jpg`]);
    const all = fs.readdirSync(tmp).filter((f) => f.startsWith(`${i}-`));
    c.count = all.length;
    all.sort().forEach((f, k) => {
      s.pictures[`${i}-${k}`] = path.join(tmp, f);
    });
  });
  return () => fs.rmSync(tmp, { recursive: true });
}

/** Draws the pictures of `html` into `out`: some moments (`only`, seconds) or all of them, four for each picture of the film. */
async function draw(s, html, out, only) {
  const SUB = s.moments ?? MOMENTS;
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const open = async () => {
    const p = await browser.newPage({
      viewport: { width: s.width ?? 1280, height: s.height ?? 720 },
      deviceScaleFactor: s.sharp ?? 1,
    });
    await p.setContent(html);
    await p.evaluate(async () => {
      await Promise.all([...document.fonts].map((f) => f.load()));
      await Promise.all([...document.images].map((i) => i.decode()));
      build();
      await Promise.all([...document.images].map((i) => i.decode()));
    });
    return p;
  };
  const shoot = async (p, t, file) => {
    await p.evaluate((v) => draw(v), t);
    await p.screenshot({ path: file, type: "jpeg", quality: 93 });
  };
  if (only) {
    const p = await open();
    for (const t of only.split(",")) await shoot(p, Number(t), path.join(out, `t${t}.jpg`));
  } else {
    const count = Math.round((s.to - s.from) * FPS) * SUB;
    let next = 0;
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        const p = await open();
        for (let i = next++; i < count; i = next++)
          await shoot(
            p,
            s.from + (Math.floor(i / SUB) + ((i % SUB) / SUB) * 0.6) / FPS,
            path.join(out, `s${String(i).padStart(5, "0")}.jpg`),
          );
      }),
    );
  }
  await browser.close();
}
module.exports = { page, canvas, plates, draw, near, image };
