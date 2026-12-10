const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = process.argv[2];
const dest = __dirname;
const engine = require(path.join(source, 'engine.js'));
let artSource = fs.readFileSync(path.join(source, 'scene.js'), 'utf8');
const replace = (needle, patch) => {
  if (!artSource.includes(needle)) throw new Error('Artwork source drift: ' + needle);
  artSource = artSource.replace(needle, patch);
};
// Collect the original artwork for each handle before the browser-specific
// accessibility wrapper, hit targets and interaction CSS enter the image.
replace('    const active = ui.drag?.key === key;', '    if (ui.capture) { ui.capture(key, x, y, art, options); return ""; }\n    const active = ui.drag?.key === key;');
replace('if (!d.birdFree) art += birdArt(654 + 14 * s.nest, 423, null);','if (!d.birdFree) { if (!ui.capture) art += birdArt(654 + 14 * s.nest, 423, null); }');
replace('    art += gate(249, dayOpen, false) + gate(658, nightOpen, true);','    if (!ui.capture) art += gate(249, dayOpen, false) + gate(658, nightOpen, true);');
replace('    art += lampStage(s, d, ui);','    if (!ui.capture) art += lampStage(s, d, ui);');
replace("let art = `<g clip-path=\"url(#left-page)\">${path(leftPage, 'url(#cold)', 'none', 0, `opacity=\"${frost * .8}\"`)}", "let art = ui.capture ? '' : `<g clip-path=\"url(#left-page)\">${path(leftPage, 'url(#cold)', 'none', 0, `opacity=\"${frost * .8}\"`)}");
replace('    art += `<g pointer-events="none">${fork(133', '    if (!ui.capture) art += `<g pointer-events="none">${fork(133');
replace('const latch = path(', 'const latch = path('); // verify the source catch still exists.
replace("        art += group(latch, 752, cy, 'scale(.5)');","        if (!ui.capture) art += group(latch, 752, cy, 'scale(.5)');");
replace('    if (!d.placed) {\n      return carry(ui, 2,', '    if (!d.placed) {\n      return carry(ui, 2,');
replace('    if (lit > 0) {\n      art += path(`M${fireSource.x}', '    if (lit > 0 && !ui.capture) {\n      art += path(`M${fireSource.x}');
replace('window.BTPScene = { surface, render,', 'window.BTPScene = { surface, render, gate, birdArt, shardArt, emberArt, wedgeArt, lampStage, fork, frostGrowth, fireCurtain, ellipse, path,');
const sandbox = { window: { BTP: engine } };
vm.runInNewContext(artSource, sandbox);
const scene = sandbox.window.BTPScene;
const assets = {};
const tiles = [[], [], [], []];
const handlePoints = [{},{},{},{}];
const names = ['Affinities', 'Reflection', 'FlameFrost', 'Empire'];
const defs = scene.surface(0).match(/<defs>[\s\S]*?<\/defs>/)[0];
const images = {};
function embed(markup) {
  return markup.replace(/href="art\/([^"]+)"/g, (_m, file) => {
    images[file] ??= fs.readFileSync(path.join(source, 'art', file)).toString('base64');
    return 'href="data:image/webp;base64,' + images[file] + '"';
  });
}
function sprite(level, key, art, box, anchor = [0, 0]) {
  const [x,y,w,h] = box;
  tiles[level].push({key,svg:embed(defs + art),x,y,w,h,dx:x-anchor[0],dy:y-anchor[1]});
}
const options = { celebrate:0, nudge:0, latch:0, transient:{}, cue:null };
for (let level=0;level<4;level++) {
  const s = engine.initial(level);
  const surface = scene.surface(level).replace(defs, '');
  const art = scene.render(level, s, engine.derive(level,s), {...options, capture(){}});
  sprite(level, 'base', surface + art,[0,0,900,600],[450,300]);
}
function handle(level, name, key, state, crop, override) {
  const s = {...engine.initial(level), ...state};
  let found;
  scene.render(level,s,engine.derive(level,s), {...options,capture(k,x,y,art,o) {
    if(k===name) found={x,y,art,o};
  }});
  if(!found) throw new Error('Missing source handle '+name);
  const {x,y,art} = found;
  handlePoints[level][key] = [x,y];
  const [dx,dy,w,h] = crop;
  sprite(level,key,art,[Math.floor(x+dx),Math.floor(y+dy),w,h], override ?? [x,y]);
}
handle(0,'nest','nest',{},[-69,-80,138,169]);
handle(0,'perch','perch',{},[-24,-22,48,44]);
handle(0,'catch','catch',{nest:1},[-36,-42,72,86]);
for(let i=0;i<=8;i++) {
  const s={nest:1,unlocked:true,door:i/8};
  handle(0,'egg-door','leftDoor'+i,s,[-164,-159,248,323],[239,359]);
  handle(0,'bird-door','rightDoor'+i,s,[-164,-159,248,323],[661,359]);
}
sprite(0,'bird',scene.birdArt(0,0,null),[-38,-53,76,87]);
sprite(0,'fly',scene.birdArt(0,0,.4),[-77,-78,154,156]);
handle(1,'left-apple','apple',{},[-72,-83,145,144]);
sprite(1,'bird',scene.birdArt(0,0,null),[-38,-53,76,87]);
sprite(1,'shard',scene.shardArt(0,0,-24,1,.6),[-50,-45,100,90]);
for(let i=0;i<=8;i++) {
  handle(1,'mirror','mirror'+i,{mirror:i/8,apple:.35},[-34,-33,140,165],[0,0]);
}
sprite(1,'stop',scene.fork(0,0,0,1,false,true),[-40,-40,80,85]);
handle(1,'latch','latch',{mirror:1,apple:.35},[-46,-55,94,105]);
handle(2,'frost-collar','coldCollar',{},[-45,-31,97,62]);
handle(2,'flame-collar','hotCollar',{},[-45,-31,97,62]);
handle(2,'ice','ice',{},[-61,-52,121,112]);
handle(2,'ice','crackedIce',{collar:1,valve:1,shard:'placed',aim:.8},[-105,-52,165,112]);
handle(2,'valve','valve',{collar:1,valve:0},[-44,-44,88,88]);
sprite(2,'shard',scene.shardArt(0,0,-24,1.15,.7),[-52,-48,104,96]);
sprite(2,'frost','<g clip-path="url(#left-page)">'+scene.path('M24 28Q220 13 450 32V578Q224 550 24 560Z','url(#cold)','none',0,'opacity=".8"')+scene.frostGrowth(1)+'</g>',[24,15,426,574],[24,15]);
sprite(2,'fire','<g clip-path="url(#right-page)">'+scene.fireCurtain(1)+'</g>',[574,15,302,231],[574,15]);
sprite(2,'beam',scene.path('M0 0L260 0','none','#ffda98',7,'opacity=".45"')+scene.path('M0 0L260 0','none','#ffe8b7',1.8,'stroke-dasharray="2 12"'),[-4,-7,268,14]);
for(let i=0;i<=8;i++) {
  sprite(3,'dayGate'+i,scene.gate(249,i/8,false),[113,238,272,278],[249,486]);
  sprite(3,'nightGate'+i,scene.gate(658,i/8,true),[522,238,272,278],[658,486]);
}
handle(3,'sun','sun',{},[-69,-67,138,134]);
handle(3,'moon','moon',{},[-69,-67,138,134]);
sprite(3,'wedge',scene.wedgeArt(0,0),[-43,-34,86,75]);
sprite(3,'wedgeSeat',scene.wedgeArt(0,0,true),[-39,-28,78,62]);
sprite(3,'ember',scene.emberArt(0,0,1.1),[-43,-43,86,86]);
for(const lit of [false,true]) {
  const s={...engine.initial(3),lamp:lit};
  sprite(3,lit?'lampOn':'lamp',scene.lampStage(s,engine.derive(3,s),{...options,capture(){}}),[148,214,348,344],[395,300]);
}
sprite(3,'fly',scene.birdArt(0,0,.4),[-77,-78,154,156]);

