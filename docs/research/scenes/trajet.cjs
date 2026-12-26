// The travel map of an old fighting game: a small car leaves home, follows a dotted road from world to world, and the years roll by until it arrives.
// node trajet.cjs map.json out [seconds,seconds...]   (Playwright, its browser installed; square dots, fifteen pictures a second, as then)
// map.json: { "from": 9.5, "to": 15.9, "start": 10.6, "arrive": 14.9, "worlds": [{ "picture": "earth.jpg", "x": 40, "y": 128, "r": 21 }, ..., { ..., "name": "PLUTO", "at": 11.6 }],
//   "car": 10.6, "count": { "to": 6000, "unit": "YEARS", "from": 13.3, "at": 14.3, "by": 200 } }
// Places are in dots of a picture of 320 by 180. A world is named only when the voice names it (`at`). Times are the seconds of the clip.
const fs = require("node:fs");
const path = require("node:path");
const { canvas, draw, near } = require("./carte.cjs");
const [list, out, only] = process.argv.slice(2);
const s = { moments: 1, ...JSON.parse(fs.readFileSync(list, "utf8")) };
s.pictures = Object.fromEntries(s.worlds.map((v, i) => [`w${i}`, near(list)(v.picture)]));
const js = `
const Q=4,w=W/Q,h=H/Q,L=own(w,h,()=>{}),G=L.getContext("2d");let skins,road=[],len=0;
const CAR=["......rrrrrr......",".....rwwrwwwr.....","....rwwwrwwwwr....",".rrrrrrrrrrrrrrrr.","ryyrrrrrrrrrrrrrrw","rrrrddrrrrrrddrrrr",".rrdggdrrrrdggdrr.","....dd......dd...."],INK={r:"#ff3b30",w:"#bfeaff",y:"#ffe14a",d:"#15151f",g:"#8d8da0"};
function build(){skins=S.worlds.map((o,i)=>own(64,32,(g)=>g.drawImage(pic("w"+i),0,0,64,32)));
  const P=S.worlds.map((o)=>o.side?[o.x-o.r-4,o.y]:[o.x,o.y-(o.r+4)*(o.under?-1:1)]);   // the road goes round the worlds, never through them
  for(let i=0;i<P.length-1;i++){const [a,b]=[P[i],P[i+1]],c=[P[i-1]||a,P[i+2]||b],T=(p,q)=>[(q[0]-p[0])/6,(q[1]-p[1])/6],u=T(c[0],b),v=T(a,c[1]);for(let k=0;k<60;k++){const t=k/60,m=1-t,f=(j)=>m*m*m*a[j]+3*m*m*t*(a[j]+u[j])+3*m*t*t*(b[j]-v[j])+t*t*t*b[j];road.push([f(0),f(1)])}}road.push(P[P.length-1]);
  // every dot of the road keeps clear of every world
  road=road.map(([x,y])=>{S.worlds.forEach((o)=>{const dx=x-o.x,dy=y-o.y,d=Math.hypot(dx,dy)||1,m=o.r*(o.ring?1.25:1)+4;if(d<m){x=o.x+dx/d*m;y=o.y+dy/d*m}});return[x,y]});
  let q=0;road=road.map((p,i)=>{if(i)q+=Math.hypot(p[0]-road[i-1][0],p[1]-road[i-1][1]);return[...p,q]});len=q}
const on=(d)=>{let i=road.findIndex((p)=>p[2]>=d);if(i<1)i=1;const a=road[i-1],b=road[i],k=(d-a[2])/((b[2]-a[2])||1);return[mix(a[0],b[0],k),mix(a[1],b[1],k),b[0]-a[0]]};
// where the car drives: beside the road, its whole body clear of every world
const clear=(x,y,z)=>{for(let n=0;n<14;n++)S.worlds.forEach((o)=>{const a=9*z+2,b=4*z+3,ox=Math.max(x-a,Math.min(o.x,x+a)),oy=Math.max(y-b,Math.min(o.y,y+b)),q=Math.hypot((ox-o.x)/(o.ring?1.8:1),oy-o.y),m=o.r+2;if(q<m){const dx=x-o.x,dy=y-o.y||-1,l=Math.hypot(dx,dy)||1;x+=dx/l*(m-q+.5);y+=dy/l*(m-q+.5)}});return[x,y]};
const globe=(i,x,y,r,T)=>{G.save();G.beginPath();for(let v=-r;v<=r;v++){const q=Math.round(Math.sqrt(r*r-v*v+r*.8));G.rect(Math.round(x-q),Math.round(y+v),q*2,1)}G.clip();const u0=(Math.floor(T*8)*1)%64;for(let v=-Math.ceil(r);v<=r;v++)for(let k=-Math.ceil(r)-1;k<=r+1;k++){const lo=Math.asin(Math.max(-1,Math.min(1,k/Math.max(1,Math.sqrt(Math.max(1,r*r-v*v)))))),la=Math.asin(Math.max(-1,Math.min(1,v/r)));G.drawImage(skins[i],Math.floor(((u0+(lo/6.283)*64+64)%64)),Math.floor((la/3.1416+.5)*31),1,1,Math.round(x+k),Math.round(y+v),1,1)}
  G.fillStyle="#02042a66";for(let v=-Math.ceil(r);v<=r;v++)for(let k=-Math.ceil(r);k<=r;k++)if(k+v>r*.55&&((k+v>r*.95)||(k+v&1)===0))G.fillRect(Math.round(x+k),Math.round(y+v),1,1);G.fillStyle="#ffffff44";G.fillRect(Math.round(x-r*.55),Math.round(y-r*.55),Math.max(1,Math.round(r*.35)),Math.max(1,Math.round(r*.2)));G.restore()};
const text=(t,x,y,size,c,c2,al="center")=>{G.font=size+"px F";G.textAlign=al;G.textBaseline="middle";G.lineJoin="round";G.fillStyle="#12031f";for(let d=3;d>0;d--)G.fillText(t,x+d*.5,y+d);G.strokeStyle="#12031f";G.lineWidth=4;G.strokeText(t,x,y);const g=G.createLinearGradient(0,y-size*.4,0,y+size*.4);g.addColorStop(0,c);g.addColorStop(.5,c2);g.addColorStop(.52,"#fff");g.addColorStop(.6,c);g.addColorStop(1,c2);G.fillStyle=g;G.fillText(t,x,y)};
function draw(t0){
  const t=Math.floor((t0+1e-4)*15)/15,T=t-S.from,N=S.count,go=cl((t-S.start)/(S.arrive-S.start)),d=len*(go<.5?2*go*go*.8+go*.2:1-(1-go)*(1-go)*1.6-(1-go)*.2),[cx,cy,dir]=on(Math.max(.01,d)),land=t>N.at?Math.exp(-(t-N.at)*7):0,there=t-S.arrive;
  G.setTransform(1,0,0,1,0,0);G.imageSmoothingEnabled=false;
  for(let y=0;y<h;y+=6){const k=y/h;G.fillStyle="rgb("+Math.round(4+16*k)+","+Math.round(6+20*k)+","+Math.round(44+82*k)+")";G.fillRect(0,y,w,6)}
  for(let i=0;i<120;i++){const b=(Math.floor(T*5)+i)%7,x=Math.floor(rnd(i)*w),y=Math.floor(rnd(i+300)*h);G.fillStyle=i%5?"#c9d6ff":"#ffe6a0";if(b)G.fillRect(x,y,1,1);if(i%17===0&&b>3){G.fillRect(x-1,y,3,1);G.fillRect(x,y-1,1,3)}}
  // the road: dots ahead, a bright line behind the car
  road.forEach((p,i)=>{if(i%7===0){const past=p[2]<=d&&t>=S.start;G.fillStyle="#12031f";G.fillRect(Math.round(p[0])-1,Math.round(p[1])-1+1,3,3);G.fillStyle=past?(Math.floor(T*8+i/7)%2?"#fff":"#ffd21f"):"#5d74d8";G.fillRect(Math.round(p[0])-1,Math.round(p[1])-1,past?3:2,past?3:2)}});
  S.worlds.forEach((o,i)=>{const p=pop((T-.05-i*.05)/.5),r=Math.max(1,o.r*p),y=o.y+Math.round(Math.sin(T*2+i*1.3));if(o.ring){G.strokeStyle="#e8cf9a";G.lineWidth=2;G.beginPath();G.ellipse(o.x,y,r*1.75,r*.45,-.25,3.14,6.28);G.stroke()}globe(i,o.x,y,r,T);if(o.ring){G.strokeStyle="#fff0c4";G.lineWidth=2;G.beginPath();G.ellipse(o.x,y,r*1.75,r*.45,-.25,0,3.14);G.stroke()}
    if(o.name&&t>=o.at-.03){const k=t-o.at,q=Math.floor(T*7)%2,z=o.r+6+(k<.25?Math.round(14*(1-k/.25)):q);G.fillStyle=q?"#ff3b30":"#ffe14a";[[-1,-1],[1,-1],[-1,1],[1,1]].forEach(([a,b])=>{G.fillRect(o.x+a*z-(a>0?5:0),y+b*z,6,2);G.fillRect(o.x+a*z,y+b*z-(b>0?4:0),2,6)});const n=pop(k/.4);if(n>.1)text(o.name,o.x,o.y+(o.low?-1:1)*(o.r+20),Math.round(22*Math.min(1.15,n)),"#ffe14a","#ff7a1a")}});
  // the car, its smoke
  const up=pop((t-S.car+.05)/.4);if(t>=S.car-.05){const flip=dir<0,bob=go>0&&go<1?Math.floor(T*12)%2:0,z=S.size??1.5,[ax,ay]=clear(cx,cy-(S.worlds[S.worlds.length-1].side&&go>.97?0:3*z),z),px=Math.round(ax),py=Math.round(ay-(1-Math.min(1,up))*60-bob-(there>0&&there<.6?Math.abs(Math.sin(there*10.4))*12:0));
    if(go>0&&go<1)for(let i=0;i<5;i++){const k=((T*3+i/5)%1);G.fillStyle=k>.5?"#8fa0e0":"#fff";const b=Math.round(2+4*k);G.fillRect(px+(flip?1:-1)*Math.round(14*z*.7+16*k)-b/2,py+Math.round(5*z-6*k),b,b)}
    CAR.forEach((r,j)=>[...r].forEach((c,i)=>{if(INK[c]){G.fillStyle=INK[c];const a=flip?i:17-i,x0=Math.round(px+(a-9)*z);G.fillRect(x0,Math.round(py+(j-4)*z),Math.ceil(z),Math.ceil(z))}}))}
  // the years
  if(t>=N.from){const k=ease((t-N.from)/(N.at-N.from)),v=t>=N.at?N.to:Math.floor(N.to*k/7)*7,p=pop((t-N.from+.05)/.4),q=1+.22*land;G.save();G.translate(w/2,N.y??152);G.scale(Math.min(1.1,p)*q,Math.min(1.1,p)*q);const a=String(v).replace(/(\\d)(\\d{3})$/,"$1,$2"),un=t>=N.said;text(a+(un?" "+N.unit:""),0,0,36,t>=N.at&&Math.floor(T*8)%2?"#fff":"#7ef0ff","#2a7bff");G.restore()}
  if(there>0&&there<1.0)for(let i=0;i<34;i++){const e=S.worlds[S.worlds.length-1],a=rnd(i)*6.28,v=(26+70*rnd(i+60))*(1-Math.exp(-3*there));G.fillStyle=["#ffe14a","#ff3b30","#7ef0ff","#fff"][i%4];if(there<.7||i%2)G.fillRect(Math.round(e.x+v*Math.cos(a)),Math.round(e.y+v*Math.sin(a)*.8+40*there*there),2,2)}
  X.setTransform(1,0,0,1,0,0);X.imageSmoothingEnabled=false;const sh=Math.round(2*land)*Q*(Math.floor(t*15)%2?1:-1);X.fillStyle="#03062e";X.fillRect(0,0,W,H);X.drawImage(L,0,sh,W,H);
  const open=1-cl(T/.35);if(open){X.fillStyle="#000";for(let y=0;y<9;y++)for(let x=0;x<16;x++){const b=cl(open*2-(x+y)/24)*82;X.fillRect(x*80+40-b/2,y*80+40-b/2,b,b)}}
  X.fillStyle="#00000038";for(let y=0;y<H;y+=4)X.fillRect(0,y+3,W,1);const v=X.createRadialGradient(W/2,H/2,H*.6,W/2,H/2,H*1.1);v.addColorStop(0,"#0000");v.addColorStop(1,"#0008");X.fillStyle=v;X.fillRect(0,0,W,H);
}`;
draw(
  s,
  canvas(s, { F: path.join(__dirname, "../../../assets/fonts/bebas-neue/BebasNeue-Regular.ttf") }, js),
  out,
  only,
);
