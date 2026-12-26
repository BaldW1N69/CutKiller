// Things laid over the pictures of the clip, on the words: a board whose lines are thrown out one by one, tags that drop in, a giant word with its ticker.
// node incruste.cjs over.json out [seconds,seconds...]   (Playwright, its browser installed; four moments a picture)
// over.json: { "from": 15.7, "to": 22.8, "clip": "10.mp4", "shots": [{ "at": 15.7, "plate": [15.4, 16.6] }, ...], and one of the three, or more:
//   "board": { "title": "WHERE DOES THE|ATMOSPHERE END?", "at": 15.8, "out": "DOESN'T STOP", "rows": [{ "text": "THE PLANES", "shot": 3, "at": 19.7, "gone": 20.56 }, ...], "last": { "text": "ALL THE WAY UP", "at": 21.93, "hit": 22.32 } }
//   "tags": { "list": [{ "text": "CHEMISTS", "at": 53.23, "x": 300, "y": 200, "r": -6 }, ...], "table": 58.31 }
//   "word": { "text": "WEIRD", "at": 77.91, "until": 80.9 }, "ticker": { "text": "WE DON'T KNOW", "at": 78.7 }, "big": [{ "text": "FINITE", "at": 81.16 }, ...] }
//   "notes": [{ "text": "Super hot", "icon": "fire", "at": 49.8 }, ...]   messages of a telephone, each pushes the ones before down; icons in "pictures": { "fire": "fire.png" }
//   "stack": [{ "at": 58.9, "x": 70, "y": 200, "lines": [["HALFWAY", 120], ["THROUGH", 96, 59.74]] }, ...]   lines one on the other (text, size, moment), each with its echo of colour
//   "photos": { "list": [{ "text": "MARS", "plate": [75.2, 75.9], "at": 75.08, "x": 270, "y": 330, "r": -7 }, ...], "lens": { "at": 80.6, "until": 82 } }
// `plate`: seconds of the clip without any drawing of the source; `live`: played at its own speed (someone talks). Everything written is said. Nothing goes on a face.
const fs = require("node:fs");
const path = require("node:path");
const { canvas, draw, near, plates } = require("./carte.cjs");
const [list, out, only] = process.argv.slice(2);
const s = JSON.parse(fs.readFileSync(list, "utf8"));
const photos = s.photos?.list ?? [];
photos.forEach((p, i) => {
  p.from = s.shots.length + i;
});
s.pictures = Object.fromEntries(Object.entries(s.pictures ?? {}).map(([k, v]) => [k, near(list)(v)]));
const clean = plates(s, near(list)(s.clip), [...s.shots, ...photos], 30, 1280 * (s.sharp ?? 1));
const js = `
function build(){}
const box=(x,y,w,h,r)=>{X.beginPath();X.roundRect(x,y,w,h,r)};
const fit=(t,font,size,max)=>{X.font=size+"px "+font;const w=X.measureText(t).width;return w>max?size*max/w:size};
function shots(t){let n=0;S.shots.forEach((c,i)=>{if(t>=c.at)n=i});const c=S.shots[n],end=S.shots[n+1]?.at??S.to,k=t-c.at,i=c.live?Math.floor(k*30):Math.floor(k/(end-c.at)*c.count),punch=n?Math.exp(-k*14):0,z=1.04+(c.live?0:.07*k/(end-c.at))+.35*punch;
  X.save();X.translate(W/2,H/2);X.scale(z,z);X.filter="brightness("+(c.dim??.82)+") contrast(1.1) saturate(1.08)"+(punch>.03?" blur("+14*punch+"px)":"");X.drawImage(pic(n+"-"+Math.max(0,Math.min(c.count-1,i))),-W/2,-H/2,W,H);X.restore();X.filter="none";
  const g=X.createLinearGradient(0,H*.55,0,H);g.addColorStop(0,"#0000");g.addColorStop(1,"#000a");X.fillStyle=g;X.fillRect(0,0,W,H)}
// the board of a race: the line that loses turns red, gets its label and slides out, the others close up
function board(t){const B=S.board,come=pop((t-B.at)/.6),w=600,h=86,x=70,top=B.y??150,tw=18*Math.sin(t*.9)*.05;if(come<=0)return;
  const L=B.last,up=L?ease((t-L.at)/.35):0,hit=L&&t>=L.hit?Math.exp(-(t-L.hit)*6):0,gone=(r)=>ease((t-r.gone-.42)/.26);
  X.save();X.translate(x-(1-come)*860,top);X.scale(1.22,1.22);X.transform(1,-.045,0,1,0,0);
  X.shadowColor="#0009";X.shadowBlur=40;X.shadowOffsetY=16;
  X.fillStyle="#f6f7fb";box(0,-0,w,112,[14,14,0,0]);X.fill();X.shadowColor="transparent";
  X.save();box(0,0,w,112,[14,14,0,0]);X.clip();for(let i=0;i<9;i++)for(let j=0;j<8;j++)if((i+j)%2){X.fillStyle="#11131f";X.fillRect(w-118+i*14,j*14,14,14)}X.fillStyle="#ff2d46";X.fillRect(0,0,12,112);X.restore();
  X.textAlign="left";X.textBaseline="middle";X.fillStyle="#11131f";B.title.split("|").forEach((l,i)=>{X.font="46px B";X.fillText(l,34,36+i*44)});
  let y=118;B.rows.forEach((r,i)=>{const g=gone(r),on=t>=r.at&&t<r.gone,lost=t>=r.gone,shake=lost?Math.exp(-(t-r.gone)*9)*12*Math.sin(t*70):0,lift=on?ease((t-r.at)/.15):lost?1:0,k=pop((t-B.at-.15-i*.08)/.5);
    if(g<1&&k>0){X.save();X.translate(-(1-Math.min(1,k))*700-g*900+shake+lift*16,y);X.shadowColor="#0007";X.shadowBlur=14+16*lift;X.shadowOffsetY=6;X.fillStyle=lost?"#e3122f":on?"#2b3358":"#151a2eee";box(0,0,w,h-8,8);X.fill();X.shadowColor="transparent";
      X.save();box(8,8,112,h-24,6);X.clip();const im=pic(r.shot+"-4");X.drawImage(im,-8,-4,144,81);X.restore();
      X.fillStyle="#fff";X.font="48px B";X.textAlign="left";X.fillText(r.text,140,(h-8)/2+3);
      if(lost){const q=pop((t-r.gone)/.35);X.save();X.translate(w-94,(h-8)/2);X.rotate(-.05);X.scale(q,q);X.fillStyle="#fff";box(-82,-24,164,48,6);X.fill();X.fillStyle="#e3122f";X.font="33px B";X.textAlign="center";X.fillText(B.out,0,3);X.restore();X.fillStyle="#fff";X.fillRect(136,(h-8)/2-3,ease((t-r.gone)/.14)*(X.font="48px B",X.measureText(r.text).width+8),6)}
      X.restore()}
    y+=h*(1-g)});
  if(L&&up>0){X.save();X.translate((1-up)*-700,118);X.translate(w/2,h/2+6);X.scale(1+.10*hit,1+.10*hit);X.translate(-w/2,-h/2);X.shadowColor="#ffc93cbb";X.shadowBlur=30+50*hit;const g=X.createLinearGradient(0,0,0,h+8);g.addColorStop(0,"#ffe88a");g.addColorStop(1,"#ffb516");X.fillStyle=g;box(0,0,w,h+8,8);X.fill();X.shadowColor="transparent";X.fillStyle="#1b1304";X.font="64px B";X.textAlign="left";X.fillText(L.text,96,(h+8)/2+4);
    X.save();box(0,0,90,h+8,8);X.clip();for(let i=0;i<3;i++){const q=((t*1.6+i/3)%1),yy=mix(h+20,-14,q);X.strokeStyle="#1b1304";X.globalAlpha=Math.sin(q*3.14);X.lineWidth=9;X.lineCap="round";X.lineJoin="round";X.beginPath();X.moveTo(28,yy+14);X.lineTo(48,yy-6);X.lineTo(68,yy+14);X.stroke()}X.restore();X.restore()}
  X.restore()}
// tags with their tick: they drop, swing, then all go and stand side by side on the word
function tags(t){const G=S.tags,k=G.table?pop((t-G.table+.16)/.5):0,size=G.size??50,wide=(e,z)=>{X.font=z+"px I";return X.measureText(e.text).width+z*2.5},sm=G.small??27,ws=G.list.map((e)=>wide(e,sm)),sum=ws.reduce((a,b)=>a+b+16,-16);let lx=W/2-sum/2;
  if(k>0){const q=Math.min(1,k);X.save();X.translate(0,(1-q)*220);X.fillStyle="#0b1030";X.shadowColor="#000a";X.shadowBlur=30;box(W/2-sum/2-40,G.y+40,sum+80,20,10);X.fill();X.fillStyle="#3b57ff";X.shadowColor="transparent";box(W/2-sum/2-40,G.y+40,sum+80,7,4);X.fill();X.restore()}
  G.list.forEach((e,i)=>{const c=pop((t-e.at)/.55),w0=wide(e,size),tx=lx+ws[i]/2;lx+=ws[i]+16;if(t<e.at-.02)return;const q=Math.max(0,k),go=Math.min(1.06,q),x=mix(e.x,tx,go),y=mix(e.y-(1-c)*(e.y+120),G.y-Math.sin(Math.min(1,q)*3.14)*60,go),z=mix(size,sm,Math.min(1,q)),w=wide(e,z),h=z*1.75,sw=(e.r/57.3+Math.sin((t-e.at)*5)*.12*Math.exp(-(t-e.at)*2.2)+.02*Math.sin(t*1.7+i))*(1-Math.min(1,q)),tick=ease((t-e.at-.14)/.16);
    X.save();X.translate(x,y);X.rotate(sw);X.shadowColor="#0008";X.shadowBlur=26;X.shadowOffsetY=12;const g=X.createLinearGradient(0,-h/2,0,h/2);g.addColorStop(0,"#5b78ff");g.addColorStop(1,"#2437d8");X.fillStyle=g;box(-w/2,-h/2,w,h,h/2);X.fill();X.shadowColor="transparent";X.strokeStyle="#ffffff55";X.lineWidth=2;box(-w/2+2,-h/2+2,w-4,h-4,h/2);X.stroke();
    const cx=-w/2+h*.56,cr=z*.5;X.fillStyle="#b8ff3c";X.beginPath();X.arc(cx,0,cr*(.6+.4*pop((t-e.at-.1)/.3)),0,7);X.fill();X.strokeStyle="#0b1030";X.lineWidth=z*.13;X.lineCap="round";X.lineJoin="round";X.beginPath();X.moveTo(cx-cr*.45,cr*.02);const a=Math.min(1,tick*2.5),b=cl(tick*1.667-.667);X.lineTo(cx-cr*.45+cr*.33*a,cr*.02+cr*.36*a);if(b)X.lineTo(cx-cr*.12+cr*.6*b,cr*.38-cr*.74*b);X.stroke();
    X.fillStyle="#fff";X.font=z+"px I";X.textAlign="left";X.textBaseline="middle";X.fillText(e.text,cx+cr+z*.32,z*.05);X.restore()})}
// a giant word: each letter lands, then none of them stays quite in place
function word(t){const O=S.word,T=t-O.at,off=ease((t-O.until)/.18);if(T<-.12||off>=1)return;const n=O.text.length,size=O.size??430;X.font=size+"px B";const ws=[...O.text].map((c)=>X.measureText(c).width+size*.035),sum=ws.reduce((a,b)=>a+b,0);let x=W/2-sum/2;
  for(let i=0;i<46;i++){const q=T-.02;if(q<0)break;const a=rnd(i)*6.28,v=(300+760*rnd(i+50))*(1-Math.exp(-3.2*q)),px=W/2+v*Math.cos(a)*1.25,py=H*.44+v*Math.sin(a)*.7+190*q*q,r=5+11*rnd(i+90);X.save();X.translate(px,py);X.rotate(q*6*(rnd(i+9)-.5)+i);X.globalAlpha=cl(1.9-q*.8)*(1-off);X.fillStyle=["#ffd21f","#ff3f9a","#5ce1ff","#fff"][i%4];X.scale(1,Math.cos(q*7+i));X.fillRect(-r,-r*.55,2*r,1.1*r);X.restore()}
  [...O.text].forEach((c,i)=>{const at0=(i-(n-1))*.035,k=pop((T+.10-at0*0-i*.0)/.42),calm=cl((T-.2)*1.4),cx=x+ws[i]/2;x+=ws[i];if(k<=0)return;const sw=calm*(.10*Math.sin(t*3.1+i*1.9)),hop=calm*26*Math.sin(t*4.3+i*1.3),st=1+calm*.14*Math.sin(t*5.2+i*2.3);
    X.save();X.translate(cx,H*.44+hop-off*900);X.rotate(sw+(1-Math.min(1,k))*(i%2?.7:-.7));X.scale(k*(2-st),k*st);X.font=size+"px B";X.textAlign="center";X.textBaseline="middle";X.lineJoin="round";
    X.strokeStyle="#fff";X.lineWidth=46;X.shadowColor="#0009";X.shadowBlur=30;X.shadowOffsetY=20;X.strokeText(c,0,size*.05);X.shadowColor="transparent";for(let d=14;d>0;d--){X.fillStyle="#3a0a52";X.strokeStyle="#3a0a52";X.lineWidth=16;X.strokeText(c,d*.8,size*.05+d*1.1)}
    X.strokeStyle="#3a0a52";X.lineWidth=16;X.strokeText(c,0,size*.05);const g=X.createLinearGradient(0,-size*.36,0,size*.40);g.addColorStop(0,"#ffd21f");g.addColorStop(.45,"#ff6a3d");g.addColorStop(1,"#ff1fa8");X.fillStyle=g;X.fillText(c,0,size*.05);X.restore()})}
function ticker(t){const K=S.ticker,k=ease((t-K.at+.1)/.25);if(k<=0)return;const h=74,y=H-54-h*k;X.save();X.translate(0,(1-k)*140);X.fillStyle="#e3122f";X.fillRect(0,H-54-h,W,h);X.fillStyle="#fff";X.fillRect(0,H-54-h-5,W,5);X.fillRect(0,H-54,W,5);X.font="52px B";X.textAlign="left";X.textBaseline="middle";X.fillStyle="#fff";const one=K.text+"   \\u2605   ",w=X.measureText(one).width;let x=K.lead??60;x-=((t-K.at)*(K.speed??330));while(x<W){if(x>-w)X.fillText(one,x,H-54-h/2+3);x+=w}X.restore()}
// whole-screen words, one after the other; the last one stretches to the edges
function big(t){let n=-1;S.big.forEach((b,i)=>{if(t>=b.at-.05)n=i});if(n<0)return;const b=S.big[n],T=t-b.at+.05,far=n===S.big.length-1,k=pop(T/.35);X.fillStyle=far?"rgba(8,4,30,.35)":"rgba(8,4,30,.62)";X.fillRect(0,0,W,H-128);const size=fit(b.text,"B",380,far?W*.86:W*.6);X.save();X.translate(W/2,(H-128)/2+size*.05);const st=far?1+.13*ease((T-.25)/1.0):1;X.scale(k*st,k);X.font=size+"px B";X.textAlign="center";X.textBaseline="middle";X.shadowColor=far?"#ff4fd8":"#5ce1ff";X.shadowBlur=60;X.fillStyle="#fff";X.fillText(b.text,0,0);X.shadowBlur=24;X.fillText(b.text,0,0);X.restore()}
// the messages of a telephone: the new one falls on top of the pile and pushes the others down
function notes(t){const w=S.noteWidth??590,h=128,gap=18,x0=S.noteX??70,y0=S.noteY??120;const L=S.notes.filter((n)=>t>=n.at-.06);L.forEach((n,i)=>{let y=y0,push=0;L.slice(i+1).forEach((m)=>{const k=pop((t-m.at+.06)/.45);y+=(h+gap)*k;push+=Math.exp(-Math.max(0,t-m.at)*9)});const k=pop((t-n.at+.06)/.45),q=Math.min(1,k);
    X.save();X.translate(x0+w/2,y+h/2-(1-k)*260);X.rotate((1-q)*-.09+.006*Math.sin(t*1.6+i));X.scale(.8+.2*k,.8+.2*k);X.globalAlpha=cl(q*2);X.shadowColor="#000a";X.shadowBlur=40;X.shadowOffsetY=16;X.fillStyle="#f7f8fcf2";box(-w/2,-h/2,w,h,30);X.fill();X.shadowColor="transparent";X.strokeStyle="#fff";X.lineWidth=2;box(-w/2+1,-h/2+1,w-2,h-2,29);X.stroke();
    const j=1+.16*Math.exp(-Math.max(0,t-n.at-.12)*7)*Math.sin((t-n.at)*24);X.save();X.translate(-w/2+70,0);X.scale(j,j);X.fillStyle=n.tint??"#e7ebff";box(-44,-44,88,88,22);X.fill();if(n.icon)X.drawImage(pic(n.icon),-34,-34,68,68);X.restore();
    X.fillStyle="#10131f";X.textAlign="left";X.textBaseline="middle";X.font=fit(n.text,"I",50,w-170)+"px I";X.fillText(n.text,-w/2+136,2);X.restore()})}
// lines of thick type one on the other; the echo of colour runs behind them, then sits
function stack(t){let n=-1;S.stack.forEach((b,i)=>{if(t>=b.at-.06)n=i});if(n<0)return;const B=S.stack[n],out=S.stack[n+1]?ease((t-S.stack[n+1].at+.2)/.12):0;let y=B.y;const hues=B.hues??["#5b4bff","#ff5fb0"];
  B.lines.forEach(([text,size,at=B.at],i)=>{const T=t-at+.06,k=pop(T/.42),run=.35+1.3*Math.exp(-Math.max(0,T-.1)*4);y+=size*.5;if(T>0){X.save();X.translate(B.x,y);X.transform(1,-.03,0,1,0,0);X.scale(1,Math.max(.001,k*(1-out)));X.font=size+"px P";X.textAlign="left";X.textBaseline="middle";X.lineJoin="round";
      hues.forEach((c,j)=>{X.fillStyle=c;X.strokeStyle=c;X.lineWidth=size*.10;const d=(2-j)*size*.085*run;X.strokeText(text,d*(i%2?-1:1),d*.75);X.fillText(text,d*(i%2?-1:1),d*.75)});
      X.strokeStyle="#0d0a24";X.lineWidth=size*.13;X.strokeText(text,0,0);X.fillStyle="#fff";X.fillText(text,0,0);X.restore()}y+=size*.5+6})}
// photos thrown on the table, one on the other, each still moving; then a lens goes over them
const photo=(p,t,z)=>{const T=t-p.at,k=ease((T+.14)/.16),wob=Math.exp(-Math.max(0,T)*7)*.10*Math.sin(T*26),w=430,h=400;if(k<=0)return;X.save();X.translate(p.x+(1-k)*(p.x<W/2?-500:500),p.y+(1-k)*340);X.rotate(p.r/57.3+wob+(1-k)*.7);const s=(1+(1-k)*.9)*z;X.scale(s,s);X.shadowColor="#000b";X.shadowBlur=20+60*(1-k);X.shadowOffsetY=12+50*(1-k);X.fillStyle="#fbf8f0";box(-w/2,-h/2,w,h,6);X.fill();X.shadowColor="transparent";
  X.save();X.beginPath();X.rect(-w/2+20,-h/2+20,w-40,290);X.clip();const f=Math.max(0,T*18),c=p.count-1,m=Math.floor(f)%(2*c||1),im=pic(p.from+"-"+(m>c?2*c-m:m)),q=p.zoom??1.0;X.drawImage(im,-290*q+(p.dx??0),-h/2+20+145-163*q,580*q,326*q);X.restore();X.fillStyle="#1a1a22";X.textAlign="center";X.textBaseline="middle";X.font=fit(p.text,"B",58,w-50)+"px B";X.fillText(p.text,0,h/2-44);X.restore()};
function table(t){const P=S.photos,l=P.lens;P.list.forEach((p)=>photo(p,t,1));if(l&&t>l.at-.2){const T=t-l.at,k=pop((T+.2)/.4)*(1-ease((t-l.until)/.2)),p=cl(T/(l.until-l.at)),A=P.list.filter((e)=>e.at<l.at),f=Math.min(A.length-1.001,p*A.length*1.02),i=Math.max(0,Math.floor(f)),g=ease((f-i-.35)/.5),a=A[i],b=A[Math.min(A.length-1,i+1)],x=mix(a.x,b.x,g)+26*Math.sin(t*4),y=mix(a.y,b.y,g)-46+18*Math.cos(t*5),r=128;if(k>.01){
    X.save();X.translate(x,y);X.scale(k,k);X.save();X.rotate(.75);X.shadowColor="#000a";X.shadowBlur=30;X.shadowOffsetY=20;X.fillStyle="#7a3f1d";box(r+4,-19,190,38,16);X.fill();X.fillStyle="#c9ccd6";X.fillRect(r-2,-14,34,28);X.restore();
    X.save();X.beginPath();X.arc(0,0,r,0,7);X.clip();X.scale(1.75,1.75);X.translate(-x,-y);X.fillStyle="#111";X.fillRect(0,0,W,H);P.list.forEach((e)=>photo(e,t,1));X.restore();const gl=X.createLinearGradient(-r,-r,r,r);gl.addColorStop(0,"#ffffff66");gl.addColorStop(.35,"#fff0");gl.addColorStop(1,"#ffffff22");X.fillStyle=gl;X.beginPath();X.arc(0,0,r,0,7);X.fill();X.strokeStyle="#d9dce6";X.lineWidth=16;X.stroke();X.strokeStyle="#6d7180";X.lineWidth=3;X.beginPath();X.arc(0,0,r-8,0,7);X.stroke();X.restore()}}}
function draw(t){X.setTransform(1,0,0,1,0,0);X.globalAlpha=1;shots(t);if(S.board)board(t);if(S.photos)table(t);if(S.tags)tags(t);if(S.notes)notes(t);if(S.stack)stack(t);if(S.word)word(t);if(S.big)big(t);if(S.ticker)ticker(t);
  const v=X.createRadialGradient(W/2,H/2,H*.55,W/2,H/2,H*1.1);v.addColorStop(0,"#0000");v.addColorStop(1,"#0007");X.fillStyle=v;X.fillRect(0,0,W,H)}`;
const fonts = path.join(__dirname, "../../../assets/fonts");
const html = canvas(
  s,
  {
    B: `${fonts}/bebas-neue/BebasNeue-Regular.ttf`,
    I: `${fonts}/instrument-sans/InstrumentSans-Medium.ttf`,
    P: `${fonts}/poppins/Poppins-ExtraBold.ttf`,
  },
  js,
);
draw(s, html, out, only).finally(clean);
