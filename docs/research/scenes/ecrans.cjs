// The drawn parts of `icones.py` and `telephone.py`: the small window that asks and its arrow, the screen of the telephone picture by picture, the pills that come out of it.
// node ecrans.cjs ecrans.json out   (Playwright, its browser installed)
// ecrans.json, what one wants of: { "window": { "ask": "DO WE KNOW?", "no": "NO", "yes": "YES" },
//   "pills": ["10", "BILLION", "YEARS"], "screen": { "count": 150, "stop": 30, "half": 40, "word": "HALFWAY", "sun": "2k_sun.jpg", "pictures": ["mars.jpg", ...] } }
//   `screen`: it runs, stops on the battery at `stop`, which empties to its half at `half` (pictures, 30 a second).
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { canvas, near } = require("./carte.cjs");
const [list, out] = process.argv.slice(2);
const s = JSON.parse(fs.readFileSync(list, "utf8"));
const here = near(list);
const font = path.join(__dirname, "../../../assets/fonts/poppins/Poppins-ExtraBold.ttf");
const base = `const box=(x,y,w,h,r)=>{X.beginPath();X.roundRect(x,y,w,h,r)},text=(t,x,y,z,c,a="center")=>{X.font=z+"px P";X.textAlign=a;X.textBaseline="middle";X.fillStyle=c;X.fillText(t,x,y)};`;
const ask = `${base}
function draw(k){X.setTransform(1,0,0,1,0,0);X.clearRect(0,0,W,H);if(S.what==="arrow"){X.beginPath();[[60,30],[60,330],[132,262],[180,372],[232,350],[184,242],[284,242]].forEach((p)=>X.lineTo(...p));X.closePath();X.lineJoin="round";X.lineWidth=34;X.strokeStyle="#fff";X.stroke();X.lineWidth=12;X.strokeStyle=X.fillStyle="#14122b";X.fill();X.stroke();return}
  if(S.what==="pill"){const g=X.createLinearGradient(0,0,0,H);g.addColorStop(0,"#fff3c4");g.addColorStop(.5,"#ffc53d");g.addColorStop(1,"#ff8a1f");X.fillStyle=g;X.fillRect(0,0,W,H);text(S.text,W/2,H/2+12,190,"#3a1200");return}
  X.fillStyle="#fbfaff";X.fillRect(0,0,W,H);X.fillStyle="#e7e3f8";X.fillRect(0,0,W,96);["#ff5f57","#febc2e","#28c840"].forEach((c,i)=>{X.fillStyle=c;X.beginPath();X.arc(56+i*48,48,16,0,7);X.fill()});
  text(S.ask,W/2,228,112,"#14122b");const on=k===1;[[S.no,70,on],[S.yes,W/2+20,false]].forEach(([t,x,b])=>{X.fillStyle=b?"#ff3d57":"#e9e6f7";box(x,340,W/2-90,176,46);X.fill();text(t,x+(W/2-90)/2,434,96,b?"#fff":"#5b5680")})}`;
