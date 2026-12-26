// A short advert for a product that does not exist, one model of the reference for each sentence: the box, the choice, the prices, the ticks, the catalogue, the last card.
// node pub.cjs pub.json out [seconds,seconds...]   (Playwright, its browser installed; four moments a picture)
// pub.json: { "from": 0, "to": 24.9, "sprites": "sp", "earth": "earth.jpg", "moon": ..., "mars": ..., "saturn": ..., "galaxy": ..., "qr": "qr.json" (rows of 0 and 1),
//   "cuts": [3.36, ...], "at": { "name": .46, "sky": 1.4, "back": 2.02, "box": 2.44, "moon": 3.82, ... } }   seconds of the voice, one for each thing that lands
// The pictures of the product come from `produit.py`. Everything written is said. Nothing goes through anything.
const fs = require("node:fs");
const path = require("node:path");
const { canvas, draw, near } = require("./carte.cjs");
const [list, out, only] = process.argv.slice(2);
const s = JSON.parse(fs.readFileSync(list, "utf8"));
const here = near(list);
s.pictures = Object.fromEntries(["earth", "moon", "mars", "saturn", "galaxy"].map((k) => [k, here(s[k])]));
for (const f of fs.readdirSync(here(s.sprites)))
  s.pictures[`s-${path.parse(f).name}`] = path.join(here(s.sprites), f);
