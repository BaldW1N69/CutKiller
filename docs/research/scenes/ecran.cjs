// A sum that builds itself on the words: thing + thing = thing, then all of it becomes one big thing.
// node ecran.cjs screen.json out [seconds,seconds...]   (Playwright, its browser installed; out/0001.jpg... at 30 pictures a second)
// screen.json: { "font", "title", "pattern": "a.webp", "from": 11.9, "to": 20.3, "colours": { "back", "card", "ink", "deep", "glow", "flash": [a, b] },
//   "sum": [{ "picture": "a.webp", "label": "HYDROGEN", "at": 12.92 }, { "sign": "+", "at": 13.6 }, ...], "badge": { "text": "BOOM", "at": 17.4 },
//   "press": { "thing": 0, "by": 2, "at": 14.66, "to": 15.7 } (one thing is pulled in and squeezed by another),
//   "end": { "picture": "sun.webp", "text": "THE SUN SHINES", "gather": 18.2, "at": 18.82, "bright": 19.57 }, "width": 1280, "height": 720 }
// Times are the seconds of the clip, so that each thing lands on its word.
const fs = require("node:fs");
const { page, draw, near, image } = require("./carte.cjs");
const [list, out, only] = process.argv.slice(2);
const s = JSON.parse(fs.readFileSync(list, "utf8"));
const at = near(list);
const given = {
  ...s,
  sum: s.sum.map((x) => ({ ...x, picture: x.picture && image(at(x.picture)) })),
  pattern: image(at(s.pattern)),
  end: { ...s.end, picture: image(at(s.end.picture)) },
};
const css = ".badge{display:grid;place-items:center;text-align:center;color:#fff;line-height:.92}";
const js = `
const tall=H>W,size=tall?Math.min(310,inner[1]*.80/S.sum.length):Math.min(230,inner[0]*.185),step=tall?inner[1]*.70/S.sum.length:inner[0]/(S.sum.length+.55);
let title,titleX,end,endX,things;
function build(){
  title=letters(S.title,Math.min(tall?88:66,inner[0]/S.title.length*1.35));titleX=lay(title,inner[0]/2);
  end=letters(S.end.text,Math.min(104,inner[0]/S.end.text.length*1.5));endX=lay(end,inner[0]/2);
  things=S.sum.map((x,i)=>{const px=tall?inner[0]*.33:step*(i+.78),py=tall?inner[1]*.19+step*(i+.5):inner[1]*.53,low=!tall&&i%4===0;
    if(x.sign){const e=add(x.sign);e.classList.add("fat");e.style.fontSize="120px";e.style.textShadow=deep(12,C.deep);return{e,px,py,x}}
    const e=add('<img src="'+x.picture+'" style="height:'+size+'px;filter:drop-shadow(0 14px 10px #0004)">'),l=add(x.label);l.classList.add("fat");l.style.fontSize=tall?"84px":"54px";l.style.textShadow=deep(5,C.deep);
    const a=add('<svg width=90 height=70 fill=none stroke="'+C.ink+'" stroke-width=5 stroke-linecap=round stroke-linejoin=round><path pathLength=1 stroke-dasharray=1 d="'+(low?"M8 8C6 44 40 20 34 40S46 58 74 56M60 46L75 56L61 66":"M8 62C6 26 40 50 34 30S46 12 74 14M60 4L75 14L61 24")+'"/></svg>');
    return{e,l,a,px,py,x,low}});
  if(S.badge){const n=22,pts=Array.from({length:n*2},(_,i)=>{const r=i%2?44:50,a=Math.PI*i/n;return 50+r*Math.cos(a)+"% "+(50+r*Math.sin(a))+"%"}).join(",");
    S.b=add('<div class=badge style="width:176px;height:176px;font-size:40px;clip-path:polygon('+pts+')">'+S.badge.text.replace("\\n","<br>")+"</div>")}
  S.big=add('<img src="'+S.end.picture+'" style="height:'+Math.min(inner[1]*.62,inner[0]*.80)+'px">');$("all").insertBefore(S.big,end[0]);
}
function draw(t){
  const T=t-S.from,g=ease((t-S.end.gather)/(S.end.at-S.end.gather-.04)),on=t-S.end.at,br=ease((t-S.end.bright+.05)/.18),cx=inner[0]/2,cy=inner[1]*.44;
  const hits=S.sum.filter((x)=>x.picture).map((x)=>x.at).concat(S.end.at).reduce((a,h)=>a+(t>h?Math.exp(-(t-h)*9):0),0);
  sway(T,hits);
  $("rays").style.setProperty("--r",C.glow+(on>0?"ff":"88"));$("rays").style.opacity=.25+.10*hits+(on>0?.45+.3*br:0);
  $("glow").style.background="radial-gradient(circle at "+(78-6*T)+"% "+(105-3*T)+"%,"+C.leak+"cc,transparent 46%),radial-gradient(circle at "+(8+5*T)+"% 0%,"+C.back+"66,transparent 40%)"+(on>0?",radial-gradient(circle at 50% 46%,"+C.glow+(br>.5?"ff":"cc")+",transparent "+(35+30*br)+"%)":"");
  $("flash").style.opacity=Math.max(on>0?Math.exp(-on*11)*.95:g*g*.55,cl((t-S.to+.10)/.10));
  title.forEach((e,i)=>{const p=pop((T-.22-i*.028)/.62);put(e,titleX[i],inner[1]*.125+(1-p)*-60-g*inner[1]*.3,p,(1-p)*35+2*Math.sin(T*2+i*.5),cl(p*3))});
  things.forEach((o,i)=>{const k=t-o.x.at,p=pop((k+.10)/.62),wob=Math.sin(T*1.7+i*1.4),x=o.px+(cx-o.px)*g,y=o.py+5*wob+(cy-o.py)*g,z=p*(1-g);
    if(o.x.sign){const q=S.press&&i===S.press.thing+1?ease((t-S.press.at+.05)/.3):0;return put(o.e,x,y,z*(1-q),(1-p)*-160+4*wob+g*200)}
    const q=S.press?ease((t-S.press.at+.05)/(S.press.to-S.press.at))*(1-g):0,me=S.press&&S.press.thing===i,by=S.press&&S.press.by===i,sh=me?q*(4+5*Math.exp(-Math.max(0,t-(S.press.to??0))*3)):0;
    put(o.e,x+(tall?0:me?q*step*.30:by?-q*step*.16:0)+sh*Math.sin(t*71),y+(tall?(me?q*step*.40:by?-q*step*.16:0):0)+(1-p)*90+sh*Math.cos(t*83),z*(1+.05*Math.sin(T*3+i))*(by?1+.16*Math.sin(Math.PI*q):1),(1-p)*-70+5*wob+g*260+(by?q*(tall?180:78):0));
    if(me){o.e.style.transform+=" scale("+(1-.52*q)+","+(1-.30*q)+")";o.e.firstChild.style.filter="drop-shadow(0 0 "+34*q+"px "+C.glow+") drop-shadow(0 14px 10px #0004) saturate("+(1+1.6*q)+") brightness("+(1+.12*q)+")"}
    const ly=o.py+(o.low?-1:1)*size*.88,lp=pop((k-.10)/.5);put(o.l,tall?inner[0]*.70:o.px-(o.low?10:0),(tall?o.py:ly)-g*50,lp*(1-g),(1-lp)*20-3+1.5*wob);
    o.a.querySelector("path").style.strokeDashoffset=1-ease((k-.18)/.32);put(o.a,o.px-size*.50,o.py+(o.low?-1:1)*size*.56,k>.18&&!tall?1-g:0,2*wob)});
  if(S.b){const k=t-S.badge.at,p=pop((k+.08)/.55);S.b.firstChild.style.background=C.flash[Math.floor(t*7)%C.flash.length];const o=things[things.length-1];put(S.b,o.px+size*.36+(cx-o.px)*g,o.py-size*.50+(cy-o.py)*g,p*(1-g),-12+5*Math.sin(T*2.2)+(1-p)*120)}
  const p=pop((on+.03)/.7);put(S.big,cx,cy,p*(1+.16*br+.015*Math.sin(T*6)),(1-p)*-90+T*5-40);
  end.forEach((e,i)=>{const q=pop((on-.08-i*.022)/.6);put(e,endX[i],inner[1]*.84+(1-q)*120,q*(1+.10*Math.exp(-Math.max(0,t-S.end.bright)*7)*(t>S.end.bright)),(1-q)*-30+2.5*Math.sin(T*2.4+i*.5),cl(q*3))});
}
`;
draw(s, page(s, given, at(s.font), js, css), out, only);
