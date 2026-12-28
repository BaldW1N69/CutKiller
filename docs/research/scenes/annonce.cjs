// A cinema trailer: a few words of metal, one card each, on the beat of the voice, over pictures of the clip seen as a film.
// node annonce.cjs trailer.json out [seconds,seconds...]   (Playwright, its browser installed; four moments a picture)
// trailer.json: { "from": 16.2, "to": 20.4, "clip": "11.mp4", "cards": [{ "text": "THE|DEEPEST", "at": 17.19, "look": "deep", "plate": [19.1, 19.9] }, ...] }
// `text`: `|` starts the big line. `plate`: the seconds of the clip under the card, slowed as needed; choose them free of any drawing of the source.
// `look`: fire (embers, warm light), deep (going down, bubbles), dark (a lamp passes over the words) or grand (the light opens behind them: the last card).
const fs = require("node:fs");
const path = require("node:path");
const { canvas, draw, near, plates } = require("./carte.cjs");
const [list, out, only] = process.argv.slice(2);
const s = JSON.parse(fs.readFileSync(list, "utf8"));
const clean = plates(s, near(list)(s.clip), s.cards, 15, 960 * (s.sharp ?? 1));
const js = `
const BAR=92;let smoke,film;
function build(){
  smoke=[0,1,2].map((n)=>own(320,320,(g)=>{g.globalAlpha=.07;for(let i=0;i<230;i++){const a=rnd(i+n*500)*6.28,r=118*Math.sqrt(rnd(i+n*500+250)),x=160+r*Math.cos(a),y=160+r*Math.sin(a),q=14+36*rnd(i+n*900),c=g.createRadialGradient(x,y,0,x,y,q);c.addColorStop(0,"#fff");c.addColorStop(1,"#fff0");g.fillStyle=c;g.fillRect(x-q,y-q,2*q,2*q)}}));
  film=[0,1,2,3].map((n)=>own(W/2,H/2,(g,w,h)=>{const d=g.createImageData(w,h);for(let i=0;i<w*h;i++){const v=128+(rnd(i+n*w*h)-.5)*70;d.data.set([v,v,v,255],i*4)}g.putImageData(d,0,0)}));
}
const COLD=[[0,"#f4fbff"],[.34,"#a9c3d6"],[.50,"#54708a"],[.56,"#e4f2fb"],[.78,"#7f9bb2"],[1,"#26384a"]],WARM=[[0,"#fff3d8"],[.34,"#e9b06a"],[.50,"#8b3f16"],[.56,"#ffd9a0"],[.78,"#cf6a26"],[1,"#4a1606"]];
// a line of metal letters, wide apart: dark side, bright edge, brushed face, and a light that goes over them
const metal=(text,size,gap,y,o)=>{X.font=size+"px T";X.textBaseline="alphabetic";X.textAlign="center";X.lineJoin="round";const w=[...text].map((c)=>X.measureText(c).width+gap),sum=w.reduce((a,b)=>a+b,0);let x=-sum/2;
  const put=[...text].map((c,i)=>{const m=x+w[i]/2;x+=w[i];return[c,m]});
  X.save();X.shadowColor=o.glow;X.shadowBlur=o.halo;X.fillStyle=o.side;put.forEach(([c,m])=>X.fillText(c,m,y));X.restore();
  for(let d=Math.round(size*.07);d>0;d--){X.fillStyle=o.side;put.forEach(([c,m])=>X.fillText(c,m*(1-d*.0012),y+d*.75))}
  const g=X.createLinearGradient(0,y-size*.74,0,y);o.face.forEach(([k,c])=>g.addColorStop(k,c));X.fillStyle=g;put.forEach(([c,m])=>X.fillText(c,m,y));
  X.strokeStyle=o.edge;X.lineWidth=Math.max(1,size*.012);X.globalAlpha*=.8;put.forEach(([c,m])=>X.strokeText(c,m,y));X.globalAlpha/=.8;
  if(o.sweep!=null){X.save();X.globalCompositeOperation="lighter";const sx=mix(-sum*.7,sum*.7,o.sweep),a=X.createLinearGradient(sx-90,0,sx+90,40);a.addColorStop(0,"#fff0");a.addColorStop(.5,"#ffffffdd");a.addColorStop(1,"#fff0");X.fillStyle=a;put.forEach(([c,m])=>X.fillText(c,m,y));X.restore()}
  return sum};
const blob=(x,y,r,c,a)=>{X.globalAlpha=a;const g=X.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,c);g.addColorStop(1,c.slice(0,7)+"00");X.fillStyle=g;X.fillRect(x-r,y-r,2*r,2*r);X.globalAlpha=1};
function draw(t){
  let n=0;S.cards.forEach((c,i)=>{if(t>=c.at-.07)n=i});const c=S.cards[n],end=S.cards[n+1]?S.cards[n+1].at-.07:S.to,k=t-(n?c.at-.07:S.from),len=end-(n?c.at-.07:S.from),p=k/len,L=c.look,hit=Math.exp(-Math.max(0,t-c.at)*8)*(t>=c.at?1:0);
  X.setTransform(1,0,0,1,0,0);X.globalAlpha=1;X.globalCompositeOperation="source-over";X.fillStyle="#000";X.fillRect(0,0,W,H);
  const im=pic(n+"-"+Math.min(c.count-1,Math.floor(p*c.count))),z=L==="deep"?1.5-.16*p:L==="grand"?1.10+.10*p:1.16+.12*p,shy=L==="deep"?mix(150,-150,ease(p)):0;
  X.save();X.translate(W/2+10*hit*Math.sin(t*90),H/2+shy+12*hit*Math.cos(t*77));X.scale(z,z);X.filter={fire:"brightness(.42) contrast(1.35) saturate(.7)",deep:"brightness(.62) contrast(1.25) saturate(1.05)",dark:"brightness(.10) contrast(1.4) saturate(.5)",grand:"brightness(.80) contrast(1.25) saturate(1.1)"}[L];X.drawImage(im,-W/2,-H/2,W,H);X.filter="none";X.restore();
  X.globalCompositeOperation="multiply";X.fillStyle={fire:"#ff9a5c",deep:"#4f9fd0",dark:"#5b86b5",grand:"#6cc3e8"}[L];X.fillRect(0,0,W,H);X.globalCompositeOperation="lighter";
  if(L==="fire"){blob(W/2,H*.98,620,"#ff5a12",.62+.10*Math.sin(t*17)+.25*hit);blob(W/2,H*1.0,330,"#ffc05a",.55+.1*Math.sin(t*23));
    for(let i=0;i<16;i++){const q=((i/16)+t*.42)%1,x=W/2+(rnd(i)-.5)*760+90*Math.sin(t*1.3+i),y=H*(1.02-.86*q),r=110+330*q;X.save();X.translate(x,y);X.rotate(i+t*.3);X.globalAlpha=.34*Math.sin(q*3.14);X.drawImage(smoke[i%3],-r,-r,2*r,2*r);X.restore()}
    for(let i=0;i<90;i++){const q=(rnd(i)+t*(.22+.5*rnd(i+100)))%1,x=W/2+(rnd(i+200)-.5)*1250+50*Math.sin(t*3+i),y=H*(1.02-1.0*q),r=1.4+3.2*rnd(i+300);blob(x,y,r*4,"#ff8a2a",.8*(1-q));X.fillStyle="#ffe2a0";X.globalAlpha=1-q;X.fillRect(x-r/2,y-r*1.4,r,r*2.8)}}
  if(L==="deep"||L==="grand"){const o=L==="grand"?.9:.7*(1-.75*p);for(let i=0;i<11;i++){const a=-.72+i*.144+.03*Math.sin(t*1.1+i*2),x=W/2+(L==="grand"?0:40*Math.sin(i));X.save();X.translate(x,L==="grand"?H*.40:-120+shy);if(L==="grand")X.rotate(i*.571+t*.10);else X.rotate(-a);const g=X.createLinearGradient(0,0,0,900);g.addColorStop(0,"#c8f1ff");g.addColorStop(1,"#c8f1ff00");X.fillStyle=g;X.globalAlpha=o*(.10+.07*Math.sin(t*2+i*1.9));X.beginPath();X.moveTo(-10,0);X.lineTo(10,0);X.lineTo(90,900);X.lineTo(-90,900);X.fill();X.restore()}
    const v=L==="deep"?1.5:.16;for(let i=0;i<80;i++){const q=(rnd(i)+t*v*(.4+.8*rnd(i+50)))%1,x=rnd(i+90)*W+14*Math.sin(t*5+i),y=H*(1.05-1.1*q),r=1.5+5*rnd(i+130)**2;X.globalAlpha=.55;X.strokeStyle="#d8f6ff";X.lineWidth=1.2;X.beginPath();X.ellipse(x,y,r,r*(L==="deep"?2.0:1),0,0,7);X.stroke()}}
  if(L==="grand"){blob(W/2,H*.44,420+500*ease(k/.5),"#9fe6ff",.55+.4*hit);blob(W/2,H*.44,200,"#ffffff",.35+.5*hit)}
  if(L==="dark"){const lx=mix(-80,W+80,ease(p*1.05)),g=X.createLinearGradient(lx,0,lx,H);blob(lx,H*.50,300,"#7fc4ff",.34);for(let i=0;i<60;i++){const x=rnd(i)*W,y=rnd(i+60)*H+20*Math.sin(t+i),d=Math.exp(-(((x-lx)/210)**2));blob(x,y,5,"#dff3ff",.9*d)}}
  X.globalCompositeOperation="source-over";X.globalAlpha=1;
  // the words
  const [a,b]=c.text.includes("|")?c.text.split("|"):["",c.text],on=t-c.at,grow=(L==="grand"?1.02:1)+.055*Math.max(0,on)/Math.max(.5,len)*1.6,fire=L==="fire",o={face:fire?WARM:COLD,side:fire?"#2a0b02":"#07131f",edge:fire?"#fff0c8":"#f4fcff",glow:fire?"#ff6a1a":"#58c4ff",halo:L==="grand"?70:46,sweep:L==="dark"?null:on>.05&&on<.75?(on-.05)/.7:null};
  if(on>=-.07){X.save();X.translate(W/2+7*hit*Math.sin(t*120),H/2+6*hit*Math.cos(t*101));const slam=1+1.1*(1-ease((on+.07)/.10));X.scale(grow*slam,grow*slam);X.globalAlpha=ease((on+.07)/.08);
    if(L==="dark"){const lx=(mix(-80,W+80,ease(p*1.05))-W/2)/grow;X.save();X.globalAlpha*=.17;metal(b,c.size??170,18,a?74:56,{...o,halo:0});X.restore();const lay=own(W,H,()=>{});const keep=X;X=lay.getContext("2d");X.translate(W/2,H/2);metal(b,c.size??170,18,a?74:56,o);X.globalCompositeOperation="destination-in";const g=X.createRadialGradient(lx,0,20,lx,0,330);g.addColorStop(0,"#000");g.addColorStop(.5,"#000b");g.addColorStop(1,"#0000");X.fillStyle=g;X.fillRect(-W/2,-H/2,W,H);X=keep;X.drawImage(lay,-W/2,-H/2)}
    else{const size=c.size??170;if(a)metal(a,size*.36,20,-size*.46,{...o,sweep:null,halo:18});metal(b,size,14,a?size*.48:size*.34,o)}
    X.restore()}
  // the lens, the grain, the dips to black, the bars
  if(hit>.02&&L!=="dark"){X.globalCompositeOperation="lighter";X.globalAlpha=hit*.8;const g=X.createLinearGradient(0,0,W,0);g.addColorStop(0,"#0000");g.addColorStop(.5,fire?"#ffb066":"#8fdcff");g.addColorStop(1,"#0000");X.fillStyle=g;X.fillRect(0,H/2-3-10*hit,W,6+20*hit);X.globalCompositeOperation="source-over";X.globalAlpha=1}
  X.globalCompositeOperation="overlay";X.globalAlpha=.32;X.drawImage(film[Math.floor(t*24)%4],0,0,W,H);X.globalCompositeOperation="source-over";
  const v=X.createRadialGradient(W/2,H/2,H*.35,W/2,H/2,H*1.0);v.addColorStop(0,"#0000");v.addColorStop(1,"#000d");X.globalAlpha=1;X.fillStyle=v;X.fillRect(0,0,W,H);
  const dip=Math.max(n===0?1-ease(k/.22):0,S.cards[n+1]?ease((k-len+.10)/.10):0);if(dip){X.fillStyle="rgba(0,0,0,"+dip+")";X.fillRect(0,0,W,H)}
  if(L==="grand"&&on>=0){X.globalCompositeOperation="lighter";X.fillStyle="rgba(220,246,255,"+.8*Math.exp(-on*12)+")";X.fillRect(0,0,W,H)}
  X.globalCompositeOperation="source-over";X.fillStyle="#000";X.fillRect(0,0,W,BAR);X.fillRect(0,H-BAR,W,BAR);
}`;
const html = canvas(
  s,
  { T: path.join(__dirname, "../../../assets/fonts/dm-serif-display/DMSerifDisplay-Regular.ttf") },
  js,
)
  .replace(",X=document", ";let X=document")
  .replace(",pic=(k)", ";const pic=(k)");
draw(s, html, out, only).finally(clean);