s.code = JSON.parse(fs.readFileSync(here(s.qr), "utf8"));
const js = `
const A=S.at,CUT=[S.from-9,...S.cuts,S.to+9],two=(n)=>String(n).padStart(2,"0"),TAU=Math.PI*2;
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

// 1. the box: it spins in, the whole sky comes out of it, and goes back in
const SKY=[["ringed",-430,-150,74],["moon",420,-215,82],["mars",-250,-262,46],["earth",300,-70,60],["galaxy",-60,-262,120],["earth",-520,60,30],["mars",545,40,40],["moon",-330,40,26],["ringed",150,-275,34]];
function opening(t){const z=900,foot=664,mid=foot-.28*z,come=cl((t-A.name+.46)/.46),e=1-(1-come)**2,x=W/2+(1-e)*820,hit=Math.exp(-Math.max(0,t-A.name)*7)*(t>=A.name),open=ease((t-A.sky+.12)/.30)*(1-ease((t-A.box+.12)/.14)),shut=t>=A.box?Math.exp(-(t-A.box)*6)*Math.sin((t-A.box)*24):0,y=(1-e)*-130;
  night(t);X.save();X.translate(W/2,470);const c=1+.04*(t-S.from);X.scale(c,c);X.translate(-W/2,-470);const fl=X.createLinearGradient(0,520,0,760);fl.addColorStop(0,"#6d3fd0");fl.addColorStop(1,"#2a1670");X.fillStyle=fl;X.fillRect(-200,520,W+400,400);X.fillStyle="#9a78ff";X.fillRect(-200,517,W+400,4);shade(x+6,foot-22,330,.9);
  if(open>0){X.save();X.globalCompositeOperation="lighter";X.globalAlpha=open*.75;const g=X.createLinearGradient(0,mid-.13*z,0,-60);g.addColorStop(0,"#ffd98acc");g.addColorStop(1,"#ffb84d00");X.fillStyle=g;for(const [q,o] of [[1,.5],[.62,.7],[.3,.8]]){X.globalAlpha=open*o*(.9+.1*Math.sin(t*17));X.beginPath();X.moveTo(x-.20*z,mid-.13*z);X.lineTo(x-.20*z-420*q,-80);X.lineTo(x+.22*z+420*q,-80);X.lineTo(x+.22*z,mid-.13*z);X.fill()}X.restore()}
  X.save();X.translate(x,foot+y);X.rotate((1-e)*.35);X.scale(1+.10*hit+.06*shut,1-.12*hit-.08*shut);sprite("box",open>0?23+16*open:23*e,0,mid-foot,z);X.restore();
  const mx=x+4,my=mid-.13*z,fly=(i)=>ease((t-A.sky-i*.010)/.34)*(1-ease((t-A.back-(i%9)*.012)/.30));
  for(let i=0;i<60;i++){const p=fly(i%12);if(p<=.01)continue;const a=-Math.PI*(.02+.96*rnd(i+5)),d=(200+520*rnd(i+66))*p;X.globalAlpha=Math.min(1,p*2);X.fillStyle=i%3?"#fff":"#ffd98a";star(mx+d*Math.cos(a),my+d*Math.sin(a)*.62,(5+13*rnd(i+17))*p,t*2+i)}X.globalAlpha=1;
  SKY.forEach(([k,dx,dy,r],i)=>{const p=fly(i);if(p<=.01)return;const px=mx+dx*p+60*Math.sin(p*Math.PI)*(i%2?1:-1),py=my+dy*p+7*Math.sin(t*3+i);if(k==="galaxy"){X.save();X.globalCompositeOperation="lighter";X.translate(px,py);X.scale(1,.55);X.rotate(t*.7);X.beginPath();X.arc(0,0,r*p,0,TAU);X.clip();X.drawImage(pic("galaxy"),-r*p*1.08,-r*p*1.08,r*p*2.16,r*p*2.16);X.restore()}else ball(k,px,py,r*p,(1-p)*3+.1*Math.sin(t+i))});
  for(let i=0;i<22;i++){const q=t-A.box;if(q<0||q>1.2)break;const a=rnd(i+3)*Math.PI*2,d=(120+330*rnd(i+8))*(1-Math.exp(-4*q));X.globalAlpha=cl(1-q*1.0);X.fillStyle="#ffd98a";star(x+d*Math.cos(a)*1.3,my+d*Math.sin(a)*.6,6+9*rnd(i),q*5)}X.globalAlpha=1;X.restore()}

// 2. the three of them: each lands on its word with its own light, then one is chosen
const THREE=[["moon","LUNE","#cdd4ff"],["saturn","SATURNE","#ffd98a"],["galaxy","GALAXIE","#7fb6ff"]];
function choice(t){const last=THREE.reduce((n,[k],i)=>t>=A[k]?i:n,-1),ticks=A.pick,chosen=t>=ticks.at(-1),on=chosen?1:ticks.reduce((n,v,i)=>t>=v?[0,2,0][i]:n,-1),pickd=chosen?pop((t-ticks.at(-1))/.6):0;night(t,"#0d0838",["#3d2a86","#7a4a1f","#1d4a9c"][chosen?1:Math.max(0,last)]);
  const g=X.createLinearGradient(0,560,0,H);g.addColorStop(0,"#2b1668");g.addColorStop(1,"#120836");X.fillStyle=g;X.fillRect(0,560,W,H);X.fillStyle="#8f6bff";X.fillRect(0,557,W,5);
  [0,2,1].forEach((i)=>{const [k,name,c]=THREE[i],T=t-A[k];if(T<-.16)return;const f=cl((T+.16)/.16),land=T>0?Math.exp(-T*7)*Math.sin(T*26):0,mid=i===1,x=room(t,THREE.map((e)=>A[e[0]]),i,385)+(i-1)*60*pickd,z=520*(mid?1+.20*pickd:1-.20*pickd),lit=chosen?mid:on<0||on===i,foot=590,y=foot-(1-f*f)*620;
    X.save();X.globalCompositeOperation="lighter";X.globalAlpha=(T>0?1:0)*(lit?.9:.25)*(1+.5*Math.exp(-Math.max(0,T)*5));const q=X.createRadialGradient(x,foot-z*.43,20,x,foot-z*.43,z*.62);q.addColorStop(0,c+"88");q.addColorStop(1,c+"00");X.fillStyle=q;X.fillRect(x-z,foot-z*1.1,z*2,z*1.4);X.restore();
    shade(x,foot+4,z*.34,.8*f);X.save();X.filter=lit?"none":"brightness(.45)";X.translate(x,y);X.scale(1+.07*land,1-.09*land);lamp(k,0,0,z,t+i*2);X.restore();X.filter="none";
    const n=pop((T-.02)/.4);if(n>0){const w=wide(name,40)+56;X.save();X.translate(x,655);X.scale(n*(1+.06*pickd*(mid?1:-1)),n*(1+.06*pickd*(mid?1:-1)));X.fillStyle=lit?c:"#4a3a86";box(-w/2,-32,w,64,32);X.fill();X.fillStyle="#120a3c";X.font="40px P";X.textAlign="center";X.textBaseline="middle";X.fillText(name,0,3);X.restore()}});
  if(chosen)for(let i=0;i<30;i++){const q=t-ticks.at(-1),a=rnd(i+3)*TAU,d=(210+300*rnd(i+8))*(1-Math.exp(-3.6*q));X.globalAlpha=cl(1.2-q*1.1);X.fillStyle=i%2?"#ffd98a":"#fff";star(W/2+d*Math.cos(a)*1.25,340+d*Math.sin(a)*.8,6+12*rnd(i),q*4+i)}X.globalAlpha=1}

// 3. the prices: a card for each planet, the lowest one wins
const ROWS=[["mars","MARS","mars"],["ringed","SATURNE","ringed"],["earth","TERRE","earth"]];
function prices(t){const P=A.prices,win=P[2],w1=t>=win.paid?pop((t-win.paid)/.6):0,z=ease((t-win.paid)/.45);card(t,"#e9e4ff","#b9a8ff","#7b52ff",()=>{
  shade(1015,632,190,.55);X.save();X.globalCompositeOperation="source-over";const q=X.createRadialGradient(1015,360,30,1015,360,330);q.addColorStop(0,"#fff");q.addColorStop(1,"#fff0");X.fillStyle=q;X.fillRect(680,30,600,660);X.restore();{const d=P.reduce((a,p)=>t>=p.paid?t-p.paid:a,9),j=Math.exp(-d*5)*Math.sin(d*17),up=Math.max(0,Math.sin(Math.min(1,d/.36)*Math.PI))*(d<.36)*34;X.save();X.translate(1015,632-up);X.scale(1+.05*j,1-.07*j);lamp("moon",0,0,640,t,.05*j);X.restore()}
  const low=P.reduce((a,p,i)=>a+(i?ease((t-p.at+.26)/.24):0),0);
  if(w1)for(let i=0;i<34;i++){const q=t-win.paid,a=-Math.PI*rnd(i+2),v=300+620*rnd(i+9);X.save();X.translate(400+v*q*Math.cos(a)*1.1,560+v*q*Math.sin(a)+760*q*q);X.rotate(q*9*(rnd(i)-.5)+i);X.globalAlpha=cl(2.2-q*1.7);X.fillStyle=["#ff5fa8","#ffcf3d","#7b52ff","#27c8ff"][i%4];X.fillRect(-9,-5,18,10);X.restore()}
  P.forEach((p,i)=>{const T=t-p.at,k=pop((T+.10)/.5);if(k<=0)return;const [b,name]=ROWS[i],best=i===2&&t>=win.paid,w=640,h=142,y=290+(i-low/2)*172+(best?-10*z:0),off=i<2?z:0,x=390-off*22,paid=t-p.paid,s=(1-.10*off)*(best?1+.10*w1:1);
    X.save();X.translate(x-(1-Math.min(1,k))*900+(best?22*z:0),y+h/2);X.rotate((i%2?.012:-.012)+(1-Math.min(1,k))*-.12+(best?-.028*z:0));X.scale(s,s);X.globalAlpha=1-.45*off;X.shadowColor="#2a146055";X.shadowBlur=30;X.shadowOffsetY=14;X.fillStyle=best?"#c9ff5e":"#fff";box(-w/2,-h/2,w,h,28);X.fill();X.shadowColor="transparent";if(best){X.strokeStyle="#120a3c";X.lineWidth=7;X.stroke()}
    ball(b,-w/2+86,0,b==="ringed"?36:48,.12*Math.sin(t*2+i));X.fillStyle="#1a1040";X.font="52px P";X.textAlign="left";X.textBaseline="middle";X.fillText(name,-w/2+158,3);
    if(paid>-.02){const c=pop((paid+.02)/.35),v=p.price;X.save();X.translate(w/2-40,3);X.scale(c,c);X.fillStyle=best?"#120a3c":"#6a35e0";X.font=(best?82:66)+"px P";X.textAlign="right";X.fillText(v+" €",0,0);X.restore()}
    else for(let d=0;d<3;d++){X.fillStyle="#c9bdf5";X.beginPath();X.arc(w/2-120+d*30,3+8*Math.sin(t*9-d*.8),8,0,TAU);X.fill()}X.restore()});
})}

// 4. the ticks: the question lands, the answer stamps it
const TICKS=[["ÉTOILES","#1b1259"],["PLANÈTES","#3b1f8a"],["SILENCE","#12406b"]];
function ticks(t){const end=t-A.ticks[2].ok;card(t,"#dff7ff","#c7d2ff","#27c8ff",()=>A.ticks.forEach((q,i)=>{const T=t-q.at,k=pop((T+.12)/.5),ok=t-q.ok,s=pop((ok+.04)/.34),hit=ok>0?Math.exp(-ok*8):0,hop=end>.25?Math.max(0,Math.sin((end-.25-i*.07)*9))*Math.exp(-(end-.25)*2)*26*(end-.25>i*.07):0;if(k<=0)return;const w=336,h=430,x=room(t,A.ticks.map((e)=>e.at),i,378),y=348;
    X.save();X.translate(x,y+(1-Math.min(1,k))*-640-hop);X.rotate([-.035,.02,.04][i]+(1-Math.min(1,k))*.4+.012*Math.sin(t*2+i));X.scale(1-.05*hit+.0*k,1-.05*hit);X.shadowColor="#0a06304d";X.shadowBlur=34;X.shadowOffsetY=18;X.fillStyle="#fff";box(-w/2,-h/2,w,h,30);X.fill();X.shadowColor="transparent";
    X.save();box(-w/2+16,-h/2+16,w-32,h-132,20);X.clip();const g=X.createLinearGradient(0,-h/2,0,h/2);g.addColorStop(0,"#0a0730");g.addColorStop(1,TICKS[i][1]);X.fillStyle=g;X.fillRect(-w/2,-h/2,w,h);
    for(let j=0;j<22;j++){X.globalAlpha=.5+.5*Math.sin(t*4+j);X.fillStyle="#fff";X.beginPath();X.arc(-w/2+w*rnd(j+i*50),-h/2+300*rnd(j+70+i*9),1.2+1.6*rnd(j),0,TAU);X.fill()}X.globalAlpha=1;
    if(i===0)for(const [sx,sy,r,c] of [[0,-48,74,"#ffd98a"],[-88,-118,30,"#fff"],[46,-142,26,"#fff"],[94,18,28,"#ffd98a"],[-92,16,34,"#fff"]]){X.fillStyle=c;X.shadowColor=c;X.shadowBlur=26;star(sx,sy,r*(1+.08*Math.sin(t*5+sx)),.12*Math.sin(t*2+sy));X.shadowColor="transparent"}
    if(i===1){ball("ringed",0,-52,62,.05*Math.sin(t*2));ball("mars",-98,-136,24);ball("earth",100,24,28);ball("moon",34,-150,17)}
    if(i===2){X.shadowColor="#ffe6a8";X.shadowBlur=30;X.drawImage(SLEEP,-126,-146,200,200);X.shadowColor="transparent";[[34,-28,32],[66,-62,42],[104,-102,54]].forEach(([zx,zy,zs],j)=>{X.globalAlpha=.55+.45*Math.sin(t*3-j);X.fillStyle="#fff";X.font=zs+"px P";X.textAlign="center";X.textBaseline="middle";X.fillText("z",zx-4,zy+5*Math.sin(t*2+j))});X.globalAlpha=1}
    X.restore();X.fillStyle="#1a1040";X.textAlign="center";X.textBaseline="middle";X.font=Math.min(48,48*290/wide(TICKS[i][0],48))+"px P";X.fillText(TICKS[i][0],0,h/2-58);
    if(s>0){X.save();X.translate(w/2-34,-h/2+26);X.scale(s,s);X.rotate((1-Math.min(1,s))*-1);X.shadowColor="#0a063066";X.shadowBlur=18;X.shadowOffsetY=8;X.fillStyle="#1fc95b";X.beginPath();X.arc(0,0,58,0,TAU);X.fill();X.shadowColor="transparent";X.strokeStyle="#fff";X.lineWidth=8;X.stroke();X.lineWidth=15;X.lineCap=X.lineJoin="round";const a=cl((ok+.02)/.14);X.beginPath();X.moveTo(-25,2);X.lineTo(-25+18*Math.min(1,a*2),2+18*Math.min(1,a*2));if(a>.5)X.lineTo(-7+34*(a-.5)*2,20-40*(a-.5)*2);X.stroke();X.restore()}X.restore()}))}

// 5. the catalogue: where it can stand
function place(i,t,w,h){const g=X.createLinearGradient(0,0,0,h);g.addColorStop(0,["#1a1560","#0a1240","#231552"][i]);g.addColorStop(1,["#3a2a94","#2b3f7d","#4b2f8f"][i]);X.fillStyle=g;X.fillRect(0,0,w,h);const tw=(n,x0,y0,ww,hh)=>{for(let j=0;j<n;j++){X.globalAlpha=.55+.45*Math.sin(t*4+j*1.7);X.fillStyle=j%4?"#fff":"#ffd98a";star(x0+ww*rnd(j+i*31),y0+hh*rnd(j+77+i*7),3+7*rnd(j+12),j)}X.globalAlpha=1};
  if(i===0){X.fillStyle="#2c2390";X.beginPath();X.moveTo(0,0);X.lineTo(w,0);X.lineTo(w*.80,118);X.lineTo(w*.20,118);X.fill();X.fillStyle="#221a74";X.fillRect(w*.20,118,w*.60,h);X.save();X.globalCompositeOperation="lighter";const b=X.createLinearGradient(0,h*.6,0,0);b.addColorStop(0,"#ffd98a99");b.addColorStop(1,"#ffd98a22");X.fillStyle=b;X.beginPath();X.moveTo(w*.42,h*.60);X.lineTo(20,0);X.lineTo(w-20,0);X.lineTo(w*.58,h*.60);X.fill();X.restore();tw(24,24,4,w-48,108);X.fillStyle="#150d47";X.fillRect(0,h-44,w,44);shade(w/2,h-34,90,.7);lamp("moon",w/2,h-30,190,t)}
  if(i===1){tw(20,0,0,w,130);X.fillStyle="#0b1c3a";for(const [x,z] of [[18,170],[70,120],[w-20,180],[w-74,130]]){for(let j=0;j<3;j++){X.beginPath();X.moveTo(x,h-70-z+j*z*.26);X.lineTo(x-34-j*10,h-70-z*.62+j*z*.30);X.lineTo(x+34+j*10,h-70-z*.62+j*z*.30);X.fill()}X.fillRect(x-5,h-90,10,30)}X.fillStyle="#13294a";X.fillRect(0,h-64,w,64);
    const m=w/2,top=74,ft=h-40;X.fillStyle="#e8622c";X.beginPath();X.moveTo(m,top);X.lineTo(m+150,ft);X.lineTo(m-150,ft);X.fill();const q=X.createRadialGradient(m,ft-80,10,m,ft-80,170);q.addColorStop(0,"#fff0b8");q.addColorStop(1,"#ff9b45");X.fillStyle=q;X.beginPath();X.moveTo(m,top+44);X.lineTo(m+104,ft);X.lineTo(m-104,ft);X.fill();X.strokeStyle="#b8431a";X.lineWidth=5;X.beginPath();X.moveTo(m,top);X.lineTo(m,top+44);X.stroke();shade(m,ft-2,70,.5);lamp("saturn",m,ft-4,178,t)}
  if(i===2){X.fillStyle="#7a4a2e";box(-30,150,238,h,18);X.fill();X.fillStyle="#f4f1ff";box(24,214,150,70,24);X.fill();X.fillStyle="#ff5fa8";box(-30,262,250,h,24);X.fill();X.fillStyle="#ff8cc2";X.fillRect(-30,262,250,30);X.fillStyle="#5b3420";box(216,252,w-226,14,6);X.fill();X.fillRect(226,262,w-246,h);X.fillStyle="#3f2314";X.fillRect(236,284,w-266,34);const q=X.createRadialGradient(274,180,10,274,180,190);q.addColorStop(0,"#9fc6ff99");q.addColorStop(1,"#9fc6ff00");X.fillStyle=q;X.fillRect(0,0,w,h);tw(12,10,14,w-20,100);lamp("galaxy",276,254,160,t)}}
const SHOP=["PLAFOND","TENTE","LIT"];
function shop(t){card(t,"#ff8fb1","#ffd36b","#c8ff3d",()=>A.shop.forEach((at0,i)=>{const T=t-at0,k=pop((T+.13)/.46);if(k<=0)return;const w=352,h=360,q=Math.min(1,k),x=room(t,A.shop,i,400),y=290;X.save();X.translate(x+(1-q)*[-700,700,700][i],y+(1-q)*[120,-200,120][i]);X.rotate([-.05,.025,.05][i]+(1-q)*.5+.012*Math.sin(t*2.2+i*2));X.scale(.8+.2*k,.8+.2*k);
    X.shadowColor="#4a102e66";X.shadowBlur=30;X.shadowOffsetY=16;X.fillStyle="#fff34d";X.fillRect(-w/2-8,-h/2-8,w+16,h+16);X.shadowColor="transparent";X.beginPath();X.rect(-w/2,-h/2,w,h);X.clip();X.translate(-w/2,-h/2);place(i,t,w,h);X.restore();
    const n=pop((T-.0)/.4);if(n>0){X.save();X.translate(x,570);X.rotate(-.03+.01*Math.sin(t*3+i));X.scale(n,n);fat(SHOP[i],0,0,60);X.restore()}}))}

// 6. the last card: the code, the discount, the link
function last(t){const n=S.code.length,cx=W/2,cy=364;card(t,"#25d0e6","#3a62ff","#e8f0ff",()=>{const T=t-A.qr,k=pop((T+.05)/.6),beat=1+.02*Math.sin(t*6);
    X.save();X.translate(cx,90);X.scale(.7+.3*Math.min(1.1,k),.7+.3*Math.min(1.1,k));fat("LUNORBE",0,0,88);X.restore();
    ["moon","ringed","mars","earth","moon","ringed"].forEach((b,i)=>{const a=i*TAU/6+t*.9,r=198*Math.min(1,k),z=cl((k-.2)*2);if(z>0)ball(b,cx+r*Math.cos(a),cy+r*Math.sin(a),(b==="ringed"?20:27)*z,t)});
    X.save();X.translate(cx,cy);X.rotate((1-Math.min(1,k))*-2.6);X.scale(k*beat,k*beat);const z=236,m=(z-28)/n;X.shadowColor="#0a063066";X.shadowBlur=30;X.shadowOffsetY=12;X.fillStyle="#fff";box(-z/2,-z/2,z,z,16);X.fill();X.shadowColor="transparent";X.fillStyle="#120a3c";S.code.forEach((r,j)=>r.forEach((v,i)=>{if(v)X.fillRect(-z/2+14+i*m,-z/2+14+j*m,m+.35,m+.35)}));X.restore();
    const side=(at0,x,r,f)=>{const q=pop((t-at0+.08)/.45);if(q<=0)return;X.save();X.translate(x+(1-Math.min(1,q))*(x<cx?-420:420),cy);X.rotate(r+.02*Math.sin(t*3+x));X.scale(q,q);f();X.restore()},flash=(i)=>["#fff","#fff34d","#fff","#b9f0ff"][Math.floor(t*3+i)%4];
    side(A.code,224,-.06,()=>{fat("CODE",0,-46,72,"#fff");fat("ORBITE",0,40,80,flash(0))});side(A.off,1046,.06,()=>fat("-20 %",0,0,98,flash(2)));
    if(t>A.link-.06){const text="LIEN EN DESCRIPTION",size=66,sum=wide(text,size);let x=cx-sum/2;[...text].forEach((c,i)=>{const w=wide(c,size),q=pop((t-A.link+.06-i*.022)/.35);if(q>0&&c!==" "){X.save();X.translate(x+w/2,632+5*Math.sin(t*5-i*.5)+(1-Math.min(1,q))*90);X.scale(q,q);fat(c,0,0,size,"hsl("+((t*160-i*22)%360+360)%360+" 100% 72%)");X.restore()}x+=w})}},[cx,cy])}

const SCENES=[opening,choice,prices,ticks,shop,last];
function draw(t){let n=0;S.cuts.forEach((c,i)=>{if(t>=c-.10)n=i+1});const k=n?ease((t-CUT[n]+.10)/.20):1,go=(i,dy)=>{X.save();X.beginPath();X.rect(0,dy,W,H);X.clip();X.translate(0,dy);X.globalAlpha=1;SCENES[i](t);X.restore()};
  X.setTransform(1,0,0,1,0,0);X.filter="none";if(k<1)go(n-1,-k*H);go(n,(1-k)*H);const v=X.createRadialGradient(W/2,H/2,H*.6,W/2,H/2,H*1.15);v.addColorStop(0,"#0000");v.addColorStop(1,"#0a04305a");X.fillStyle=v;X.fillRect(0,0,W,H)}`;
const fonts = path.join(__dirname, "../../../assets/fonts");
draw(s, canvas(s, { P: `${fonts}/poppins/Poppins-ExtraBold.ttf` }, js), out, only);
