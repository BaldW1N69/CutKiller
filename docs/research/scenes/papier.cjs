// A world of cut paper: things come in close as they are named, then go down their road and shrink to the horizon; one of them does not.
// node papier.cjs paper.json out [seconds,seconds...]   (Playwright, its browser installed; twelve drawings a second, as by hand)
// paper.json: { "from": 48.1, "to": 52.65, "things": [{ "draw": "cloud", "at": 48.78 }, { "draw": "plane", "at": 49.45 }, { "draw": "car", "at": 50.1 }, { "draw": "ship", "at": 50.68 }],
//   "before": "last.jpg",
//   "stays": { "picture": "2k_moon.jpg", "at": 51.55, "no": [51.8, 52.18] } }
// `draw`: cloud, plane, car or ship. `stays`: the photographed ball that keeps its size, and shakes its head on `no`. `before`: the picture of the clip the sheet of sky falls over. Times are the seconds of the clip.
const fs = require("node:fs");
const path = require("node:path");
const { canvas, draw, near } = require("./carte.cjs");
const [list, out, only] = process.argv.slice(2);
const s = { moments: 1, ...JSON.parse(fs.readFileSync(list, "utf8")) };
const js = `
let grain,moon,seed=0;const HY=330,VX=640;   // the horizon, and where everything goes
function build(){
  grain=own(W,H,(g)=>{const d=g.createImageData(W,H);for(let i=0;i<W*H;i++){const v=128+(rnd(i)-.5)*34+(rnd(Math.floor(i/3)+.5)-.5)*22;d.data.set([v,v,v,255],i*4)}g.putImageData(d,0,0);g.globalAlpha=.10;for(let i=0;i<260;i++){g.strokeStyle=i%2?"#fff":"#000";g.beginPath();const x=rnd(i)*W,y=rnd(i+400)*H,a=rnd(i+800)*6.28;g.moveTo(x,y);g.quadraticCurveTo(x+20*Math.cos(a),y+20*Math.sin(a),x+38*Math.cos(a+.7),y+38*Math.sin(a+.7));g.stroke()}});
  const im=pic("ball");moon=own(420,420,(g)=>{const D=g.createImageData(420,420),src=own(1024,512,(k)=>k.drawImage(im,0,0,1024,512)).getContext("2d").getImageData(0,0,1024,512).data;for(let y=0;y<420;y++)for(let x=0;x<420;x++){const u=(x-210)/200,v=(y-210)/200,r=u*u+v*v;if(r>1)continue;const z=Math.sqrt(1-r),lo=Math.atan2(u,z),la=Math.asin(v),i=(Math.floor((la/Math.PI+.5)*511)*1024+Math.floor(((lo/6.2832+.5)%1)*1023))*4,l=.78+.34*z;D.data.set([src[i]*l*1.28,src[i+1]*l*1.22,src[i+2]*l*1.02,255],(y*420+x)*4)}g.putImageData(D,0,0)});
}
const j=(a)=>(rnd(++seed+Math.floor(now*12)*97)-.5)*a;let now=0;
const shape=(pts,close=1)=>{const p=new Path2D();pts.forEach((q,i)=>{const [x,y]=q.slice(-2);if(!i)p.moveTo(x,y);else if(q.length===2)p.lineTo(x,y);else p.bezierCurveTo(...q)});if(close)p.closePath();return p};
// one piece of paper: its shadow, its white edge, its colour, crayon strokes over it, an ink line drawn by hand
const piece=(p,c,o={})=>{X.lineJoin=X.lineCap="round";if(o.cut){X.save();X.shadowColor="#0007";X.shadowBlur=o.cut*1.2;X.shadowOffsetX=o.cut*.5*o.k;X.shadowOffsetY=o.cut*.8*o.k;X.strokeStyle="#fffdf6";X.lineWidth=o.cut*2;X.stroke(p);X.restore()}
  if(o.edge)return;X.fillStyle=c;X.fill(p);if(o.wax){X.save();X.clip(p);X.strokeStyle=o.wax;X.lineWidth=5;X.globalAlpha=.42;X.beginPath();for(let i=-30;i<30;i++){const x=i*15+j(5);X.moveTo(x-60,150+j(9));X.lineTo(x+60,-150+j(9))}X.stroke();X.restore()}
  if(o.ink!==0){X.strokeStyle="#22222b";X.lineWidth=o.ink||5;X.save();X.translate(j(1.6),j(1.6));X.stroke(p);X.restore()}};
const cut=(ps,k,w=11)=>ps.forEach((p)=>piece(p,"",{cut:w,edge:1,k}));
const DRAW={
  cloud(k){const p=shape([[-120,45],[-175,45,-175,-20,-118,-22],[-112,-80,-40,-92,-18,-52],[10,-105,95,-85,88,-28],[150,-35,165,45,105,45]]);cut([p],k);piece(p,"#ffffff",{wax:"#9fc6e8"})},
  plane(k){const b=shape([[-165,-8],[-130,-34,70,-42,120,-26],[165,-10,165,16,120,24],[60,34,-110,30,-165,-8]]),t=shape([[-150,-14],[-182,-82],[-140,-80],[-96,-24]]),w=shape([[20,4],[-58,92],[-14,92],[74,6]]),v=shape([[22,-32],[-30,-88],[2,-88],[66,-34]]);cut([v,t,b,w],k);piece(v,"#d94a3a",{wax:"#a92a24"});piece(t,"#d94a3a",{wax:"#a92a24"});piece(b,"#fff7e4",{wax:"#f0cf8a"});piece(w,"#d94a3a",{wax:"#a92a24"});for(let i=0;i<5;i++){const q=new Path2D();q.arc(-62+i*32,-9,8,0,7);piece(q,"#7cc4ea",{ink:3.5})}},
  car(k,f){const b=shape([[-140,34],[-150,-14,-120,-20,-88,-24],[-62,-76,-20,-80,30,-78],[62,-76,82,-44,94,-22],[140,-18,146,4,142,34]]),ws=[-78,82].map((x)=>{const q=new Path2D();q.arc(x,36,29,0,7);return q});cut([b,...ws],k);piece(b,f?"#2f8f83":"#f2b530",{wax:f?"#1d675e":"#d18a12"});piece(shape([[-70,-26],[-50,-62,-24,-64,-4,-64],[-4,-26]]),"#bfe6f5",{ink:4});piece(shape([[10,-26],[10,-64],[44,-64,58,-52,72,-26]]),"#bfe6f5",{ink:4});ws.forEach((q,i)=>{piece(q,"#2b2b33");const h=new Path2D();h.arc(i?82:-78,36,12,0,7);piece(h,"#f6efe0",{ink:3})})},
  ship(k){const h=shape([[-150,14],[-120,72],[108,72],[158,8]]),c=shape([[-92,14],[-92,-30],[64,-30],[82,12]]),f=shape([[-46,-30],[-42,-92],[0,-92],[2,-30]]);cut([f,c,h],k);piece(f,"#e2523f",{wax:"#a92a24"});piece(c,"#fff7e4",{wax:"#e6d3a4"});piece(h,"#2d5fa8",{wax:"#173c78"});for(let i=0;i<4;i++){const q=new Path2D();q.arc(-66+i*38,-8,8,0,7);piece(q,"#7cc4ea",{ink:3.5})}
    for(let i=0;i<3;i++){const p=((now*.9+i/3)%1),q=new Path2D();q.arc(-22-46*p,-106-62*p,10+17*p,0,7);X.globalAlpha=1-p;piece(q,"#fff",{ink:3.5});X.globalAlpha=1}}};
// where each kind comes in, close, and how large; several of each, one behind the other
const WAY={cloud:[[250,96,1.5,0],[905,80,1.15,.10],[-20,190,1.1,.2]],plane:[[930,205,1.35,0],[330,250,1.0,.14]],car:[[610,640,1.55,0],[850,660,1.35,.13],[500,640,1.3,.40]],ship:[[1090,560,1.35,0],[1280,520,1.1,.16]]};
const GOAL={cloud:[300,HY-40],plane:[985,HY-58],car:[VX,HY+8],ship:[790,HY+4]};
const strip=(y,c,wax,sd,rough)=>{const p=new Path2D();p.moveTo(-20,H+20);p.lineTo(-20,y);for(let x=-20;x<=W+20;x+=22)p.lineTo(x,y+rough*(rnd(x+sd)-.5)*2);p.lineTo(W+20,H+20);p.closePath();X.save();X.shadowColor="#0006";X.shadowBlur=14;X.shadowOffsetY=-5;X.strokeStyle="#fffdf6";X.lineWidth=9;X.stroke(p);X.restore();X.fillStyle=c;X.fill(p);X.save();X.clip(p);X.globalAlpha=.25;X.strokeStyle=wax;X.lineWidth=7;X.beginPath();for(let i=0;i<70;i++){const yy=y+8+i*7;X.moveTo(-20,yy+j(3));X.lineTo(W+20,yy+(rnd(i+sd)-.5)*16+j(3))}X.stroke();X.restore()};
function draw(t0){
  now=Math.floor((t0+1e-4)*12)/12;seed=0;const t=t0,T=t-S.from,m=S.stays,big=t-m.at,zo=1.02+.028*T+(big>0?.02*Math.exp(-big*8)*Math.cos(big*50):0);
  X.setTransform(1,0,0,1,0,0);X.translate(W/2,HY);X.scale(zo,zo);X.rotate(.004*Math.sin(now*3));X.translate(-W/2,-HY);
  const q0=cl(Math.floor(T*12+1.01)/12/.34),down=q0*q0,sheet=new Path2D();if(S.before&&down<1){X.save();X.setTransform(1,0,0,1,0,0);X.drawImage(pic("before"),0,0,W,H);X.restore()}
  X.save();X.translate(0,-(1-down)*(H+60));sheet.moveTo(-40,-H);for(let x=-40;x<=W+40;x+=22)sheet.lineTo(x,H+30+9*(rnd(x)-.5)*2);sheet.lineTo(W+40,-H);sheet.closePath();X.save();X.shadowColor="#0008";X.shadowBlur=24;X.shadowOffsetY=10;X.strokeStyle="#fffdf6";X.lineWidth=14;X.stroke(sheet);X.restore();X.fillStyle="#8fcdec";X.fill(sheet);X.restore();X.save();if(down<1){X.beginPath();X.rect(0,0,0,0);X.clip()}X.globalAlpha=.30;X.strokeStyle="#4a9fd0";X.lineWidth=8;X.beginPath();for(let i=-10;i<90;i++){const x=i*19+j(4);X.moveTo(x-80,HY+20);X.lineTo(x+90,-40)}X.stroke();X.restore();
  // the moon: a photograph with a white edge, on a string of nothing, it comes down once and keeps its size
  const mp=pop((big+.10)/.62);if(big>-.1){const no=big>0?m.no.reduce((a,n)=>a+(t>n-.05?Math.sin((t-n+.05)*21)*Math.exp(-(t-n+.05)*5.5):0),0):0;
    at(640,mix(-330,HY-86,mp),.93,(1-mp)*.5+.20*no,()=>{X.translate(26*no,0);const q=new Path2D();q.arc(0,0,203,0,7);piece(q,"",{cut:13,edge:1,k:1});X.drawImage(moon,-210,-210)})}
  const land=(up,f)=>{const k=pop((T-up)/.55);X.save();X.translate(0,(1-k)*460);f();X.restore()};
  const things=S.things.flatMap((o,n)=>WAY[o.draw].map(([x,y,z,late],i)=>({o,n,i,x,y,z,k:t-o.at-late}))).filter((q)=>q.k>-.09);
  const show=(kind)=>things.filter((q)=>kind.includes(q.o.draw)).map((q)=>{const g=GOAL[q.o.draw],w=q.o.draw==="cloud"?.62:.95,f=Math.max(0,q.k-.16),d=1/(1+f*f*w*5+f*w*1.6);return{...q,d,px:mix(g[0]+(q.i-1)*14,q.x,d),py:mix(g[1],q.y,d),pz:q.z*d}}).sort((a,b)=>a.pz-b.pz).forEach((q)=>{
    const p=pop((q.k+.09)/.45),h=Math.floor(now*12)%2;if(q.pz<.035)return;at(q.px,q.py+(1-p)*150-3*h*q.d,q.pz*Math.max(.01,p),(1-p)*-.5+.03*Math.sin(now*5+q.i*2+q.n)+(q.o.draw==="plane"?-.12:0),()=>{if(q.x>q.px+60&&q.o.draw!=="cloud"||q.o.draw==="car"&&q.i===2)X.scale(-1,1);DRAW[q.o.draw](1,q.i%2)})});
  show(["cloud"]);
  land(.30,()=>{strip(HY,"#3f8fb8","#1f5f8a",3,3);
    const g=new Path2D();g.moveTo(-40,HY+6);for(let y=0;y<=1;y+=.05)g.lineTo(mix(700,1010,y*y*.6+y*.4)+10*(rnd(y*50)-.5),HY+6+y*(H-HY+30));g.lineTo(-40,H+30);g.closePath();X.save();X.shadowColor="#0006";X.shadowBlur=12;X.strokeStyle="#fffdf6";X.lineWidth=10;X.stroke(g);X.restore();piece(g,"#7fbf5a",{ink:0});X.save();X.clip(g);X.globalAlpha=.3;X.strokeStyle="#3f8a35";X.lineWidth=7;X.beginPath();for(let i=0;i<75;i++){const x=i*16-40+j(4);X.moveTo(x,HY);X.lineTo(x-90,H)}X.stroke();X.restore()});
  land(.42,()=>{const r=shape([[VX-7,HY+8],[VX+7,HY+8],[900,H+20],[330,H+20]]);X.save();X.shadowColor="#0005";X.shadowBlur=10;X.strokeStyle="#fffdf6";X.lineWidth=8;X.stroke(r);X.restore();piece(r,"#5b5b66",{ink:0});X.fillStyle="#fff3b8";for(let i=0;i<9;i++){const a=((i+T*2.2)/9)%1,b=a+.045,y0=HY+8+a*a*400,y1=HY+8+b*b*400,l=(y)=>(y-HY)/400;X.beginPath();X.moveTo(VX-25*l(y0)-2*l(y0),y0);X.lineTo(VX-25*l(y0)+6*l(y0)+1,y0);X.lineTo(VX-25*l(y1)+9*l(y1)+1,y1);X.lineTo(VX-25*l(y1)-3*l(y1),y1);X.fill()}});
  show(["plane"]);show(["ship"]);show(["car"]);
  X.setTransform(1,0,0,1,0,0);X.globalCompositeOperation="overlay";X.globalAlpha=.55;X.drawImage(grain,Math.floor(rnd(Math.floor(now*12))*-3),0,W+4,H);X.globalCompositeOperation="source-over";X.globalAlpha=1;
  const v=X.createRadialGradient(W/2,H/2,H*.55,W/2,H/2,H*1.1);v.addColorStop(0,"#0000");v.addColorStop(1,"#1a0d0088");X.fillStyle=v;X.fillRect(0,0,W,H);
}`;
s.pictures = { ball: near(list)(s.stays.picture), ...(s.before && { before: near(list)(s.before) }) };
draw(
  s,
  canvas(
    s,
    { T: path.join(__dirname, "../../../assets/fonts/instrument-sans/InstrumentSans-Medium.ttf") },
    js,
  ),
  out,
  only,
);
