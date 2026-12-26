// A home page of the year 2000: it loads strip by strip, the question types itself in the search box as it is asked, and the answer comes as a pile of windows.
// node site.cjs site.json out [seconds,seconds...]   (Playwright, its browser installed; fifteen pictures a second, square dots, as then)
// site.json: { "from": 71.3, "to": 75.85, "title": "SPACE", "banner": "WHERE DOES SPACE BEGIN?", "ball": "earth.jpg",
//   "typed": [["where", 72.39], [" does", 72.56], [" space", 72.83], [" begin?", 73.11]], "click": 73.85,
//   "answer": [["IT DEPENDS", 74.3], ["ON YOUR", 74.54], ["POINT OF VIEW", 74.76]], "person": { "folder": "person", "from": 72.6333, "in": 72.7 } }
// `person`: the pictures of `person.py`, thirty a second, `from` their first second; they jump in at `in`. Nothing is written that is not said.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { canvas, draw, near } = require("./carte.cjs");
const [list, out, only] = process.argv.slice(2);
const s = { moments: 1, ...JSON.parse(fs.readFileSync(list, "utf8")) };
s.pictures = { ball: near(list)(s.ball) };
// the person, made small: the page keeps every picture in hand
const small = fs.mkdtempSync(path.join(os.tmpdir(), "site-"));
execFileSync("ffmpeg", [
  "-v",
  "error",
  "-i",
  `${near(list)(s.person.folder)}/%04d.png`,
  "-vf",
  "scale=-2:310:flags=area",
  `${small}/%04d.png`,
]);
s.person.count = fs.readdirSync(small).length;
for (let i = 0; i < s.person.count; i++)
  s.pictures[`w${i}`] = path.join(small, `${String(i + 1).padStart(4, "0")}.png`);
