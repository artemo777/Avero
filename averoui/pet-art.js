import { createCanvas } from "@napi-rs/canvas";
import * as gifencModule from "gifenc";
import { PET_ITEMS } from "../src/db/pet-repository.js";
import { getPetArtwork } from "./pet-art-assets.js";
const gif=gifencModule.default??gifencModule;
const GIFEncoder=gifencModule.GIFEncoder??gif.GIFEncoder;
const quantize=gifencModule.quantize??gif.quantize;
const applyPalette=gifencModule.applyPalette??gif.applyPalette;

export const PET_ANIMATION_FPS=24;
export const PET_ANIMATION_FRAMES=24;
export const PET_ART_SPECIES=Object.freeze({
 dog:{name:"Dog",fur:"#c98f62",light:"#f5d6aa",dark:"#80543b",kind:"floppy"},
 cat:{name:"Cat",fur:"#8e99b1",light:"#e1e6f2",dark:"#59647b",kind:"point"},
 fox:{name:"Fox",fur:"#d9783e",light:"#fff0d6",dark:"#8c432d",kind:"point"},
 wolf:{name:"Wolf",fur:"#8995a8",light:"#e0e5ec",dark:"#4b586b",kind:"point"},
 rabbit:{name:"Rabbit",fur:"#d8c6b7",light:"#fff0e9",dark:"#927c78",kind:"long"},
 red_panda:{name:"Red panda",fur:"#c86e48",light:"#f5d7b4",dark:"#743e35",kind:"round"},
 panda:{name:"Panda",fur:"#f0eee8",light:"#fff",dark:"#30343d",kind:"round"},
 bear:{name:"Bear",fur:"#9b694c",light:"#e9c69e",dark:"#563a31",kind:"round"},
 raccoon:{name:"Raccoon",fur:"#8d929c",light:"#e7e8e9",dark:"#434956",kind:"round"},
 deer:{name:"Deer",fur:"#bd8a5c",light:"#f3dfc1",dark:"#76533d",kind:"deer"},
 dragon:{name:"Dragon",fur:"#58a88d",light:"#bde8cf",dark:"#28685f",kind:"dragon"},
 phoenix:{name:"Phoenix",fur:"#e57c45",light:"#ffd99a",dark:"#9e3d39",kind:"bird"},
 unicorn:{name:"Unicorn",fur:"#e8d8ee",light:"#fff3ff",dark:"#9c7bb4",kind:"unicorn"},
 gryphon:{name:"Gryphon",fur:"#c69a55",light:"#f4dfb2",dark:"#78512e",kind:"dragon"},
 owl:{name:"Owl",fur:"#9a8069",light:"#f1dfbd",dark:"#554638",kind:"bird"},
 penguin:{name:"Penguin",fur:"#52677f",light:"#f7f8fb",dark:"#263448",kind:"bird"},
 turtle:{name:"Turtle",fur:"#6caa78",light:"#c9e2a2",dark:"#38644e",kind:"shell"},
 frog:{name:"Frog",fur:"#75ba67",light:"#d9f1a9",dark:"#39764c",kind:"frog"},
 axolotl:{name:"Axolotl",fur:"#e9a4b5",light:"#ffe4e7",dark:"#a85d80",kind:"gills"},
 capybara:{name:"Capybara",fur:"#a87955",light:"#e8c69e",dark:"#674a38",kind:"round"},
 otter:{name:"Otter",fur:"#987052",light:"#efd8b5",dark:"#5d4435",kind:"round"},
 lion:{name:"Lion",fur:"#d7a34e",light:"#f7dfad",dark:"#8a572c",kind:"mane"},
 tiger:{name:"Tiger",fur:"#df8a43",light:"#fff0d5",dark:"#5a382f",kind:"point"},
 winter_gremlin:{name:"Winter gremlin",fur:"#79a85b",light:"#d9edb7",dark:"#405d39",kind:"round"}
});
const CLOTHES={
 blue_collar:{color:"#58a9ef",trim:"#d8f1ff"},rose_bow:{color:"#ee8fac",trim:"#ffd6e2"},
 cozy_scarf:{color:"#bd754d",trim:"#f4c18c"},star_crown:{color:"#edc65e",trim:"#fff0ae"},
 mint_hoodie:{color:"#65c6aa",trim:"#d4fff0"},royal_cape:{color:"#9272db",trim:"#d9c8ff"}
};
function rr(c,x,y,w,h,r){c.beginPath();c.roundRect(x,y,w,h,r);}
function ell(c,x,y,rx,ry,fill,stroke=null){c.beginPath();c.ellipse(x,y,rx,ry,0,0,Math.PI*2);c.fillStyle=fill;c.fill();if(stroke){c.strokeStyle=stroke;c.lineWidth=6;c.stroke();}}
function poly(c,p,fill,stroke=null){c.beginPath();p.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();c.fillStyle=fill;c.fill();if(stroke){c.strokeStyle=stroke;c.lineWidth=5;c.stroke();}}
function drawSphere(c,x,y,rx,ry,base,light,shadow,stroke=null){
 const g=c.createRadialGradient(x-rx*.34,y-ry*.42,Math.max(2,rx*.025),x+rx*.08,y+ry*.12,Math.max(rx,ry)*1.28);
 g.addColorStop(0,light);g.addColorStop(.38,base);g.addColorStop(.76,shadow);g.addColorStop(1,"rgba(12,18,28,.32)");
 ell(c,x,y,rx,ry,g,stroke);
 c.save();c.globalAlpha=.19;ell(c,x-rx*.27,y-ry*.36,rx*.34,ry*.16,"#fff");c.restore();
}
function drawEye(c,x,y,blink=false){
 if(blink){c.strokeStyle="#344052";c.lineWidth=5;c.lineCap="round";c.beginPath();c.moveTo(x-10,y);c.quadraticCurveTo(x,y+5,x+10,y);c.stroke();return;}
 const socket=c.createRadialGradient(x,y-1,2,x,y,18);
 socket.addColorStop(0,"rgba(20,25,34,.04)");socket.addColorStop(1,"rgba(20,25,34,.34)");
 ell(c,x,y,15,19,socket);
 const iris=c.createRadialGradient(x-3,y-6,1,x,y,13);
 iris.addColorStop(0,"#b58a5b");iris.addColorStop(.34,"#765337");iris.addColorStop(.72,"#30251f");iris.addColorStop(1,"#090d15");
 ell(c,x,y,10.5,13.5,iris,"rgba(20,18,18,.65)");
 ell(c,x,y+1,4.2,8.2,"#080d16");
 ell(c,x-3.1,y-5.3,3.2,4.3,"rgba(255,255,255,.98)");
 ell(c,x+4,y+4,1.8,2.2,"rgba(255,255,255,.62)");
}
function drawFurStrokes(c,x,y,side,color){
 c.save();c.strokeStyle=color;c.globalAlpha=.2;c.lineWidth=2.2;c.lineCap="round";
 for(let i=0;i<4;i++){const yy=y+i*9;c.beginPath();c.moveTo(x+side*72,yy);c.quadraticCurveTo(x+side*88,yy+3,x+side*94,yy-5);c.stroke();}
 c.restore();
}
function drawFurTexture(c,x,y,rx,ry,seed=0){
 c.save();
 c.beginPath();c.ellipse(x,y,rx,ry,0,0,Math.PI*2);c.clip();
 for(let i=0;i<132;i++){
  const t=i*2.399963+seed;
  const r=.18+.78*((i*37%101)/101);
  const px=x+Math.cos(t)*rx*r,py=y+Math.sin(t)*ry*r;
  const len=4+(i*13%9),tilt=Math.sin(t+seed)*4;
  c.beginPath();c.moveTo(px,py);c.quadraticCurveTo(px+tilt-2,py+len*.48,px+tilt,py+len);
  c.strokeStyle=i%3===0?"rgba(255,245,226,.17)":"rgba(38,27,22,.105)";
  c.lineWidth=i%5===0?2.1:1.15;c.lineCap="round";c.stroke();
 }
 c.restore();
}
function drawFabricWeave(c,x,y,w,h,base="#f4c18c"){
 c.save();c.beginPath();c.moveTo(x,y);c.lineTo(x+w,y);c.lineTo(x+w-9,y+h-15);c.lineTo(x+w*.62,y+h);c.lineTo(x+w*.35,y+h-22);c.closePath();c.clip();
 for(let i=0;i<Math.ceil(w/8);i++){
  c.strokeStyle=i%2?"rgba(255,255,255,.16)":"rgba(62,37,25,.13)";
  c.lineWidth=1.5;c.beginPath();c.moveTo(x+i*8,y);c.lineTo(x+i*8,y+h);c.stroke();
 }
 for(let i=0;i<Math.ceil(h/7);i++){
  c.strokeStyle="rgba(255,255,255,.09)";c.lineWidth=1;
  c.beginPath();c.moveTo(x,y+i*7);c.lineTo(x+w,y+i*7);c.stroke();
 }
 c.restore();
}
function drawSpeciesDetails(c,p,a,cx,cy){
 // Species-specific facial markings keep related silhouettes visually distinct.
 const stroke=(color,width,draw)=>{c.save();c.strokeStyle=color;c.lineWidth=width;c.lineCap="round";draw();c.restore();};
 if(p.species==="wolf"){
  poly(c,[[cx-30,cy-65],[cx,cy-42],[cx+30,cy-65],[cx+18,cy-18],[cx,cy-5],[cx-18,cy-18]],a.light);
  stroke(a.dark,4,()=>{for(const s of [-1,1]){c.beginPath();c.moveTo(cx+s*54,cy-105);c.lineTo(cx+s*72,cy-91);c.stroke();}});
 }else if(p.species==="fox"||p.species==="red_panda"){
  poly(c,[[cx-93,cy-172],[cx-52,cy-145],[cx-68,cy-82]],a.light);
  poly(c,[[cx+93,cy-172],[cx+52,cy-145],[cx+68,cy-82]],a.light);
  if(p.species==="red_panda"){stroke(a.dark,7,()=>{for(let i=0;i<3;i++){c.beginPath();c.moveTo(cx+126+i*5,cy+35+i*8);c.quadraticCurveTo(cx+173+i*4,cy+42+i*7,cx+177+i*3,cy+12+i*9);c.stroke();}});}
 }else if(p.species==="raccoon"){
  poly(c,[[cx-91,cy-143],[cx-26,cy-157],[cx-14,cy-104],[cx-69,cy-91]],a.dark);
  poly(c,[[cx+91,cy-143],[cx+26,cy-157],[cx+14,cy-104],[cx+69,cy-91]],a.dark);
  stroke(a.light,4,()=>{c.beginPath();c.moveTo(cx-22,cy-140);c.lineTo(cx+22,cy-140);c.stroke();});
 }else if(p.species==="panda"){
  for(const s of [-1,1]){c.save();c.translate(cx+s*42,cy-120);c.rotate(s*.28);ell(c,0,0,24,34,a.dark);c.restore();}
 }else if(p.species==="tiger"){
  stroke(a.dark,8,()=>{for(const s of [-1,1])for(let i=0;i<3;i++){c.beginPath();c.moveTo(cx+s*(75+i*5),cy-170+i*25);c.lineTo(cx+s*(48+i*6),cy-145+i*25);c.stroke();}});
 }else if(p.species==="penguin"){
  ell(c,cx,cy+72,74,92,"#f8f8f5");
  poly(c,[[cx-18,cy-67],[cx+18,cy-67],[cx,cy-39]],"#f0a94f");
 }else if(p.species==="owl"){
  for(const s of [-1,1]){ell(c,cx+s*40,cy-119,35,39,"rgba(245,224,190,.7)");ell(c,cx+s*40,cy-119,13,17,"#d69a4e");}
 }else if(p.species==="unicorn"){
  poly(c,[[cx-15,cy-195],[cx+2,cy-286],[cx+19,cy-195]],"#f5d77d","#fff0ba");
  stroke("#c9a7df",5,()=>{c.beginPath();c.moveTo(cx-4,cy-257);c.lineTo(cx+8,cy-218);c.stroke();});
 }else if(p.species==="dragon"){
  for(const s of [-1,1]){poly(c,[[cx+s*38,cy-177],[cx+s*66,cy-237],[cx+s*88,cy-177]],a.dark,a.light);}
 }else if(p.species==="phoenix"){
  for(let i=0;i<3;i++){poly(c,[[cx-45+i*34,cy-198],[cx-25+i*34,cy-250],[cx-5+i*34,cy-198]],i===1?"#ffd16f":"#e96d43","#ffdda0");}
 }else if(p.species==="deer"){
  ell(c,cx-37,cy-82,5,5,"#f4e3c9");ell(c,cx+37,cy-82,5,5,"#f4e3c9");
 }else if(p.species==="axolotl"){
  for(const s of [-1,1])for(let i=0;i<3;i++){stroke("#e77d9d",6,()=>{c.beginPath();c.moveTo(cx+s*82,cy-142+i*15);c.quadraticCurveTo(cx+s*120,cy-170+i*18,cx+s*127,cy-195+i*20);c.stroke();});}
 }else if(p.species==="lion"){
  for(let i=0;i<12;i++){const t=i*Math.PI/6;ell(c,cx+Math.cos(t)*112,cy-110+Math.sin(t)*105,17,25,"#c18a3d");}
 }else if(p.species==="frog"){
  ell(c,cx-61,cy-177,17,21,"#fff1c8");ell(c,cx+61,cy-177,17,21,"#fff1c8");
 }else if(p.species==="winter_gremlin"){
  poly(c,[[cx-78,cy-167],[cx-116,cy-221],[cx-48,cy-195]],"#d8ead1",a.dark);
  poly(c,[[cx+78,cy-167],[cx+116,cy-221],[cx+48,cy-195]],"#d8ead1",a.dark);
 }else if(p.species==="cat"){
  stroke(a.dark,3,()=>{for(const s of [-1,1])for(let i=0;i<2;i++){c.beginPath();c.moveTo(cx+s*50,cy-50+i*10);c.lineTo(cx+s*104,cy-58+i*18);c.stroke();}});
  ell(c,cx-82,cy-89,7,10,"#d18b83");ell(c,cx+82,cy-89,7,10,"#d18b83");
 }else if(p.species==="dog"){
  ell(c,cx-78,cy-92,17,25,"rgba(255,255,255,.22)");ell(c,cx+78,cy-92,17,25,"rgba(255,255,255,.22)");
 }else if(p.species==="rabbit"){
  ell(c,cx-47,cy-207,17,61,"#f0c4c6");ell(c,cx+47,cy-207,17,61,"#f0c4c6");
 }else if(p.species==="bear"){
  ell(c,cx-83,cy-165,30,31,a.dark);ell(c,cx+83,cy-165,30,31,a.dark);
  ell(c,cx-83,cy-165,17,18,a.light);ell(c,cx+83,cy-165,17,18,a.light);
 }else if(p.species==="capybara"){
  ell(c,cx-52,cy-153,8,7,a.dark);ell(c,cx+52,cy-153,8,7,a.dark);
  stroke(a.dark,3,()=>{c.beginPath();c.moveTo(cx-22,cy-50);c.quadraticCurveTo(cx,cy-42,cx+22,cy-50);c.stroke();});
 }else if(p.species==="otter"){
  ell(c,cx-83,cy-157,20,19,a.dark);ell(c,cx+83,cy-157,20,19,a.dark);
  ell(c,cx-44,cy-53,8,6,"#fff0d6");ell(c,cx+44,cy-53,8,6,"#fff0d6");
 }else if(p.species==="turtle"){
  ell(c,cx-80,cy-93,9,13,"#8acb82");ell(c,cx+80,cy-93,9,13,"#8acb82");
 }else if(p.species==="gryphon"){
  poly(c,[[cx-18,cy-68],[cx+18,cy-68],[cx,cy-34]],"#e6b64e",a.dark);
  for(const s of [-1,1])for(let i=0;i<3;i++){stroke("#f2dfb5",4,()=>{c.beginPath();c.moveTo(cx+s*90,cy-190+i*15);c.lineTo(cx+s*120,cy-174+i*15);c.stroke();});}
 }
}
function drawPet(c,p,cx,cy,phase=0,action="idle"){
 const eq=Array.isArray(p.equippedItems)?p.equippedItems:[];
 const owned=eq.map(e=>PET_ITEMS.find(i=>i.id===e?.itemId)).filter(Boolean);
 const artwork=getPetArtwork(p.species);
 // The bundled character PNGs are standalone illustrations, not outfit layers.
 // Use the Canvas character renderer whenever clothing is equipped so every
 // accessory is drawn in the same coordinate space as the pet body. This keeps
 // collars, bows, scarves, hoodies, capes and crowns attached across all species.
 if(artwork&&owned.length===0){
  const jumpLift=action==="jump"?Math.max(0,Math.sin(phase))*76:0;
  const bob=Math.sin(phase)*3.5;
  const breath=1+.012*Math.sin(phase*2);
  c.save();
  c.translate(cx,cy+bob-jumpLift);
  c.scale(breath,2-breath);
  const size=330;
  c.shadowColor="rgba(0,0,0,.32)";
  c.shadowBlur=22;
  c.drawImage(artwork,-size/2,-size/2,size,size);
  c.restore();
  // Lightweight accessory overlays preserve the existing outfit controls.
  const head=owned.find(i=>i.slot==="head");
  const neck=owned.find(i=>i.slot==="neck"||i.slot==="collar");
  if(neck){
   const style=CLOTHES[neck.id]??CLOTHES.blue_collar;
   c.save();rr(c,cx-51,cy+47,102,25,11);c.fillStyle=style.color;c.fill();
   c.strokeStyle=style.trim;c.lineWidth=4;c.stroke();c.restore();
  }
  if(head?.id==="star_crown"){
   c.save();poly(c,[[cx-48,cy-107],[cx-35,cy-153],[cx-9,cy-124],[cx+9,cy-164],[cx+31,cy-123],[cx+48,cy-148],[cx+50,cy-107]],"#edc65e","#fff0ae");c.restore();
  }
  return;
 }
 const a=PET_ART_SPECIES[p.species]??PET_ART_SPECIES.dog;
 const get=s=>owned.find(i=>i.slot===s), neck=get("neck")??get("collar"), body=get("body"), head=get("head");
 const jumpLift=action==="jump"?Math.max(0,Math.sin(phase))*76:0;
 const bob=Math.sin(phase)*3.5;
 const breath=1+.012*Math.sin(phase*2);
 c.save();c.translate(0,bob-jumpLift);c.translate(cx,cy);c.scale(breath,2-breath);c.translate(-cx,-cy);
 const shadowScale=1-jumpLift/110;
 const ground=c.createRadialGradient(cx,cy+164,8,cx,cy+164,155);
 ground.addColorStop(0,"rgba(2,7,15,.34)");ground.addColorStop(1,"rgba(2,7,15,0)");
 ell(c,cx,cy+164,150*shadowScale,26*shadowScale,ground);
 // Cape is behind the body.
 if(body?.id==="royal_cape"){
  poly(c,[[cx-62,cy-5],[cx+62,cy-5],[cx+112,cy+155],[cx+38,cy+130],[cx,cy+150],[cx-38,cy+130],[cx-112,cy+155]],"#7456b8","#d9c8ff");
  c.save();c.strokeStyle="rgba(235,223,255,.34)";c.lineWidth=3;
  for(const side of [-1,1]){c.beginPath();c.moveTo(cx+side*34,cy+8);c.quadraticCurveTo(cx+side*53,cy+72,cx+side*39,cy+126);c.stroke();}
  c.restore();
 }
 // Wings for fantasy companions.
 if(["dragon","bird"].includes(a.kind)){for(const s of [-1,1]){c.save();c.translate(cx+s*70,cy+4);c.scale(s,1);poly(c,[[0,0],[65,-96],[142,-56],[92,10],[45,22]],a.light,a.dark);c.restore();}}
 // Tail
 const tail=c.createLinearGradient(cx+82,cy+80,cx+195,cy+4);tail.addColorStop(0,a.dark);tail.addColorStop(.48,a.fur);tail.addColorStop(1,a.light);
 c.strokeStyle=tail;c.lineWidth=29;c.lineCap="round";c.beginPath();c.moveTo(cx+82,cy+80);c.bezierCurveTo(cx+180,cy+100,cx+195,cy+4,cx+140,cy-5);c.stroke();
 c.strokeStyle="rgba(255,255,255,.16)";c.lineWidth=5;c.beginPath();c.moveTo(cx+92,cy+69);c.bezierCurveTo(cx+164,cy+75,cx+178,cy+18,cx+146,cy+4);c.stroke();
 // Body and paws
 const g=c.createRadialGradient(cx-38,cy+20,10,cx,cy+80,160);g.addColorStop(0,a.light);g.addColorStop(1,a.fur);
 drawSphere(c,cx,cy+72,112,112,a.fur,a.light,a.dark,"rgba(35,42,55,.2)");
 drawFurTexture(c,cx,cy+72,108,108,1.4);
 drawSphere(c,cx-3,cy+90,65,75,a.light,"#fff4df",a.fur);
 drawFurTexture(c,cx-3,cy+90,62,72,2.1);
 // Forelegs taper into rounded paws; toe pads and soft creases give them anatomy.
 for(const dx of [-66,48]){
  const leg=c.createLinearGradient(cx+dx,cy+105,cx+dx+48,cy+180);
  leg.addColorStop(0,a.light);leg.addColorStop(.42,a.fur);leg.addColorStop(1,a.dark);
  c.save();rr(c,cx+dx,cy+103,48,78,22);c.fillStyle=leg;c.fill();c.strokeStyle="rgba(25,32,43,.2)";c.lineWidth=3;c.stroke();c.restore();
  drawSphere(c,cx+dx+23,cy+176,30,19,a.fur,a.light,a.dark);
  c.save();c.strokeStyle="rgba(45,34,30,.25)";c.lineWidth=2.2;
  for(let toe=0;toe<3;toe++){
   const tx=cx+dx+9+toe*13;
   c.beginPath();c.moveTo(tx,cy+174);c.quadraticCurveTo(tx-2,cy+183,tx+1,cy+187);c.stroke();
   ell(c,tx,cy+183,4.2,2.4,"rgba(255,244,225,.36)");
  }
  c.restore();
 }
 // Species-specific silhouette details.
 if(a.kind==="mane")ell(c,cx,cy-110,137,132,"#b97937","#754a2d");
 if(a.kind==="shell"){ell(c,cx,cy+55,112,86,"#527e53","#2e5e47");c.strokeStyle="#b9d59a";c.lineWidth=5;for(let i=-2;i<=2;i++){c.beginPath();c.moveTo(cx+i*35,cy+8);c.lineTo(cx+i*27,cy+115);c.stroke();}}
 if(a.kind==="frog"){ell(c,cx-62,cy-175,38,38,a.fur,a.dark);ell(c,cx+62,cy-175,38,38,a.fur,a.dark);}
 if(a.kind==="gills"){for(const s of [-1,1])for(let i=0;i<3;i++){c.strokeStyle="#e77d9d";c.lineWidth=10;c.beginPath();c.moveTo(cx+s*88,cy-140+i*18);c.quadraticCurveTo(cx+s*145,cy-190+i*22,cx+s*145,cy-225+i*24);c.stroke();}}
 if(a.kind==="deer"){for(const s of [-1,1]){c.strokeStyle=a.dark;c.lineWidth=9;c.beginPath();c.moveTo(cx+s*45,cy-180);c.lineTo(cx+s*65,cy-250);c.lineTo(cx+s*95,cy-270);c.moveTo(cx+s*65,cy-250);c.lineTo(cx+s*38,cy-275);c.stroke();}}
 // Ears
 // Ears have recessed inner fur and soft edge highlights rather than flat shapes.
 if(a.kind==="long"){
  for(const side of [-1,1]){
   c.save();c.translate(cx+side*55,cy-178);c.rotate(side*.18);
   const earGrad=c.createLinearGradient(-18,-120,18,8);earGrad.addColorStop(0,a.light);earGrad.addColorStop(.55,a.fur);earGrad.addColorStop(1,a.dark);
   ell(c,0,-58,29,86,earGrad,a.dark);
   const inner=c.createRadialGradient(-3,-74,3,0,-65,54);inner.addColorStop(0,"#f7c9cb");inner.addColorStop(1,"#d18d9a");
   ell(c,0,-60,14,66,inner);
   c.restore();
  }
 }
 else if(a.kind!=="bird"&&a.kind!=="frog"&&a.kind!=="shell"&&a.kind!=="gills"){
  for(const side of [-1,1]){
   if(a.kind==="floppy"||a.kind==="round"||a.kind==="mane"){
    c.save();c.translate(cx+side*83,cy-160);c.rotate(side*.12);
    drawSphere(c,0,0,35,47,a.fur,a.light,a.dark);
    ell(c,0,4,19,29,"rgba(110,66,52,.28)");
    c.restore();
   }else{
    poly(c,[[cx+side*100,cy-175],[cx+side*82,cy-260],[cx+side*28,cy-185]],a.fur,a.dark);
    poly(c,[[cx+side*88,cy-190],[cx+side*82,cy-239],[cx+side*47,cy-190]],"rgba(224,151,151,.62)");
   }
  }
 }
 // Head, face and distinctive markings
 drawSphere(c,cx,cy-112,106,100,a.fur,a.light,a.dark,"rgba(32,38,51,.24)");
 drawFurTexture(c,cx,cy-112,102,96,3.2);
 // Soft cheek and forehead volume gives the face a rounded, sculpted finish.
 drawSphere(c,cx-48,cy-72,34,25,a.light,a.light,a.fur);
 drawSpeciesDetails(c,p,a,cx,cy);
 drawSphere(c,cx+48,cy-72,34,25,a.light,a.light,a.fur);
 if(["panda","raccoon","red_panda"].includes(p.species)){for(const s of [-1,1]){c.save();c.translate(cx+s*43,cy-125);c.rotate(s*.3);ell(c,0,0,25,37,a.dark);c.restore();}}
 if(p.species==="tiger"){c.strokeStyle=a.dark;c.lineWidth=9;for(const s of [-1,1])for(let i=0;i<3;i++){c.beginPath();c.moveTo(cx+s*(65+i*7),cy-170+i*27);c.lineTo(cx+s*(42+i*7),cy-145+i*27);c.stroke();}}
 drawSphere(c,cx,cy-58,58,37,a.light,"#fff8ed",a.fur);
 // Subtle muzzle lobes, whisker follicles and brow ridges make the expression readable.
 drawSphere(c,cx-22,cy-55,27,22,"#fff0df","#fff8ee",a.light);
 drawSphere(c,cx+22,cy-55,27,22,"#fff0df","#fff8ee",a.light);
 c.save();c.fillStyle="rgba(92,65,52,.38)";
 for(const side of [-1,1])for(let i=0;i<3;i++)ell(c,cx+side*(42+i*5),cy-48+(i%2)*8,1.8,1.8,c.fillStyle);
 c.restore();
 c.save();c.strokeStyle="rgba(72,49,39,.32)";c.lineWidth=3;c.lineCap="round";
 for(const side of [-1,1]){
  c.beginPath();c.moveTo(cx+side*54,cy-145);c.quadraticCurveTo(cx+side*39,cy-154,cx+side*25,cy-145);c.stroke();
 }
 c.restore();
 const blink=action==="pet"||Math.sin(phase*3.1)>.985;
 for(const dx of [-39,39])drawEye(c,cx+dx,cy-122,blink);
 // A warm, subtle blush adds expression without flattening the fur shading.
 c.save();c.globalAlpha=action==="pet"?.42:.2;
 ell(c,cx-69,cy-75,15,8,"#ef9b91");ell(c,cx+69,cy-75,15,8,"#ef9b91");c.restore();
 drawFurStrokes(c,cx-8,cy-8,-1,"#fff");drawFurStrokes(c,cx+8,cy-8,1,"#fff");
 if(a.kind==="bird")poly(c,[[cx-17,cy-72],[cx+17,cy-72],[cx,cy-38]],"#f2a94d");
 else{
  drawSphere(c,cx,cy-57,10,7,a.dark,a.light,a.dark);
  if(action==="bark"){
   drawSphere(c,cx,cy-38,15,19,"#542d36","#9a5964","#301e2a");
   ell(c,cx,cy-29,7,5,"#ef8fa4");
  }else{
   c.strokeStyle=a.dark;c.lineWidth=3;c.beginPath();c.moveTo(cx,cy-50);c.lineTo(cx,cy-37);c.quadraticCurveTo(cx-12,cy-25,cx-21,cy-37);c.moveTo(cx,cy-37);c.quadraticCurveTo(cx+12,cy-25,cx+21,cy-37);c.stroke();
  }
 }
 // Hoodie: shaped garment, sleeves, hood and stitched pocket.
 if(body?.id==="mint_hoodie"){
  poly(c,[[cx-90,cy+4],[cx-62,cy-10],[cx+62,cy-10],[cx+90,cy+4],[cx+108,cy+139],[cx+72,cy+154],[cx-72,cy+154],[cx-108,cy+139]],"#65c6aa","#317c70");
  ell(c,cx,cy+2,43,30,"#4ca88f","#d4fff0");rr(c,cx-36,cy+100,72,30,10);c.fillStyle="#4a9e89";c.fill();c.strokeStyle="#d4fff0";c.lineWidth=3;c.stroke();
  c.strokeStyle="#d4fff0";c.lineWidth=4;c.beginPath();c.moveTo(cx-18,cy+50);c.lineTo(cx-18,cy+93);c.moveTo(cx+18,cy+50);c.lineTo(cx+18,cy+93);c.stroke();
  // Natural fabric tension radiates from the pocket and gathers at the elbows.
  c.save();c.strokeStyle="rgba(28,104,89,.38)";c.lineWidth=2.4;c.lineCap="round";
  for(const side of [-1,1]){
   c.beginPath();c.moveTo(cx+side*43,cy+52);c.quadraticCurveTo(cx+side*57,cy+68,cx+side*66,cy+91);c.stroke();
   c.beginPath();c.moveTo(cx+side*75,cy+119);c.quadraticCurveTo(cx+side*88,cy+129,cx+side*91,cy+140);c.stroke();
  }
  c.strokeStyle="rgba(232,255,248,.52)";c.lineWidth=1.5;
  c.beginPath();c.moveTo(cx-26,cy+108);c.quadraticCurveTo(cx,cy+101,cx+26,cy+108);c.stroke();
  c.restore();
 }
 // Neckwear is a fitted band PLUS a visible draped garment front, never a floating stripe.
 if(neck){
  const style=CLOTHES[neck.id]??CLOTHES.blue_collar;
  rr(c,cx-63,cy-9,126,34,14);c.fillStyle=style.color;c.fill();c.strokeStyle=style.trim;c.lineWidth=5;c.stroke();
  if(neck.id==="cozy_scarf"){
   poly(c,[[cx-48,cy+10],[cx+43,cy+10],[cx+34,cy+93],[cx+8,cy+108],[cx-16,cy+84]],style.color,"#75452f");
   drawFabricWeave(c,cx-48,cy+10,91,98,style.trim);
   poly(c,[[cx-40,cy+19],[cx+35,cy+19],[cx+31,cy+30],[cx-36,cy+30]],style.trim);
   for(let i=0;i<4;i++){c.strokeStyle="rgba(255,238,214,.8)";c.lineWidth=3;c.beginPath();c.moveTo(cx-28+i*17,cy+43);c.lineTo(cx-25+i*17,cy+76);c.stroke();}
   c.fillStyle=style.trim;for(let i=0;i<4;i++)c.fillRect(cx-10+i*7,cy+98,3,13);
  }else if(neck.id==="rose_bow"){
   poly(c,[[cx-7,cy+4],[cx-46,cy-15],[cx-42,cy+31]],style.color,style.trim);poly(c,[[cx+7,cy+4],[cx+46,cy-15],[cx+42,cy+31]],style.color,style.trim);ell(c,cx,cy+6,10,10,style.trim);
  }else{ell(c,cx,cy+7,7,7,style.trim);}
 }
 if(head?.id==="star_crown"){poly(c,[[cx-55,cy-194],[cx-40,cy-250],[cx-10,cy-214],[cx+10,cy-262],[cx+32,cy-213],[cx+53,cy-244],[cx+56,cy-194]],"#edc65e","#fff0ae");rr(c,cx-55,cy-200,110,15,7);c.fillStyle="#edc65e";c.fill();c.strokeStyle="#fff0ae";c.lineWidth=4;c.stroke();}
 c.restore();
}
function drawHeart(c,x,y,size,color){
 c.save();c.translate(x,y);c.scale(size/24,size/24);c.beginPath();c.moveTo(0,9);c.bezierCurveTo(-22,-5,-12,-19,0,-8);c.bezierCurveTo(12,-19,22,-5,0,9);c.closePath();c.fillStyle=color;c.fill();c.restore();
}
function drawSpeechBubble(c,text){
 c.save();
 rr(c,386,190,158,62,18);c.fillStyle="#fff";c.fill();c.strokeStyle="rgba(28,42,63,.18)";c.lineWidth=2;c.stroke();
 poly(c,[[410,248],[426,248],[412,266]],"#fff");
 c.fillStyle="#27344a";c.font="900 "+fit(c,text,132,22)+"px sans-serif";c.textAlign="center";c.fillText(text,465,228);c.textAlign="left";
 c.restore();
}
function fit(ctx,t,max,size){let n=size;while(n>18){ctx.font="800 "+n+"px sans-serif";if(ctx.measureText(t).width<=max)break;n-=2;}return n;}
function renderPetCanvas(pet,{motionPhase=0,scale=1,action="idle"}={}){
 const W=960,H=600,canvas=createCanvas(Math.round(W*scale),Math.round(H*scale)),c=canvas.getContext("2d");c.scale(scale,scale);
 const a=PET_ART_SPECIES[pet.species]??PET_ART_SPECIES.dog;
 const bg=c.createLinearGradient(0,0,W,H);bg.addColorStop(0,"#101a2b");bg.addColorStop(.48,"#243b55");bg.addColorStop(1,"#172337");c.fillStyle=bg;c.fillRect(0,0,W,H);
 const glow=c.createRadialGradient(320,300,20,320,300,360);glow.addColorStop(0,"rgba(126,161,205,.27)");glow.addColorStop(1,"rgba(126,161,205,0)");c.fillStyle=glow;c.fillRect(0,0,W,H);
 c.save();c.globalAlpha=.06;c.strokeStyle="#dcecff";for(let x=28;x<950;x+=34){c.beginPath();c.moveTo(x,28);c.lineTo(x,572);c.stroke();}for(let y=28;y<580;y+=34){c.beginPath();c.moveTo(28,y);c.lineTo(932,y);c.stroke();}c.restore();
 rr(c,18,18,924,564,28);c.strokeStyle="rgba(220,235,255,.18)";c.lineWidth=2;c.stroke();
 c.fillStyle="#9fbbdf";c.font="700 17px sans-serif";c.fillText("AVERO  /  COMPANION COLLECTION",54,62);
 c.fillStyle="#fff";c.font="800 "+fit(c,String(pet.name),410,39)+"px sans-serif";c.fillText(String(pet.name).slice(0,24),54,112);
 c.fillStyle="#a9c1df";c.font="700 15px sans-serif";c.fillText(a.name.toUpperCase()+"  •  LEVEL "+pet.level+"  •  COMPANION",56,143);
 rr(c,34,168,548,378,24);c.fillStyle="rgba(5,12,24,.25)";c.fill();c.strokeStyle="rgba(255,255,255,.08)";c.stroke();
 c.save();c.shadowColor="rgba(0,0,0,.4)";c.shadowBlur=34;drawPet(c,pet,302,377,motionPhase,action);c.restore();
 if(action==="bark"){
  const sound=pet.species==="cat"?"MEOW!":["bird","owl","phoenix"].includes(a.kind)?"TWEET!":pet.species==="frog"?"RIBBIT!":["dragon","gryphon"].includes(pet.species)?"ROAR!":"ARF ARF!";
  drawSpeechBubble(c,sound);
 }
 if(action==="pet"){
  const pulse=.9+.15*Math.sin(motionPhase);
  drawHeart(c,405,286,25*pulse,"#ff8eae");drawHeart(c,455,258,20*(1.15-pulse*.2),"#ffb1c6");drawHeart(c,500,292,16*pulse,"#ff8eae");
 }
 rr(c,608,166,316,380,23);c.fillStyle="rgba(7,14,27,.56)";c.fill();c.strokeStyle="rgba(255,255,255,.1)";c.stroke();
 c.fillStyle="#eaf1ff";c.font="800 21px sans-serif";c.fillText("COMPANION STATUS",634,207);
 const bar=(y,label,v,color)=>{c.font="700 16px sans-serif";c.fillStyle="#dbe5f5";c.fillText(label,634,y);c.textAlign="right";c.fillStyle="#a9b8ce";c.fillText(Math.round(v)+"%",870,y);c.textAlign="left";rr(c,634,y+12,236,12,6);c.fillStyle="rgba(255,255,255,.09)";c.fill();rr(c,634,y+12,236*Math.max(0,Math.min(100,v))/100,12,6);c.fillStyle=color;c.fill();};
 bar(255,"Hunger",pet.hunger,"#f0b765");bar(322,"Happiness",pet.happiness,"#ec8eaf");bar(389,"Energy",pet.energy,"#72d0b4");
 c.fillStyle="#b7c8e0";c.font="700 15px sans-serif";c.fillText("EXPERIENCE",634,454);rr(c,634,470,236,11,6);c.fillStyle="rgba(255,255,255,.1)";c.fill();rr(c,634,470,236*Math.max(0,Math.min(1,pet.xp/Math.max(1,pet.level*100))),11,6);c.fillStyle="#a18bff";c.fill();c.fillStyle="#c8d6ea";c.font="600 14px sans-serif";c.fillText(pet.xp+" / "+pet.level*100+" XP",634,510);
 c.fillStyle="#9fb4d0";c.font="500 13px sans-serif";c.fillText("A little care goes a long way.",54,566);
 return canvas;
}
export async function renderPetCard(pet,options={}){
 return renderPetCanvas(pet,options).toBuffer("image/png");
}
export async function renderAnimatedPetCard(pet,{frames=PET_ANIMATION_FRAMES,action="idle",fps=PET_ANIMATION_FPS}={}){
 const yieldToEventLoop=()=>new Promise(resolve=>setImmediate(resolve));
 const profiles=[
  {width:640,height:400,colors:192,maxBytes:7.5*1024*1024},
  {width:480,height:300,colors:128,maxBytes:7.5*1024*1024},
  {width:400,height:250,colors:96,maxBytes:7.5*1024*1024}
 ];
 const safeFps=Math.max(10,Math.min(50,Math.round(fps)));
 const delay=Math.max(20,Math.round((1000/safeFps)/10)*10);
 for(const profile of profiles){
  const count=Math.max(4,Math.min(50,Math.round(frames)));
  const rgbaFrames=[];
  for(let i=0;i<count;i++){
   const phase=i/count*Math.PI*2;
   const canvas=renderPetCanvas(pet,{motionPhase:phase,scale:profile.width/960,action});
   const c=canvas.getContext("2d");
   // Stable ambient particles drift gently instead of jumping between frames.
   for(let j=0;j<9;j++){
    const x=34+(j*97)% (profile.width-60);
    const y=30+(j*53)% (profile.height-60)+Math.sin(phase+j)*3;
    c.save();c.globalAlpha=.12+.1*Math.sin(phase+j);c.fillStyle="#e4f0ff";
    c.beginPath();c.arc(x,y,1.5+(j%3)*.45,0,Math.PI*2);c.fill();c.restore();
   }
   rgbaFrames.push(new Uint8Array(c.getImageData(0,0,profile.width,profile.height).data));
   // Canvas drawing is synchronous; yield so Discord can acknowledge incoming interactions.
   await yieldToEventLoop();
  }
  // One shared palette keeps fur and background colours stable between frames.
  const palette=quantize(rgbaFrames[0],profile.colors);
  const encoder=GIFEncoder();
  for(let i=0;i<rgbaFrames.length;i++){
   encoder.writeFrame(applyPalette(rgbaFrames[i],palette),profile.width,profile.height,{
    palette,delay,repeat:0,transparent:false
   });
   await yieldToEventLoop();
  }
  encoder.finish();
  const output=Buffer.from(encoder.bytes());
  if(output.length<=profile.maxBytes||profile===profiles[profiles.length-1])return output;
 }
 throw new Error("Pet animation could not be encoded.");
}