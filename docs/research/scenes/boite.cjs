// The faces of the box of `produit.py`: node boite.cjs out moon.jpg "NAME" "LINE UNDER IT" -> out/front.jpg, out/side.jpg
const path = require("node:path");
const fs = require("node:fs");
const { canvas, draw } = require("./carte.cjs");
const [out, moon, name, line] = process.argv.slice(2);
const F = path.join(__dirname, "../../../assets/fonts");
const s = { width: 1080, height: 1005, name, line, pictures: { moon } };
const js = `
function build(){}
function draw(t){const side=t>0;X.setTransform(1,0,0,1,0,0);const g=X.createLinearGradient(0,0,0,H);g.addColorStop(0,"#0b0830");g.addColorStop(.6,"#2a1a78");g.addColorStop(1,"#6a35b8");X.fillStyle=g;X.fillRect(0,0,W,H);
  for(let i=0;i<150;i++){X.globalAlpha=.3+.7*rnd(i+400);X.fillStyle=i%9?"#fff":"#ffd98a";X.beginPath();X.arc(W*rnd(i),H*rnd(i+200),1+3.2*rnd(i+600)**4,0,7);X.fill()}X.globalAlpha=1;X.textAlign="center";X.textBaseline="middle";
  if(side){X.save();X.translate(W/2,H*.565);X.rotate(-Math.PI/2);X.fillStyle="#fff";X.font="230px P";const w=X.measureText(S.name).width;X.scale(Math.min(1,740/w),Math.min(1,740/w)*1.4);X.fillText(S.name,0,10);X.restore();return}
  const r=245,x=W/2,y=442,h=X.createRadialGradient(x,y,r*.8,x,y,r*1.9);h.addColorStop(0,"#ffe6a8cc");h.addColorStop(1,"#ffe6a800");X.fillStyle=h;X.fillRect(0,0,W,H);
  X.save();X.beginPath();X.arc(x,y,r,0,7);X.clip();X.drawImage(pic("moon"),x-r*2,y-r,r*4,r*2);const m=X.createRadialGradient(x-90,y-100,r*.3,x,y,r);m.addColorStop(0,"#fff3cf55");m.addColorStop(.7,"#ffcf6b22");m.addColorStop(1,"#1a0b4aa0");X.fillStyle=m;X.fillRect(x-r,y-r,r*2,r*2);X.restore();
  X.fillStyle="#fff";X.font="150px P";const w=X.measureText(S.name).width,k=Math.min(1,900/w);X.save();X.translate(x,790);X.scale(k,k);X.lineJoin="round";X.strokeStyle="#0b0830";X.lineWidth=26;X.strokeText(S.name,0,0);X.fillText(S.name,0,0);X.restore();
  X.fillStyle="#ffd98a";X.font="56px I";X.fillText(S.line,x,905)}`;
const html = canvas(
  s,
  { P: `${F}/poppins/Poppins-ExtraBold.ttf`, I: `${F}/instrument-sans/InstrumentSans-Medium.ttf` },
  js,
);
draw(s, html, out, "0,1").then(() => {
  fs.renameSync(path.join(out, "t0.jpg"), path.join(out, "front.jpg"));
  fs.renameSync(path.join(out, "t1.jpg"), path.join(out, "side.jpg"));
});
