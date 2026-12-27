// What the films drawn about the space lamp share: balls of planets, the lamp and its box, the leaning card, the night, and how a scene pushes the one before it up.
// const { TOOLS, SCREEN, pictures } = require("./espace.cjs");   `TOOLS` goes before the scenes, `SCREEN` after `const SCENES=[...]`; both want `A` (the seconds) and `CUT` before them.
const fs = require("node:fs");
const path = require("node:path");
/** The pictures of the maps of `s` and of the product, by the names `TOOLS` uses. */
function pictures(s, here) {
  const all = Object.fromEntries(["earth", "moon", "mars", "saturn", "galaxy"].map((k) => [k, here(s[k])]));
  for (const f of fs.readdirSync(here(s.sprites)))
    all[`s-${path.parse(f).name}`] = path.join(here(s.sprites), f);
  return all;
}
const TIME = `const A=S.at,CUT=[S.from-9,...S.cuts,S.to+9],two=(n)=>String(n).padStart(2,"0"),TAU=Math.PI*2;`;
const TOOLS = `${TIME}
const box=(x,y,w,h,r)=>{X.beginPath();X.roundRect(x,y,w,h,r)};
const sprite=(k,i,x,y,z,r=0)=>{X.save();X.translate(x,y);X.rotate(r);X.drawImage(pic("s-"+k+"-"+two(Math.max(0,Math.round(i)))),-z/2,-z/2,z,z);X.restore()};
const turn=(t,n=24)=>{const v=(t*9)%(2*n-2);return v<n-1?v:2*n-2-v};       // the ball turns one way, then the other
const lamp=(k,x,foot,z,t,r=0)=>{X.save();X.translate(x,foot);X.rotate(r);const v=turn(t),f=v%1;sprite(k,Math.floor(v),0,-z*.40,z);if(f>.02){X.globalAlpha*=f;sprite(k,Math.floor(v)+1,0,-z*.40,z)}X.restore()};   // stands on its foot
const fat=(text,x,y,size,fill="#fff",edge="#120a3c",font="P",k=.25)=>{X.font=size+"px "+font;X.textAlign="center";X.textBaseline="middle";X.lineJoin="round";for(let d=6;d>0;d--){X.fillStyle=X.strokeStyle=edge;X.lineWidth=size*k;X.strokeText(text,x+d*.6,y+d*size*.012)}X.fillStyle=fill;X.fillText(text,x,y)};
const wide=(t,size,font="P")=>{X.font=size+"px "+font;return X.measureText(t).width};
const star=(x,y,r,a=0)=>{X.save();X.translate(x,y);X.rotate(a);X.beginPath();for(let i=0;i<8;i++){const q=i%2?r*.30:r,b=i*TAU/8;X.lineTo(q*Math.cos(b),q*Math.sin(b))}X.closePath();X.fill();X.restore()};
let BALL={},TILE,SLEEP;
function build(){const size=360;                                              // a ball from its map: each column of the picture falls on the sphere where it should
  for(const [k,off] of [["earth",.54],["moon",.0],["mars",.2],["saturn",.1]])BALL[k]=own(size,size,(g)=>{const src=own(1024,512,(q)=>q.drawImage(pic(k),0,0,1024,512)).getContext("2d").getImageData(0,0,1024,512).data,o=g.createImageData(size,size),R=size/2-1;
    for(let j=0;j<size;j++)for(let i=0;i<size;i++){const x=(i-size/2)/R,y=(j-size/2)/R,d=x*x+y*y;if(d>1.012)continue;const z=Math.sqrt(Math.max(0,1-d)),u=((Math.atan2(x,z)/TAU+off+1)%1)*1023|0,v=Math.min(511,Math.acos(Math.max(-1,Math.min(1,-y)))/Math.PI*511|0),p=(v*1024+u)*4,l=(k==="earth"?1.9:1)*(.30+.95*Math.max(0,(-x*.5-y*.55+z*.67))),q=(j*size+i)*4;for(let c=0;c<3;c++)o.data[q+c]=src[p+c]*l;o.data[q+3]=255*Math.min(1,(1.012-d)*60)}g.putImageData(o,0,0)});
  BALL.ringed=own(720,720,(g)=>{const ring=(from)=>{g.save();g.translate(360,360);g.rotate(-.35);g.scale(1,.30);for(const [r,w,c] of [[250,34,"#e8cf9d"],[296,40,"#c9a974"],[334,18,"#f3e2bd"]]){g.beginPath();g.arc(0,0,r,from,from+Math.PI);g.lineWidth=w;g.strokeStyle=c;g.stroke()}g.restore()};ring(Math.PI);g.drawImage(BALL.saturn,180,180,360,360);ring(0)});
  SLEEP=own(400,400,(g)=>{g.fillStyle="#ffe6a8";g.beginPath();g.arc(200,200,170,0,TAU);g.fill();g.globalCompositeOperation="destination-out";g.beginPath();g.arc(272,150,146,0,TAU);g.fill()});
  TILE=own(150,150,(g)=>{g.globalAlpha=1;g.drawImage(BALL.moon,30,28,64,64);g.drawImage(BALL.ringed,84,80,66,66)})}
const ball=(k,x,y,r,a=0)=>{const q=k==="ringed"?r*2:r;X.save();X.translate(x,y);X.rotate(a);X.drawImage(BALL[k],-q,-q,q*2,q*2);X.restore()};
function night(t,a="#0a0730",b="#43229c"){const g=X.createLinearGradient(0,0,0,H);g.addColorStop(0,a);g.addColorStop(1,b);X.fillStyle=g;X.fillRect(0,0,W,H);for(let i=0;i<110;i++){X.globalAlpha=(.25+.6*rnd(i+40))*(.7+.3*Math.sin(t*3+i));X.fillStyle="#fff";X.beginPath();X.arc((W*1.1*rnd(i)-t*(4+8*rnd(i+7))+W*9)%(W*1.1)-20,H*rnd(i+90),.7+1.9*rnd(i+300)**3,0,TAU);X.fill()}X.globalAlpha=1}
/** A leaning card with its pattern, which lives a little; \`f\` paints what is on it. */
function card(t,a,b,edge,f,rays){X.fillStyle=edge;X.fillRect(0,0,W,H);X.save();X.translate(W/2,H/2);X.rotate(.010*Math.sin(t*1.1));X.transform(1,.006*Math.sin(t*.9),.008*Math.cos(t*.8),1,0,0);X.translate(-W/2,-H/2);box(22,20,W-44,H-40,34);X.save();X.clip();
  const g=X.createLinearGradient(0,0,W*.3,H);g.addColorStop(0,a);g.addColorStop(1,b);X.fillStyle=g;X.fillRect(0,0,W,H);X.save();X.globalAlpha=.13;X.rotate(-.13);const o=(t*22)%150;for(let i=-2;i<11;i++)for(let j=-1;j<8;j++)X.drawImage(TILE,i*150-o+(j%2)*75,j*150-o*.4);X.restore();
  if(rays){X.save();X.translate(rays[0],rays[1]);X.rotate(t*.16);const q=X.createRadialGradient(0,0,60,0,0,620);q.addColorStop(0,"#fffc");q.addColorStop(1,"#fff0");X.fillStyle=q;for(let i=0;i<20;i++){X.beginPath();X.moveTo(0,0);X.arc(0,0,900,i*TAU/20,(i+.5)*TAU/20);X.fill()}X.restore()}
  f();X.restore();box(22,20,W-44,H-40,34);X.strokeStyle="#120a3c";X.lineWidth=9;X.stroke();X.restore()}
const shade=(x,y,w,o=.4)=>{X.save();X.translate(x,y);X.scale(1,.16);const g=X.createRadialGradient(0,0,0,0,0,w);g.addColorStop(0,"rgba(5,2,25,"+o+")");g.addColorStop(1,"rgba(5,2,25,0)");X.fillStyle=g;X.beginPath();X.arc(0,0,w,0,TAU);X.fill();X.restore()};

const room=(t,ats,i,gap)=>{const n=ats.reduce((a,v,j)=>a+(j?ease((t-v+.26)/.24):0),0);return W/2+(i-n/2)*gap};   // where the i-th stands: those already there are in the middle, and make room for the next
/** Where it can stand: under a ceiling, in a tent, by a bed. */
function place(i,t,w,h){const g=X.createLinearGradient(0,0,0,h);g.addColorStop(0,["#1a1560","#0a1240","#231552"][i]);g.addColorStop(1,["#3a2a94","#2b3f7d","#4b2f8f"][i]);X.fillStyle=g;X.fillRect(0,0,w,h);const tw=(n,x0,y0,ww,hh)=>{for(let j=0;j<n;j++){X.globalAlpha=.55+.45*Math.sin(t*4+j*1.7);X.fillStyle=j%4?"#fff":"#ffd98a";star(x0+ww*rnd(j+i*31),y0+hh*rnd(j+77+i*7),3+7*rnd(j+12),j)}X.globalAlpha=1};
  if(i===0){X.fillStyle="#2c2390";X.beginPath();X.moveTo(0,0);X.lineTo(w,0);X.lineTo(w*.80,118);X.lineTo(w*.20,118);X.fill();X.fillStyle="#221a74";X.fillRect(w*.20,118,w*.60,h);X.save();X.globalCompositeOperation="lighter";const b=X.createLinearGradient(0,h*.6,0,0);b.addColorStop(0,"#ffd98a99");b.addColorStop(1,"#ffd98a22");X.fillStyle=b;X.beginPath();X.moveTo(w*.42,h*.60);X.lineTo(20,0);X.lineTo(w-20,0);X.lineTo(w*.58,h*.60);X.fill();X.restore();tw(24,24,4,w-48,108);X.fillStyle="#150d47";X.fillRect(0,h-44,w,44);shade(w/2,h-34,90,.7);lamp("moon",w/2,h-30,190,t)}
  if(i===1){tw(20,0,0,w,130);X.fillStyle="#0b1c3a";for(const [x,z] of [[18,170],[70,120],[w-20,180],[w-74,130]]){for(let j=0;j<3;j++){X.beginPath();X.moveTo(x,h-70-z+j*z*.26);X.lineTo(x-34-j*10,h-70-z*.62+j*z*.30);X.lineTo(x+34+j*10,h-70-z*.62+j*z*.30);X.fill()}X.fillRect(x-5,h-90,10,30)}X.fillStyle="#13294a";X.fillRect(0,h-64,w,64);
    const m=w/2,top=74,ft=h-40;X.fillStyle="#e8622c";X.beginPath();X.moveTo(m,top);X.lineTo(m+150,ft);X.lineTo(m-150,ft);X.fill();const q=X.createRadialGradient(m,ft-80,10,m,ft-80,170);q.addColorStop(0,"#fff0b8");q.addColorStop(1,"#ff9b45");X.fillStyle=q;X.beginPath();X.moveTo(m,top+44);X.lineTo(m+104,ft);X.lineTo(m-104,ft);X.fill();X.strokeStyle="#b8431a";X.lineWidth=5;X.beginPath();X.moveTo(m,top);X.lineTo(m,top+44);X.stroke();shade(m,ft-2,70,.5);lamp("saturn",m,ft-4,178,t)}
  if(i===2){X.fillStyle="#7a4a2e";box(-30,150,238,h,18);X.fill();X.fillStyle="#f4f1ff";box(24,214,150,70,24);X.fill();X.fillStyle="#ff5fa8";box(-30,262,250,h,24);X.fill();X.fillStyle="#ff8cc2";X.fillRect(-30,262,250,30);X.fillStyle="#5b3420";box(216,252,w-226,14,6);X.fill();X.fillRect(226,262,w-246,h);X.fillStyle="#3f2314";X.fillRect(236,284,w-266,34);const q=X.createRadialGradient(274,180,10,274,180,190);q.addColorStop(0,"#9fc6ff99");q.addColorStop(1,"#9fc6ff00");X.fillStyle=q;X.fillRect(0,0,w,h);tw(12,10,14,w-20,100);lamp("galaxy",276,254,160,t)}}
`;
const SCREEN = `function draw(t){let n=0;S.cuts.forEach((c,i)=>{if(t>=c-.10)n=i+1});const k=n?ease((t-CUT[n]+.10)/.20):1,go=(i,dy)=>{X.save();X.beginPath();X.rect(0,dy,W,H);X.clip();X.translate(0,dy);X.globalAlpha=1;SCENES[i](t);X.restore()};
  X.setTransform(1,0,0,1,0,0);X.filter="none";if(k<1)go(n-1,-k*H);go(n,(1-k)*H);const v=X.createRadialGradient(W/2,H/2,H*.6,W/2,H/2,H*1.15);v.addColorStop(0,"#0000");v.addColorStop(1,"#0a04305a");X.fillStyle=v;X.fillRect(0,0,W,H)}`;
module.exports = { TOOLS, SCREEN, pictures };