const size=2048;
for(let level=0;level<4;level++){
  const meta={};
  let rowY=2, x=2, rowH=0;
  let html='<!doctype html><meta charset="utf-8"><style>html,body{margin:0;width:2048px;height:2048px;overflow:hidden;background:transparent}svg{position:absolute;overflow:hidden}</style>';
  // Shelf packing, largest height first.
  for(const item of tiles[level].sort((a,b)=>b.h-a.h)){
    const {w,h,dx,dy}=item;
    if(x+w+2>size){rowY+=rowH+4;x=2;rowH=0;}
    if(rowY+h+2>size)throw new Error('Atlas overflow in '+names[level]+' on '+item.key);
    html+=`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" style="left:${x}px;top:${rowY}px" viewBox="${item.x} ${item.y} ${w} ${h}">${item.svg}</svg>`;
    meta[item.key]=[x,rowY,w,h,dx,dy];
    x+=w+4;rowH=Math.max(rowH,h);
  }
  assets[names[level]]=meta;
  fs.writeFileSync(path.join(dest,names[level]+'.html'),html);
}
fs.writeFileSync(path.join(dest,'OriginalSprites.ts'),
  'export type SpriteRect = [number, number, number, number, number, number];\n'+
  'export const originalSprites: Record<string, Record<string, SpriteRect>> = '+JSON.stringify(assets,null,2)+';\n'+
  'export const originalHandlePoints: Record<string, [number, number]>[] = '+JSON.stringify(handlePoints)+';\n');
console.log('Baked layouts:',Object.entries(assets).map(([k,v])=>k+': '+Object.keys(v).length).join(', '));
