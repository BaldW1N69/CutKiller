// A giant number beside the thing it measures: the thing comes on its name, the number runs up as it is said, an arrow measures it.
// node chiffre.cjs screen.json out [seconds,seconds...]   (see `carte.cjs`; out/s00000.jpg... at 120 pictures a second)
// screen.json: { "font", "from", "to", "colours": { "back", "card", "deep", "glow", "leak", "flash": [a, b] }, "name": { "text": "MILKY WAY", "at": 36.42 },
//   "picture": "galaxy.jpg", "turns": true, "number": { "from": 0, "to": 100000, "at": 37.9, "said": 39.2, "separator": "," },
//   "unit": { "text": "LIGHT-YEARS", "at": 39.34 }, "measure": 39.82 }
// `turns`: a picture on black, seen from the side, that turns on itself; left out, a cut-out picture.
const fs = require("node:fs");
const { page, draw, near, image } = require("./carte.cjs");
const [list, out, only] = process.argv.slice(2);
const s = JSON.parse(fs.readFileSync(list, "utf8"));
const at = near(list);
const given = { ...s, picture: image(at(s.picture)), pattern: s.pattern && image(at(s.pattern)) };
const css = `.disc{width:900px;height:900px;border-radius:50%;background-size:cover;-webkit-mask:radial-gradient(closest-side,#000 62%,transparent 98%);mix-blend-mode:screen}
.star{position:absolute;border-radius:50%;background:#fff}#all{perspective:1400px}`;
const js = `
let name,nameX,digits,digitsX,last="",unit,unitX,thing,arrow,stars;
const N=S.number,mid=inner[0]/2,shown=(v)=>Math.round(v).toLocaleString("en-US").replaceAll(",",N.separator??",");
function build(){
  stars=Array.from({length:90},(_,i)=>{const e=add("","star"),r=(k)=>{const v=Math.sin(i*12.9898+k*78.233)*43758.5453;return v-Math.floor(v)};const z=1+2.6*r(3)**3;e.style.cssText="width:"+z+"px;height:"+z+"px;left:0;top:0";return{e,x:r(1)*1.2-.1,y:r(2)*1.2-.1,z,p:r(4)*6}});
  thing=S.turns?add("","i disc"):add('<img src="'+S.picture+'" style="height:'+inner[1]*.6+'px">');if(S.turns)thing.style.backgroundImage="url("+S.picture+")";
  arrow=add('<svg width='+inner[0]*.80+' height=70 fill=none stroke=#fff stroke-width=9 stroke-linecap=round stroke-linejoin=round><path pathLength=1 stroke-dasharray=1 d="M'+inner[0]*.40+' 35H18"/><path pathLength=1 stroke-dasharray=1 d="M'+inner[0]*.40+' 35H'+(inner[0]*.80-18)+'"/><g><path d="M44 10L16 35L44 60M'+(inner[0]*.80-44)+' 10L'+(inner[0]*.80-16)+' 35L'+(inner[0]*.80-44)+' 60"/></g></svg>');
  name=letters(S.name.text,Math.min(78,inner[0]/S.name.text.length*1.2));nameX=lay(name,mid);
  // one cell for each figure, so that none jumps while it runs
  const size=Math.min(250,inner[0]*.92/(shown(N.to).length*.60)),wide=(c)=>size*(c==="1"?.47:/[0-9]/.test(c)?.62:.30);let x=0;
  digits=[...shown(N.to)].map((c)=>{const e=add(c);e.classList.add("fat");e.style.fontSize=size+"px";const m=x+wide(c)/2;x+=wide(c);return{e,m,c}});digitsX=digits.map((d)=>mid+d.m-x/2);
  unit=letters(S.unit.text,Math.min(92,inner[0]/S.unit.text.length*1.3));unitX=lay(unit,mid);
}
function draw(t){
  const T=t-S.from,big=ease((t-N.at+.12)/.3),end=t-N.said,m=ease((t-S.measure+.06)/.42),hit=(a)=>t>a?Math.exp(-(t-a)*9):0,hits=hit(S.name.at)+1.6*hit(N.said)+hit(S.measure);
  sway(T,hits);
  $("rays").style.setProperty("--r",C.glow+"66");$("rays").style.opacity=.10+.5*big*ease(end/.3)+.2*hits;
  $("glow").style.background="radial-gradient(circle at "+(82-5*T)+"% "+(108-4*T)+"%,"+C.leak+"99,transparent 48%),radial-gradient(circle at "+(6+6*T)+"% -5%,"+C.back+"77,transparent 44%)";
  $("flash").style.opacity=Math.max(.30*(end>0?Math.exp(-end*13):0),cl((t-S.to+.10)/.10));
  stars.forEach((o)=>{o.e.style.transform="translate("+((o.x+T*-.006*o.z)*inner[0])+"px,"+o.y*inner[1]+"px)";o.e.style.opacity=.35+.45*Math.sin(t*3+o.p)**2});
  const k=pop((t-S.name.at+.12)/.75),y=inner[1]*(.54+.10*big),z=(.92+.05*Math.sin(T*1.1)+.05*hits)*k*(1+.10*m);
  thing.style.visibility=k>0?"visible":"hidden";
  thing.style.transform="translate("+mid+"px,"+y+"px) translate(-50%,-50%) "+(S.turns?"rotateX("+(24+34*big+4*Math.sin(T))+"deg) rotateY("+(-10+5*Math.sin(T*.7))+"deg) rotate("+(T*26+(1-k)*-220)+"deg)":"rotate("+(1-k)*-60+"deg)")+" scale("+z+")";thing.style.opacity=1-.30*big*(1-m*.6);
  name.forEach((e,i)=>{const p=pop((t-S.name.at-i*.026)/.6);put(e,nameX[i]+(mid-nameX[i])*big*.42,inner[1]*(.15-.045*big)+(1-p)*-60,p*(1-.42*big),(1-p)*35+2*Math.sin(T*2+i*.5),cl(p*3))});
  // the number starts fast, slows down and stops on its last word
  const still=S.from+Math.floor((t-S.from)*30+.01)/30,u=cl((still-N.at)/(N.said-N.at)),v=N.from+(N.to-N.from)*(1-(1-u)**2.2),now=shown(v).padStart(digits.length," "),lit=end>0&&Math.floor(end*6)%2===1,col=lit?C.flash[1]:C.flash[0];
  digits.forEach((d,i)=>{const c=now[i],p=pop((t-N.at+.06-i*.018)/.5);if(d.e.textContent!==c)d.e.textContent=c;d.e.style.color=end>0?col:"#fff";d.e.style.textShadow=deep(16,C.deep);
    put(d.e,digitsX[i],inner[1]*.46+7*Math.sin(T*2.1+i*.6)+(u<1&&u>0?5*Math.sin(t*60+i*2):0),p*(1+.13*(end>0?Math.exp(-end*7)*Math.cos(end*16):0)),(1-p)*-24+1.6*Math.sin(T*1.8+i),c===" "?0:1)});
  unit.forEach((e,i)=>{const p=pop((t-S.unit.at+.05-i*.02)/.55);put(e,unitX[i],inner[1]*.735+(1-p)*90,p,(1-p)*-30+2*Math.sin(T*2.2+i*.5),cl(p*3))});
  arrow.querySelector("g").style.opacity=ease((m-.86)/.1);arrow.querySelectorAll("svg>path").forEach((p)=>{p.style.strokeDashoffset=1-m});arrow.style.filter="drop-shadow(0 5px 0 "+C.deep+")";put(arrow,mid,inner[1]*.885,m>.01?1:0,1.2*Math.sin(T*1.7));
}
`;
draw(s, page(s, given, at(s.font), js, css), out, only);