const phone = `${base}
const sun=(x,y,r,t)=>{X.save();X.shadowColor="#ffb02e";X.shadowBlur=r*.5;X.fillStyle="#ff9d1f";X.beginPath();X.arc(x,y,r*.98,0,7);X.fill();X.restore();X.save();X.beginPath();X.arc(x,y,r,0,7);X.clip();X.globalAlpha=1;const m=pic("sun"),w=r*4,o=(t*26)%w;X.drawImage(m,x-r-o,y-r,w,r*2);X.drawImage(m,x-r-o+w,y-r,w,r*2);const g=X.createRadialGradient(x-r*.2,y-r*.2,r*.2,x,y,r);g.addColorStop(0,"#fff6c866");g.addColorStop(.7,"#ff8a0000");g.addColorStop(1,"#7a1c00aa");X.fillStyle=g;X.fillRect(x-r,y-r,2*r,2*r);X.restore()};
const planet=(k,x,y,r)=>{const m=pic(k);X.save();X.beginPath();X.arc(x,y,r,0,7);X.clip();X.drawImage(m,x-r*1.6,y-r,r*4,r*2);const g=X.createRadialGradient(x-r*.35,y-r*.4,r*.1,x,y,r*1.05);g.addColorStop(0,"#ffffff30");g.addColorStop(.6,"#0000");g.addColorStop(1,"#000c");X.fillStyle=g;X.fillRect(x-r,y-r,2*r,2*r);X.restore()};
function draw(f){const t=f/30,left=cl((S.stop-f)/S.stop),roll=5200*left**2.2,h=(f-S.half)/30,k=1-.5*Math.min(1.03,h<=0?0:1-Math.exp(-7*h)*Math.cos(9*h));X.setTransform(1,0,0,1,0,0);
  const g=X.createLinearGradient(0,0,0,H);g.addColorStop(0,"#1b0b3a");g.addColorStop(.55,"#5a1a4e");g.addColorStop(1,"#d9572b");X.fillStyle=g;X.fillRect(0,0,W,H);for(let i=0;i<70;i++){X.globalAlpha=.25+.6*Math.abs(Math.sin(t*2+i));X.fillStyle="#fff";X.beginPath();X.arc(W*rnd(i),(H*rnd(i+40)*.7+roll*.15)%H,1.5+2*rnd(i+9),0,7);X.fill()}X.globalAlpha=1;
  X.save();X.translate(0,-roll);const x=W/2,y=H*.42,bw=470,bh=700;                                  // the battery: the sun is what is in it
  X.save();X.fillStyle="#fff";box(x-90,y-bh/2-58,180,60,[26,26,0,0]);X.fill();X.lineWidth=26;X.strokeStyle="#fff";box(x-bw/2,y-bh/2,bw,bh,74);X.stroke();X.fillStyle="#ffffff1c";X.fill();box(x-bw/2+30,y-bh/2+30,bw-60,bh-60,50);X.clip();const top=y+bh/2-30-(bh-60)*k,q=X.createLinearGradient(0,top,0,y+bh/2);q.addColorStop(0,"#ffe66b");q.addColorStop(1,"#ff7a1a");X.fillStyle=q;X.beginPath();X.moveTo(x-bw/2,y+bh/2);for(let i=0;i<=20;i++)X.lineTo(x-bw/2+bw*i/20,top+(k<.99?9:0)*Math.sin(i*.9+t*6));X.lineTo(x+bw/2,y+bh/2);X.fill();X.restore();
  sun(x,y+10,150+6*Math.sin(t*3),t);
  if(h>-.05){const p=pop((h+.05)/.4);X.save();X.translate(x,H*.80);X.scale(p,p);text(S.word,0,0,124,"#fff");X.restore()}
  for(let i=1;i<=7;i++){const yy=y+H*.42+i*690;X.fillStyle="#ffffff20";box(50,yy-200,W-100,560,60);X.fill();planet("p"+(i%S.many),x,yy+30,170);X.fillStyle="#ffffffbb";box(120,yy+250,W-420,34,17);X.fill();X.fillStyle="#ffffff66";box(120,yy+302,W-520,26,13);X.fill()}X.restore();
  X.fillStyle="#08060f";box(W/2-105,34,210,58,29);X.fill()}`;
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = async (given, js, width, height) => {
    const p = await browser.newPage({ viewport: { width, height } });
    await p.setContent(canvas({ ...given, width, height }, { P: font }, js));
    await p.evaluate(async () => {
      await Promise.all([...document.fonts].map((f) => f.load()));
      await Promise.all([...document.images].map((i) => i.decode()));
      document.body.style.background = "transparent";
      if (typeof build === "function") build();
    });
    return async (k, file) => {
      const data = await p.evaluate((v) => {
        draw(v);
        return document.getElementById("c").toDataURL("image/png");
      }, k);
      fs.writeFileSync(path.join(out, file), Buffer.from(data.split(",")[1], "base64"));
    };
  };
  if (s.window) {
    const w = await page({ ...s.window, what: "window" }, ask, 1000, 580);
    await w(0, "window.png");
    await w(1, "window-on.png");
    await (await page({ what: "arrow" }, ask, 340, 420))(0, "arrow.png");
  }
  for (const [i, text] of (s.pills ?? []).entries())
    await (await page({ what: "pill", text }, ask, 200 + text.length * 135, 280))(0, `pill-${i + 1}.png`);
  if (s.screen) {
    const many = s.screen.pictures.length;
    const pictures = Object.fromEntries(s.screen.pictures.map((v, i) => [`p${i}`, here(v)]));
    const w = await page(
      { ...s.screen, many, pictures: { ...pictures, sun: here(s.screen.sun) } },
      phone,
      760,
      1560,
    );
    fs.mkdirSync(path.join(out, "screen"), { recursive: true });
    for (let f = 0; f < s.screen.count; f++) await w(f, `screen/${String(f + 1).padStart(4, "0")}.png`);
  }
  await browser.close();
})();