const js = `
const Q=2,w=W/Q,h=H/Q,L=own(w,h,()=>{}),G=L.getContext("2d");const who=[];
const box=(x,y,a,b,c="#c6c3bd",up=1)=>{G.fillStyle=c;G.fillRect(x,y,a,b);G.fillStyle=up?"#fff":"#55534f";G.fillRect(x,y,a,1);G.fillRect(x,y,1,b);G.fillStyle=up?"#3b3a37":"#fff";G.fillRect(x,y+b-1,a,1);G.fillRect(x+a-1,y,1,b)};
const word=(t,x,y,size,c,al="left",f="U")=>{G.font=size+"px "+f;G.textAlign=al;G.textBaseline="middle";G.fillStyle=c;G.fillText(t,x,y)};
const HUE=(k)=>"hsl("+Math.floor(k*12)*30+" 100% 58%)";
const wave=(t,x,y,size,T,amp)=>{G.font=size+"px B";G.textAlign="center";G.textBaseline="middle";const ws=[...t].map((c)=>G.measureText(c).width),sum=ws.reduce((a,b)=>a+b,0);let q=x-sum/2;[...t].forEach((c,i)=>{const m=q+ws[i]/2;q+=ws[i];const yy=Math.round(y+amp*Math.sin(T*5+i*.8));for(let d=5;d>0;d--){G.fillStyle="#1c0a6e";G.fillText(c,m+d,yy+d)}G.lineWidth=3;G.strokeStyle="#fff";G.strokeText(c,m,yy);const g=G.createLinearGradient(0,yy-size/2,0,yy+size/2);g.addColorStop(0,HUE((T*.9+i*.11)%1));g.addColorStop(1,HUE((T*.9+i*.11+.35)%1));G.fillStyle=g;G.fillText(c,m,yy)})};
const spark=(x,y,r,c)=>{G.fillStyle=c;for(let i=-r;i<=r;i++){G.fillRect(x+i,y,1,1);G.fillRect(x,y+i,1,1)}if(r>2)G.fillRect(x-1,y-1,3,3)};
const globe=(x,y,r,T)=>{G.save();G.beginPath();G.arc(x,y,r,0,7);G.clip();const im=pic("ball"),iw=im.naturalWidth,ih=im.naturalHeight,turn=Math.floor(T*10)/10*.22;for(let k=0;k<24;k++){const a=-Math.PI/2+k*Math.PI/24,b=a+Math.PI/24,x0=r*Math.sin(a),x1=r*Math.sin(b),u=((turn+k/48)%1)*iw;G.drawImage(im,Math.min(u,iw-iw/48),ih*.04,iw/48,ih*.92,x+x0,y-r,x1-x0+.8,2*r)}const g=G.createRadialGradient(x-r*.4,y-r*.4,r*.1,x,y,r*1.05);g.addColorStop(0,"#ffffff55");g.addColorStop(.5,"#0000");g.addColorStop(1,"#000c");G.fillStyle=g;G.fillRect(x-r,y-r,2*r,2*r);G.restore()};
const bar=(x,y,a,c0="#0a246a",c1="#a6caf0")=>{const g=G.createLinearGradient(x,0,x+a,0);g.addColorStop(0,c0);g.addColorStop(1,c1);G.fillStyle=g;G.fillRect(x,y,a,13);[0,1,2].forEach((i)=>{const bx=x+a-13-i*12-(i?2:0);box(bx,y+2,10,9);G.fillStyle="#000";if(!i){for(let k=0;k<4;k++){G.fillRect(bx+3+k,y+4+k,1,1);G.fillRect(bx+6-k,y+4+k,1,1)}}else if(i===1){G.fillRect(bx+2,y+4,6,1);G.fillRect(bx+2,y+8,6,1);G.fillRect(bx+2,y+4,1,5);G.fillRect(bx+7,y+4,1,5)}else G.fillRect(bx+3,y+8,4,1)})};
const HAND=["..X.........",".X.X........",".X.X........",".X.X........",".X.XXX......",".X.X.XXX....",".X.X.X.XX...","XX.X.X.X.X..","X........X..","X........X..","X........X..",".X......X...",".XXXXXXXX..."];
const pointer=(x,y,wait,T)=>{if(wait){G.fillStyle="#000";G.fillRect(x-6,y-9,13,18);G.fillStyle="#fff";for(let i=0;i<8;i++){const q=i<4?5-i:i-3;G.fillRect(x-q,y-8+i*2+(i>3?1:0),q*2+1,2)}G.fillStyle="#caa24a";const f=Math.floor(T*5)%4;G.fillRect(x-2,y-6+f,5,4-f);G.fillRect(x-1-f,y+7-f,3+f*2,f+1);return}HAND.forEach((r,j)=>{const a=r.indexOf("X"),b=r.lastIndexOf("X");if(a>=0){G.fillStyle="#fff";G.fillRect(x+a-2,y+j,b-a+1,1)}[...r].forEach((c,i)=>{if(c==="X"){G.fillStyle="#000";G.fillRect(x+i-2,y+j,1,1)}})})};
function build(){for(let i=0;i<S.person.count;i++)who.push(pic("w"+i));document.fonts.load("40px B");document.fonts.load("40px U")}
function draw(t0){
  const t=Math.floor((t0+1e-4)*15)/15,T=t-S.from,last=S.answer[S.answer.length-1][1];G.imageSmoothingEnabled=false;G.setTransform(1,0,0,1,0,0);
  G.fillStyle="#fff";G.fillRect(0,0,w,h);
  // the page, that comes down strip by strip
  const seen=Math.floor(cl((T+.05)/.75)*9)/9*h;G.save();G.beginPath();G.rect(0,0,w,seen);G.clip();
  G.fillStyle="#04042e";G.fillRect(0,0,w,h);for(let i=0;i<150;i++){const b=Math.floor(T*4+i)%5;spark(Math.floor(rnd(i)*w),Math.floor(rnd(i+200)*h),i%9?0:b?1:3,["#fff","#8ab4ff","#ffe98a"][i%3])}
  // two columns of bars that light up in turn
  for(let i=0;i<14;i++){[4,w-14].forEach((x)=>{G.fillStyle=HUE((i/14+T*.7)%1);G.fillRect(x,18+i*24,10,18)})}
  G.fillStyle="#000080";G.fillRect(0,0,w,15);G.fillStyle="#ffde00";G.fillRect(0,15,w,1);
  const bn=S.banner+"   ***   ";G.font="11px B";const bw=G.measureText(bn).width;for(let x=-((T*110)%bw);x<w;x+=bw)word(bn,Math.round(x),8,11,"#ffe14a","left","B");
  wave(S.title,236,50,50,T,4);globe(56,52,25,T);globe(416,52,25,T+3);
  // the divider: a rainbow that runs
  for(let x=20;x<452;x+=6){G.fillStyle=HUE(((x/432)-T*.8+9)%1);G.fillRect(x,85,6,4)}
  // the search window
  const X0=34,Y0=100,A=404;box(X0,Y0,A,112);bar(X0+3,Y0+3,A-6);word(S.title,X0+9,Y0+10,10,"#fff");G.save();box(X0+12,Y0+30,A-24,30,"#fff",0);
  let typed="";S.typed.forEach(([x,a],i)=>{const e=S.typed[i+1]?S.typed[i+1][1]:a+.34,k=cl((t-a)/Math.min(.3,e-a));typed+=x.slice(0,Math.ceil(x.length*k-1e-6))});
  word(typed,X0+20,Y0+46,21,"#000");G.font="21px U";const cx=X0+21+G.measureText(typed).width;if(Math.floor(t*4)%2||typed&&t<S.click-.4)G.fillRect(cx,Y0+36,2,19);G.restore();
  const press=t>=S.click&&t<S.click+.14;box(X0+A/2-46,Y0+72,92,28,"#c6c3bd",!press);const o=press?1:0;G.strokeStyle="#0a246a";G.lineWidth=3;G.beginPath();G.arc(X0+A/2-4+o,Y0+84+o,6,0,7);G.moveTo(X0+A/2+1+o,Y0+89+o);G.lineTo(X0+A/2+8+o,Y0+95+o);G.stroke();
  // below: pictures of the time
  [[34,228],[172,228],[310,228]].forEach(([x,y],i)=>{box(x,y,128,86,"#c6c3bd");box(x+4,y+4,120,78,"#000",0);G.save();G.beginPath();G.rect(x+5,y+5,118,76);G.clip();
    if(i===0){for(let k=0;k<46;k++){const q=(rnd(k)+T*.55)%1,a=rnd(k+70)*6.28;spark(Math.round(x+64+q*q*90*Math.cos(a)),Math.round(y+43+q*q*70*Math.sin(a)),q>.75?1:0,"#fff")}}
    if(i===1){globe(x+64,y+43,30,T*2);G.strokeStyle=HUE((T*.6)%1);G.lineWidth=3;G.beginPath();G.ellipse(x+64,y+43,50,11,-.3,.2,2.94);G.stroke()}
    if(i===2){const rx=x+20+((T*46)%130),ry=y+62-((T*30)%84);G.fillStyle="#7e1fd1";G.fillRect(x+5,y+5,118,76);for(let k=0;k<20;k++)spark(Math.floor(x+5+rnd(k+9)*118),Math.floor(y+5+rnd(k+40)*76),Math.floor(T*4+k)%4?0:1,"#fff");G.save();G.translate(rx,ry);G.rotate(.99);G.fillStyle="#fff";G.beginPath();G.ellipse(0,0,8,19,0,0,7);G.fill();G.fillStyle="#e8322a";G.beginPath();G.moveTo(-7,-9);G.lineTo(0,-22);G.lineTo(7,-9);G.fill();G.fillRect(-12,8,5,12);G.fillRect(7,8,5,12);G.fillStyle="#3aa7ff";G.beginPath();G.arc(0,-3,4,0,7);G.fill();G.fillStyle=Math.floor(T*12)%2?"#ffb300":"#ff5a00";G.beginPath();G.moveTo(-5,19);G.lineTo(0,34);G.lineTo(5,19);G.fill();G.restore()}G.restore()});
  G.restore();
  // the windows of the answer: each word opens a run of them
  S.answer.forEach(([x,a],n)=>{const many=n===S.answer.length-1?5:3;for(let i=0;i<many;i++){const k=t-a-i*.045;if(k<0)continue;const hug=n===2,bw=hug?272:232,bh=hug?76:62,bx=[30,104,18][n]+i*(hug?7:10),by=[88,158,238][n]+i*(hug?4:8),on=i===many-1;box(bx,by,bw,bh);bar(bx+3,by+3,bw-6,on?"#a00000":"#808080",on?"#ff9a5a":"#c8c8c8");
    const ix=bx+26,iy=by+bh/2+8;G.fillStyle="#d40000";G.beginPath();G.arc(ix,iy,14,0,7);G.fill();G.strokeStyle="#fff";G.lineWidth=4;G.beginPath();G.moveTo(ix-6,iy-6);G.lineTo(ix+6,iy+6);G.moveTo(ix+6,iy-6);G.lineTo(ix-6,iy+6);G.stroke();word(x,bx+48,by+bh/2+9,hug?28:27,"#000")}});
  // the hand of the mouse
  const mv=ease((t-S.click+.42)/.36),mx=Math.round(mix(cx+30,X0+A/2+14,mv)),my=Math.round(mix(Y0+66,Y0+88,mv)),wait=t>=S.click+.14&&t<S.answer[0][1];if(T>.8&&t<S.answer[0][1])pointer(mx,my,wait,T);
  X.setTransform(1,0,0,1,0,0);X.imageSmoothingEnabled=false;const kick=S.answer.reduce((v,[,a])=>v+(t>=a?Math.exp(-(t-a)*14):0),0);X.fillStyle="#000";X.fillRect(0,0,W,H);X.drawImage(L,Math.round(4*kick)*Q*(Math.floor(t*15)%2?1:-1),0,W,H);
  // they jump in from below, cut out by hand: a white edge, square dots like the rest
  const P=S.person;if(t>=P.in){const im=who[Math.max(0,Math.min(who.length-1,Math.round((t-P.from)*30)))],up=1-Math.pow(1-cl((t-P.in+.03)/.3),3),ph=P.tall??545,pw=ph*im.naturalWidth/im.naturalHeight;P.lay=P.lay||own(Math.round(pw/Q),ph/Q,()=>{});const g=P.lay.getContext("2d");g.globalCompositeOperation="source-over";g.clearRect(0,0,pw,ph);g.imageSmoothingEnabled=true;g.imageSmoothingQuality="high";g.drawImage(im,0,0,pw/Q,ph/Q);
    P.edge=P.edge||own(Math.round(pw/Q),ph/Q,()=>{});const e=P.edge.getContext("2d");e.globalCompositeOperation="source-over";e.clearRect(0,0,pw,ph);for(let i=0;i<16;i++)e.drawImage(P.lay,3*Math.cos(i*.3927),3*Math.sin(i*.3927));e.globalCompositeOperation="source-in";e.fillStyle="#fff";e.fillRect(0,0,pw,ph);
    const x=Math.round(((P.x??1062)-pw/2)/Q)*Q,y=Math.round((H-ph+4+(1-up)*(ph+20))/Q)*Q;X.save();X.shadowColor="#000a";X.shadowOffsetX=10;X.shadowOffsetY=8;X.drawImage(P.edge,x,y,pw,ph);X.restore();X.drawImage(P.lay,x,y,pw,ph)}
  X.fillStyle="#0000002b";for(let y=0;y<H;y+=4)X.fillRect(0,y,W,1);
}`;
const fonts = {
  T: "ibm-plex-sans/IBMPlexSans-Medium.ttf",
  U: "ibm-plex-sans/IBMPlexSans-Medium.ttf",
  B: "poppins/Poppins-ExtraBold.ttf",
};
draw(
  s,
  canvas(
    s,
    Object.fromEntries(
      Object.entries(fonts).map(([k, v]) => [k, path.join(__dirname, "../../../assets/fonts", v)]),
    ),
    js,
  ),
  out,
  only,
).finally(() => fs.rmSync(small, { recursive: true }));
