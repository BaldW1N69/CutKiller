// The title screen of an old video game, its words slammed in as they are said, over a burning ball that rises behind the hills.
// node titre.cjs title.json out [seconds,seconds...]   (Playwright, its browser installed; four moments a picture, thirty pictures a second)
// title.json: { "from": 9.95, "to": 13.95, "ball": { "picture": "2k_sun.jpg", "rise": 10.2, "big": 10.5, "bounce": 11.25 },
//   "words": [{ "text": "SUPER", "at": 12.06 }, { "text": "HOT", "at": 12.66 }, { "text": "HYDROGEN", "at": 13.0 }] }
// The first word leans, the second one burns, the last one is the title. Times are the seconds of the clip. Nothing is written that is not said.
const fs = require("node:fs");
const path = require("node:path");
const { canvas, draw, near } = require("./carte.cjs");
const [list, out, only] = process.argv.slice(2);
const s = JSON.parse(fs.readFileSync(list, "utf8"));
const font = (p) => path.join(__dirname, "../../../assets/fonts", p);
const js = `
let skin,dots,sky;const P=4;
function build(){
  const im=pic("ball");skin=own(256,128,(g)=>g.drawImage(im,0,0,256,128));
  dots=own(W,H,(g)=>{g.fillStyle="#0004";for(let y=0;y<H;y+=3)g.fillRect(0,y,W,1)});
  sky=own(W/P,H/P,(g,w,h)=>{const a=g.createLinearGradient(0,0,0,h);[[0,"#0b0524"],[.45,"#2a0b52"],[.75,"#6a1665"],[1,"#d8433f"]].forEach(([k,c])=>a.addColorStop(k,c));g.fillStyle=a;g.fillRect(0,0,w,h)});
}
const low=own(W/P,H/P,()=>{}),G=low.getContext("2d",{willReadFrequently:true});
const hill=(base,amp,seed,c,rim)=>{for(let x=0;x<W/P;x++){const y=Math.round(base+amp*(Math.sin(x*.021+seed)+.55*Math.sin(x*.047+seed*2.3)));G.fillStyle=c;G.fillRect(x,y,1,H);G.fillStyle=rim;G.fillRect(x,y,1,1)}};
const thick=(text,size,face,o)=>{ // letters with a side, two outlines, a metal face and a gleam going over it
  X.font=size+"px "+face;X.textAlign="center";X.textBaseline="alphabetic";X.lineJoin="round";
  X.lineWidth=size*.20;X.strokeStyle=o.out;for(let i=o.deep;i>=0;i-=2)X.strokeText(text,i*.25,i);
  X.fillStyle=o.side;X.strokeStyle=o.side;X.lineWidth=size*.10;for(let i=o.deep;i>=0;i-=1)X.strokeText(text,i*.25,i);
  X.strokeStyle=o.rim;X.lineWidth=size*.10;X.strokeText(text,0,0);X.strokeStyle=o.line;X.lineWidth=size*.035;X.strokeText(text,0,0);
  const a=X.createLinearGradient(0,-size*.72,0,0);o.face.forEach(([k,c])=>a.addColorStop(k,c));X.fillStyle=a;X.fillText(text,0,0);
  X.fillStyle="#ffffffaa";X.save();X.beginPath();X.rect(-size*3,-size*.72,size*6,size*.09);X.clip();X.fillText(text,0,0);X.restore()};
const CHROME=[[0,"#eafcff"],[.30,"#6fe0ff"],[.50,"#1f7dff"],[.53,"#0b2a9c"],[.60,"#2f9bff"],[1,"#e6fdff"]],FIRE=[[0,"#fff9c4"],[.45,"#ffd21f"],[.55,"#ff8a00"],[1,"#ff2a00"]],HOTRED=[[0,"#ffe0d0"],[.45,"#ff5a3c"],[.55,"#c40d2e"],[1,"#ff7d4d"]];
const star=(x,y,r,o)=>{X.save();X.globalCompositeOperation="lighter";X.globalAlpha=cl(o);X.fillStyle="#fff";[[r,r*.07],[r*.07,r]].forEach(([a,b])=>{X.beginPath();X.ellipse(x,y,a,b,0,0,7);X.fill()});const g=X.createRadialGradient(x,y,0,x,y,r*.5);g.addColorStop(0,"#fff");g.addColorStop(1,"#fff0");X.fillStyle=g;X.fillRect(x-r,y-r,2*r,2*r);X.restore()};
function draw(t){
  const T=t-S.from,B=S.ball,ws=S.words,last=ws[ws.length-1].at,hit=ws.reduce((a,w,i)=>a+(t>=w.at?Math.exp(-(t-w.at)*9)*(i===ws.length-1?1.5:.7):0),0)+(t>B.bounce?Math.exp(-(t-B.bounce)*8)*.5:0);
  const up=1-Math.pow(1-cl((t-B.rise)/.75),3),big=pop((t-B.big)/.6)*.32,sq=t>B.bounce?Math.exp(-(t-B.bounce)*6)*Math.cos((t-B.bounce)*24)*.12:0;
  const cx=W/2/P,cy=mix(230,88,up),R=(46+44*big/.32*.72)*(1+.03*hit);
  // the far things are drawn small, then blown up: big square dots
  G.imageSmoothingEnabled=false;G.globalAlpha=1;G.drawImage(sky,0,0);
  for(let i=0;i<90;i++){const b=.35+.65*Math.abs(Math.sin(T*2.2+i*1.7));G.globalAlpha=b*(1-.5*up);G.fillStyle=i%7?"#fff":"#ffd9a0";G.fillRect(Math.floor(rnd(i)*W/P),Math.floor(rnd(i+99)*H/P*.75),i%11?1:2,i%11?1:2)}
  G.globalAlpha=.16+.16*cl(hit)+.10*up;G.fillStyle="#ffb13d";for(let i=0;i<14;i++){const a=i*Math.PI/7+T*.28;G.beginPath();G.moveTo(cx,cy);G.lineTo(cx+400*Math.cos(a),cy+400*Math.sin(a));G.lineTo(cx+400*Math.cos(a+.22),cy+400*Math.sin(a+.22));G.fill()}
  G.globalAlpha=1;let g=G.createRadialGradient(cx,cy,R*.8,cx,cy,R*2.1);g.addColorStop(0,"#ffb02ecc");g.addColorStop(.4,"#ff5a1f66");g.addColorStop(1,"#ff2a0000");G.fillStyle=g;G.fillRect(0,0,W/P,H/P);
  G.save();G.translate(cx,cy);G.scale(1+sq,1-sq);for(let i=0;i<40;i++){const a=i*Math.PI/20,l=R*(1.05+.16*rnd(i+Math.floor(t*12)*41));G.fillStyle=i%2?"#ff7a1a":"#ffcf3a";G.beginPath();G.moveTo(R*.94*Math.cos(a-.09),R*.94*Math.sin(a-.09));G.lineTo(l*Math.cos(a),l*Math.sin(a));G.lineTo(R*.94*Math.cos(a+.09),R*.94*Math.sin(a+.09));G.fill()}
  G.beginPath();G.arc(0,0,R,0,7);G.clip();for(let y=-Math.ceil(R);y<R;y++){const w=Math.sqrt(Math.max(0,R*R-y*y)),v=64+Math.asin(y/R)*40,u=(T*9)%128;for(let k=0;k<12;k++){const a0=-Math.PI/2+k*Math.PI/12,a1=a0+Math.PI/12,x0=w*Math.sin(a0),x1=w*Math.sin(a1);G.drawImage(skin,u+k*10.6,v,10.6,1,x0,y,x1-x0+.6,1.2)}}
  g=G.createRadialGradient(-R*.3,-R*.35,R*.1,0,0,R);g.addColorStop(0,"#fff6b0aa");g.addColorStop(.6,"#ff9a1f22");g.addColorStop(1,"#c0160099");G.fillStyle=g;G.fillRect(-R,-R,2*R,2*R);G.restore();
  hill(142+4*(1-up),9,1+T*.05,"#3a0f45","#ff8a3d");hill(157,7,4+T*.10,"#210a30","#a02a5a");hill(170,5,8+T*.18,"#0e0518","#4a1648");
  X.setTransform(1,0,0,1,0,0);X.imageSmoothingEnabled=false;const kx=9*hit*Math.sin(t*88),ky=11*hit*Math.cos(t*73),zo=1+.018*T+.03*hit;X.fillStyle="#0b0524";X.fillRect(0,0,W,H);
  X.translate(W/2+kx,H/2+ky);X.scale(zo,zo);X.translate(-W/2,-H/2);X.drawImage(low,0,0,W,H);
  // embers going up
  for(let i=0;i<46;i++){const p=(rnd(i+5)+T*(.16+.2*rnd(i+7)))%1,x=rnd(i)*W+30*Math.sin(T*2+i),q=4*(1+Math.floor(rnd(i+3)*2));X.globalAlpha=up*(1-p)*.9;X.fillStyle=i%3?"#ffb03a":"#fff0a0";X.fillRect(Math.round(x/4)*4,Math.round((H*(1-p)*.95)/4)*4,q,q)}X.globalAlpha=1;
  ws.forEach((w,i)=>{const k=t-w.at,main=i===ws.length-1;
    if(k>=0&&k<.6){const q=k/.6,r=(main?760:380)*(1-Math.pow(1-q,3)),sx=main?W/2:i?882:408,sy=main?450:190;X.save();X.globalCompositeOperation="lighter";X.globalAlpha=1-q;X.strokeStyle="#fff3c0";X.lineWidth=16*(1-q);X.beginPath();for(let j=0;j<=72;j++){const a=j*Math.PI/36,v=r*(1+(j%2?.05:-.02)*(1+rnd(j)));X.lineTo(sx+v*Math.cos(a),sy+v*.62*Math.sin(a))}X.stroke();
      for(let j=0;j<(main?60:28);j++){const a=rnd(j+i*50)*6.28,v=(120+(main?760:420)*rnd(j+i*50+9))*(1-Math.exp(-4*k)),z=(1-q)*13;X.fillStyle=j%3?"#ffd24a":"#fff";X.fillRect(Math.round((sx+v*Math.cos(a))/4)*4,Math.round((sy+v*.7*Math.sin(a)+260*k*k)/4)*4,z,z)}X.restore()}});
  ws.forEach((w,i)=>{const k=t-w.at,main=i===ws.length-1;if(k<-.12)return;
    const c=cl((k+.12)/.12),z=k<0?mix(main?5:3.6,1,c*c):1+.10*Math.exp(-k*9)*Math.cos(k*34),o=cl((k+.12)/.05);X.globalAlpha=o;
    if(!main)at(i?890:400,i?272:262,z,(i?.07:-.13)+(k<0?(1-c)*(i?.6:-.6):0)+.012*Math.sin(T*3+i),()=>{
      if(i)[["#ff3d00",1],["#ff9a00",.72],["#ffe45c",.42]].forEach(([c,f])=>{X.fillStyle=c;for(let q=0;q<7;q++){const x=-104+q*37,h=f*(150+60*Math.sin(t*13+q*2.1)+36*Math.sin(t*23+q*4.7))*(1-.35*Math.abs(q-3)/3),l=30*Math.sin(t*9+q*1.3),b=34*f;X.beginPath();X.moveTo(x-b,-70);X.bezierCurveTo(x-b*1.2,-130,x+l*.4-b*.2,-140-h*.3,x+l,-140-h);X.bezierCurveTo(x+l*.4+b*.6,-140-h*.3,x+b*1.2,-130,x+b,-70);X.fill()}});
      X.transform(1,0,-.20,1,0,0);thick(w.text,i?226:204,"F",{deep:20,out:"#1b0636",side:i?"#8f1500":"#5b0820",rim:"#fff",line:"#1b0636",face:i?FIRE:HOTRED})});
    else{const n=w.text.length,size=Math.min(258,1500/n*1.32);X.font=size+"px F";const ls=[...w.text].map((c)=>X.measureText(c).width+size*.045),sum=ls.reduce((a,b)=>a+b,0);let x=-sum/2;const pl=ls.map((l)=>{const m=x+l/2;x+=l;return m});
      [0,1].forEach((pass)=>[...w.text].forEach((c,j)=>{const u=pl[j]/(sum/2),kj=Math.max(0,k-.02*Math.abs(j-(n-1)/2)),y=580-34*(1-u*u),hop=k>0?-14*Math.exp(-kj*7)*Math.sin(kj*26):0;
        at(W/2+pl[j]*z,y+hop+3*Math.sin(T*3+j*.6),z,u*.075,()=>{X.scale(1,1+.16*u*u);if(!pass){X.font=size+"px F";X.textAlign="center";X.lineJoin="round";X.lineWidth=size*.24;X.strokeStyle="#ffffff";X.shadowColor="#35b8ff";X.shadowBlur=30;X.strokeText(c,0,0);X.shadowBlur=0;X.strokeStyle="#160433";X.lineWidth=size*.21;for(let d=0;d<34;d+=3)X.strokeText(c,d*.2,d)}
          else thick(c,size,"F",{deep:26,out:"#16043300",side:"#0a1a6b",rim:"#fff",line:"#07104a",face:CHROME})})}));
      // the gleam
      const s0=(k-.35)/.7;if(s0>0&&s0<1){X.save();X.globalCompositeOperation="overlay";X.globalAlpha=.9;const gx=mix(120,W-120,s0),a=X.createLinearGradient(gx-70,0,gx+70,30);a.addColorStop(0,"#fff0");a.addColorStop(.5,"#fff");a.addColorStop(1,"#fff0");X.fillStyle=a;X.fillRect(gx-90,380,180,230);X.restore()}}
    X.globalAlpha=1;});
  ws.forEach((w,i)=>{const k=t-w.at;[[.12,-130,-70],[.5,140,-120]].forEach(([d,dx,dy],j)=>{const q=k-d-i*.05;if(q>0&&q<.4){const m=i===ws.length-1;star((m?W/2:i?882:408)+dx*(m?3:1),(m?430:190)+dy*(m?.5:.8),90,Math.sin(q/.4*3.14)*1.1)}})});
  X.setTransform(1,0,0,1,0,0);if(t>=last){X.fillStyle="rgba(255,250,225,"+Math.exp(-(t-last)*15)*.85+")";X.fillRect(0,0,W,H)}
  X.drawImage(dots,0,0);const v=X.createRadialGradient(W/2,H/2,H*.5,W/2,H/2,H*1.05);v.addColorStop(0,"#0000");v.addColorStop(1,"#0008");X.fillStyle=v;X.fillRect(0,0,W,H);
  const inn=1-cl(T/.16);if(inn){X.fillStyle="rgba(0,0,0,"+inn+")";X.fillRect(0,0,W,H)}
}`;
s.pictures = { ball: near(list)(s.ball.picture) };
draw(s, canvas(s, { F: font("bebas-neue/BebasNeue-Regular.ttf") }, js), out, only);
