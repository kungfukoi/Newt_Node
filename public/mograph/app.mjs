import {outputFormat, outputResolutions, outputRatios} from "./output-format.mjs";
import {readTake,prepareFace,decodeTracks} from './runtime.mjs';
import {depthShape,defaults} from './shaper.mjs';
import {editCurve} from './curve-editor.mjs';
import {targets,bindAudio,trackOptions,trackLabel,usesAudio} from './routing.mjs';
import {editRoutes} from './route-editor.mjs';
let format=outputFormat();
let depth,curve,sounds=[],loadingAudio=false;
import {groups,names,neutral,clamp,key,pose,sample,demo,draw,deform} from './rig.mjs';
import {template,protectLids} from './motion.mjs';
import {editFX} from './fx-editor.mjs';
import {track,mesh,fit} from './tracking.mjs';
const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)];
const screen=$('#screen'),ctx=screen.getContext('2d'),view=$('#view'),dialog=$('#popup'),body=$('#body'),audio=$('#audio');
const colors=['#8eebc6','#a5b6ff','#89caff','#bbadfa','#f4b683','#de9acb','#9eaaa9'];
const groupLabels={Brows:'Wave / furrow',BrowL:'Brow L',BrowR:'Brow R'};
let face,src='/mograph/Mara.png',file='Mara',mode='Overlay',nameDevice='CPU',tracks=demo(),n=121,t=0,selection='Eyes',playing=false,loop=true,busy=false,history=[],future=[],bank=[],sound=null,toastId,now=0,startAt=0,takeId=0;
dialog.onclose=()=>{for(const v of body.querySelectorAll('video'))v.pause()};
const builtins=[
 ['Neutral',{},'M9 13h3m6 0h3M11 20h8'],
 ['Smile',{smile:85,open:10,left:14,right:14},'M8 13q2-3 4 0m6 0q2-3 4 0M9 18q6 8 12 0'],
 ['Surprise',{left:91,right:91,open:83},'M8 9h4m6 0h4M10 13h.5m9 0h.5M13 20a2 3 0 1 0 4 0a2 3 0 1 0-4 0'],
 ['Doubt',{left:90,right:-26,smile:-24,look:-55},'M7 10l5 1m6-3 4-1M9 14h2m8-1h2M11 21l8-2'],
 ['Blink',{blinkL:100,blinkR:100},'M7 13q3 3 6 0m4 0q3 3 6 0M12 20h6'],
 ['Frown',{smile:-83,left:-20,right:-20,furrow:84},'M7 10l5 2m6 0 5-2M9 15h1m10 0h1M10 22q5-5 10 0']
];
function toast(s){clearTimeout(toastId);$('#toast').textContent=s;$('#toast').hidden=false;toastId=setTimeout(()=>$('#toast').hidden=true,4300)}
function pop(title,html){pause();$('#title').textContent=title;body.innerHTML=html;if(!dialog.open)dialog.showModal()}
function report(e){busy=false;$('#device').disabled=false;$('#state').textContent=face?'478 points':'No portrait';if(dialog.open)dialog.close();toast(e.message||String(e))}
function dataURL(blob){return new Promise((r,j)=>{const f=new FileReader();f.onload=()=>r(f.result);f.onerror=j;f.readAsDataURL(blob)})}
function pick(accept,callback){
 if(busy)return;
 const el=$('#chooser');el.value='';el.accept=accept;el.onchange=()=>{if(el.files[0])Promise.resolve().then(()=>callback(el.files[0])).catch(report)};el.click();
}
async function loadFace(url,label,device=nameDevice){
 if(busy)return;pause();busy=true;$('#device').disabled=true;$('#state').textContent='Detecting face…';
 try{
   const next=await prepareFace(url,device,depth);
   nameDevice=device;face=next;adjustDepth();file=label;src=url;
   $('#file').textContent=label;$('#portrait').src=src;
   $('#meta').textContent=face.img.width+' × '+face.img.height;
   $('#timing').textContent=device+' · '+face.ms.toFixed(1)+' ms detection';
   $('#state').textContent='478 points';resize();
 }catch(e){
   $('#device').value=nameDevice;
   throw Error(device==='GPU'?'GPU detection failed. Choose CPU or try a closer portrait.':e.message);
 }finally{busy=false;$('#device').disabled=false}
}
function resize(){
 if(!face)return;
 const w=Math.max(10,view.clientWidth-16),h=Math.max(10,view.clientHeight),box=fit(mode==='Brows'?{width:1.8,height:1}:format,w,h);
 const ratio=Math.min(2,window.devicePixelRatio,1200/Math.max(box.w,box.h));
 screen.width=Math.round(box.w*ratio);screen.height=Math.round(box.h*ratio);
 screen.style.width=box.w+'px';screen.style.height=box.h+'px';paint();
}
new ResizeObserver(resize).observe(view);
let handles=[],sculpt;
function paint(){
 if(!face)return;
 const p=pose(tracks,t);
 if(mode!=='Brows')return draw(ctx,face.base,p,mode,mesh,face.img,fit(face.img,screen.width,screen.height));
 const {width:W,height:H}=screen,base=face.base;
 const mid=k=>(base[33][k]+base[263][k])/2,iod=Math.hypot(...[0,1].map(k=>(base[263][k]+base[362][k]-base[33][k]-base[133][k])/2));
 const w=W/(2.65*Math.max(iod,.001)),x=W/2-mid(0)*w,y=H*.62-mid(1)*w;
 draw(ctx,base,p,'Overlay',mesh,face.img,{x,y,w,h:w*face.img.height/face.img.width});
 const points=deform(base,p);handles=[];
 const r=8*W/screen.clientWidth;
 for(const [i,side] of ['R','L'].entries()){
   if(!i&&tracks.link&&tracks.link!=='off')continue;
   for(const [j,id] of ['inner','arch','tail'].entries()){
     const pt=points[(i?[336,334,300]:[107,105,70])[j]],u=x+pt[0]*w,v=y+pt[1]*w;
     handles.push({u,v,g:'Brow'+side,k:id+side,r,scale:.15*iod*w});
     ctx.beginPath();ctx.arc(u,v,r,0,Math.PI*2);ctx.fillStyle=colors[i?2:3];ctx.strokeStyle='#191d26';ctx.lineWidth=r*.23;ctx.fill();ctx.stroke();
   }
 }
}
function hit(e){
 if(mode!=='Brows'||busy)return;
 const b=screen.getBoundingClientRect(),x=(e.clientX-b.x)*screen.width/b.width,y=(e.clientY-b.y)*screen.height/b.height;
 return handles.find(h=>Math.hypot(h.u-x,h.v-y)<h.r*2);
}
screen.onpointerdown=e=>{
 const h=hit(e);if(!h||e.button!==0)return;
 record();selection=h.g;screen.setPointerCapture(e.pointerId);
 sculpt={...h,y:e.clientY,value:sample(tracks[h.g],t,h.g)[h.k]};
};
screen.onpointermove=e=>{
 screen.style.cursor=sculpt||hit(e)?'ns-resize':'default';
 if(!sculpt)return;
 const {y,g,k,value,scale}=sculpt;
 put(g,{...sample(tracks[g],t,g),[k]:value+(y-e.clientY)*screen.height/screen.clientHeight*100/scale});
 timeline();sync();
};
screen.onlostpointercapture=screen.onpointerup=()=>{sculpt=null};
function switchMode(v){
 mode=v;all('.tabs button').forEach(b=>b.classList.toggle('selected',b.textContent===v));
 $('#hint').textContent={Brows:'Drag a brow handle up or down to key its shape',Overlay:'Static portrait · animated landmarks',Rig:'3D landmark mesh',Control:'68 points + pupils · experimental',Source:'Original image'}[v];
 document.body.classList.toggle('browMode',v==='Brows');resize();
}
all('.tabs button').forEach(b=>b.onclick=()=>switchMode(b.textContent));
$('#device').onchange=()=>loadFace(src,file,$('#device').value).catch(report);
function snapshot(){return structuredClone({tracks,n,t,selection,bank})}
function record(){pause();history.push(snapshot());if(history.length>80)history.shift();future=[];buttons()}
function undo(back){
 pause();const from=back?history:future,to=back?future:history;
 if(!from.length)return;to.push(snapshot());({tracks,n,t,selection,bank}=from.pop());refresh();
}
$('#undo').onclick=()=>undo(true);$('#redo').onclick=()=>undo(false);
function put(g,v,ease){
 const ks=tracks[g],old=ks.find(k=>k.t===t);
 const bounded={};
 for(const [id,[label,min,max=100]] of Object.entries(groups[g]))bounded[id]=clamp(Math.round(Number(v[id])||0),min,max);
 if(old){old.v=bounded;if(ease)old.ease=ease}
 else{ks.push(key(t,bounded,ease||'Smooth'));ks.sort((a,b)=>a.t-b.t)}
}
function applyPose(p){
 record();for(const g of names.filter(g=>g!=='Head'))put(g,{...neutral,...p});refresh();
}
function palette(){
 $('#presets').replaceChildren();
 for(const [name,v,path] of [...builtins,...bank]){
   const b=document.createElement('button');
   b.innerHTML='<svg viewBox="0 0 30 30"><path d="M4 13C4 5 10 3 15 3S26 5 26 13C26 21 20 27 15 27S4 21 4 13Z"/><path d="'+(path||'M9 13h3m6 0h3M11 19q4 3 8 0')+'"/></svg>';
   b.append(document.createTextNode(name));b.title=name+' · key eyes, brows and mouth';b.onclick=()=>applyPose(v);
   $('#presets').append(b);
 }
}
function addPose(v,label){
 const name=window.prompt('Expression name',label)?.trim().slice(0,30);
 if(name){record();bank.push([name,v]);palette()}
}
$('#capture').onclick=()=>{pause();const {fx,...p}=pose(tracks,t);addPose(p,'Pose '+(bank.length+1))};
$('#reference').onclick=()=>pick('image/png,image/jpeg,image/webp',async f=>{
 pause();busy=true;
 try{const ref=await track(await dataURL(f),nameDevice);addPose(ref.values,f.name.split('.')[0])}finally{busy=false}
});
function buttons(){
 $('#undo').disabled=!history.length;$('#redo').disabled=!future.length;
 const current=tracks[selection].find(k=>k.t===t);
 $('#ease').value=current?.ease||'Smooth';$('#delete').disabled=$('#ease').disabled=!current;
 for(const g of names){
  const b=$('#key'+g),on=tracks[g].some(k=>k.t===t);
  b.textContent=on?'◆':'◇';b.classList.toggle('on',on);
 }
}
const fields=[];
for(const [i,g] of names.entries()){
 const el=document.createElement('div');el.className='grp';el.style.setProperty('--color',colors[i]);
 el.dataset.group=g;
 el.innerHTML='<div class="eyebrow">'+(g==='Brows'?'Brows':groupLabels[g]||g)+'<button class="key" title="Add or remove '+g+' key" id="key'+g+'">◇</button></div>';
 if(g==='Eyes'){
   const bar=document.createElement('label');bar.className='row browTools';
   bar.innerHTML='Blinking <select id="blinkMode" aria-label="Blinking"><option value="auto">Keys first</option><option value="open">Keep open</option><option value="fx">Allow FX</option></select>';
   bar.title='Keys first protects keyed eyelids from Motion FX. Keep open overrides blink keys and audio and corrects fal video locally. Allow FX lets templates add blinks.';
   el.append(bar);
 }
 if(g==='Brows'){
   const bar=document.createElement('div');bar.className='row browTools';
   bar.innerHTML='<button id="shape">Shape brows</button><select aria-label="Brow symmetry" id="link"><option value="off">Independent</option><option value="mirror">Mirror L → R</option><option value="opposite">Opposite L → R</option></select>';
   el.append(bar);
 }
 for(const [id,[label,min,max=100]] of Object.entries(groups[g])){
  const row=document.createElement('div');row.className='control';
  row.innerHTML='<label for="'+id+'">'+label+'</label><input type="range" id="'+id+'" min="'+min+'" max="'+max+'"><input aria-label="'+label+' value" type="number" class="num" min="'+min+'" max="'+max+'">';
  const [slider,num]=row.querySelectorAll('input');fields.push({id,slider,num,min,max});
  let editing=false;
  const change=v=>{
    if(!editing){record();editing=true}selection=g;
    put(g,{...sample(tracks[g],t,g),[id]:+v});timeline();sync();
  };
  slider.oninput=()=>change(slider.value);slider.onchange=slider.onblur=()=>editing=false;
  num.onchange=()=>{change(num.value);editing=false;num.value=slider.value};num.onfocus=()=>pause();
  row.querySelector('label').ondblclick=()=>{change(0);editing=false};
  el.append(row);
 }
 $('#sliders').append(el);
 $('#key'+g).onclick=()=>{selection=g;if(tracks[g].some(k=>k.t===t))removeKey();else{record();put(g,sample(tracks[g],t,g));refresh()}};
}
$('#shape').onclick=()=>switchMode(mode==='Brows'?'Overlay':'Brows');
$('#blinkMode').onchange=e=>{record();tracks.blinkMode=e.target.value;refresh()};
$('#link').onchange=e=>{record();tracks.link=e.target.value;refresh()};
function removeKey(){
 if(!tracks[selection].some(k=>k.t===t))return;
 record();tracks[selection]=tracks[selection].filter(k=>k.t!==t);refresh();
}
$('#keyAll').onclick=()=>{record();for(const g of names)put(g,sample(tracks[g],t,g));refresh()};
$('#delete').onclick=removeKey;
$('#ease').onchange=e=>{record();tracks[selection].find(k=>k.t===t).ease=e.target.value;sync()};
$('#length').onchange=e=>{
 record();const next=Number(e.target.value);
 for(const g of names){
  const a=new Map();for(const k of tracks[g]){k.t=Math.round(k.t*(next-1)/(n-1));a.set(k.t,k)}
  tracks[g]=[...a.values()];
 }
 for(const fx of tracks.fx||[]){fx.start=Math.round(fx.start*(next-1)/(n-1));fx.end=Math.round(fx.end*(next-1)/(n-1))}
 t=Math.round(t*(next-1)/(n-1));n=next;refresh();
};
$('#clear').onclick=()=>{record();tracks={blinkMode:tracks.blinkMode,routes:tracks.routes,...Object.fromEntries(names.map(g=>[g,[]]))};t=0;refresh()};
$('#demo').onclick=()=>{record();n=121;t=0;tracks={...demo(),blinkMode:tracks.blinkMode,routes:tracks.routes};refresh()};
function sync(){
 const v=pose(tracks,t);
 for(const {id,slider,num,min,max} of fields){
   if(id==='blinkL'||id==='blinkR')slider.disabled=num.disabled=tracks.blinkMode==='open';
   const value=Math.round(v[id]);slider.value=value;if(document.activeElement!==num)num.value=value;
   slider.style.setProperty('--a',(Math.min(value,0)-min)/(max-min)*100+'%');
   slider.style.setProperty('--b',(Math.max(value,0)-min)/(max-min)*100+'%');
 }
 $('#tc').textContent='00:'+String(Math.floor(t/24)).padStart(2,'0')+':'+String(t%24).padStart(2,'0');
 $('#frame').textContent='F '+t+' / '+(n-1);
 $('#head').style.left=t/(n-1)*100+'%';
 all('.diamond').forEach(b=>b.classList.toggle('active',+b.dataset.t===t&&b.dataset.g===selection));
 all('.lane').forEach(l=>l.classList.toggle('active',l.dataset.g===selection));
 buttons();paint();
}
function timeline(){
 $('#length').value=n;
 const grid=$('#grid'),keys=$('#keys');
 grid.style.setProperty('--step',100*12/(n-1)+'%');
 $('#labels').innerHTML='<div class="label">Animation</div>'+[...names,'Audio'].map((g,i)=>'<div style="--color:'+colors[i]+'"><b></b>'+(groupLabels[g]||g)+'</div>').join('');
 let html='<div class="ruler">';
 for(let i=0;i<n;i+=24)html+='<span style="left:'+i*100/(n-1)+'%">'+i/24+'s</span>';
 html+='</div>';
 for(const [i,g] of names.entries()){
   html+='<div class="lane" data-g="'+g+'" style="--color:'+colors[i]+'">';
   for(const k of tracks[g])html+='<button class="diamond" title="'+g+' · Frame '+k.t+' · '+k.ease+'" data-t="'+k.t+'" data-g="'+g+'" style="left:'+k.t*100/(n-1)+'%"></button>';
   html+='</div>';
 }
 if(tracks.fx?.length){
   $('#labels').lastElementChild.before(Object.assign(document.createElement('div'),{textContent:'Motion FX'}));
   html+='<div class="lane fxLane">'+tracks.fx.map((f,i)=>'<button data-fx="'+i+'" title="'+template(f.motion).title+'" style="top:'+100*i/tracks.fx.length+'%;height:'+100/tracks.fx.length+'%;left:'+100*f.start/n+'%;width:'+100*(f.end-f.start+1)/n+'%;opacity:'+(f.enabled?1:.35)+'">'+(tracks.fx.length===1?template(f.motion).title:'')+'</button>').join('')+'</div>';
 }
 keys.innerHTML=html+'<div class="lane"><canvas id="waveform" width="1600" height="32"></canvas></div>';
 waveform();
}
function fxEditor(index=-1,audioDriven=false){
 if(!face||busy)return;
 editFX({tracks,sounds,face,n,index,pop,audioDriven,save:fx=>{
   record();tracks.fx??=[];
   if(!fx)tracks.fx.splice(index,1);
   else if(index<0)tracks.fx.push(fx);else tracks.fx[index]=fx;
   if(fx){
     if(t<fx.start||t>=fx.end)t=fx.start;
     if(mode==='Source')switchMode('Rig');
   }
   refresh();toast(fx?'Motion layer saved. Press Space to play.':'Motion layer removed.');
 }});
}
$('#addFx').onclick=()=>fxEditor();
function refresh(){
 const missing=bindAudio(tracks,sounds,n);
 const routes=tracks.routes||[];
 const effects=(tracks.fx||[]).filter(usesAudio);
 $('#routingCount').textContent=(routes.length+effects.length)||'＋';
 const summary=$('#routingSummary');
 summary.replaceChildren();
 const describe=(item,label)=>{
   const row=document.createElement('button');
   row.type='button';row.className='routeLink';
   const src=sounds.find(s=>s.id===item.track);
   const name=src?.label.split(' · ').slice(1).join(' · ')||trackLabel(item.track);
   for(const text of [name,'→',label]){
     const span=document.createElement('span');span.textContent=text;row.append(span);
   }
   row.title=(src?.label||trackLabel(item.track))+' → '+label;
   if(!item.enabled)row.classList.add('routeMuted');
   row.onclick=()=>$('#routingButton').click();summary.append(row);
 };
 for(const route of routes)describe(route,targets[route.target].label);
 for(const effect of effects)describe(effect,template(effect.motion).title);
 if(missing.length&&!loadingAudio){
   const note=document.createElement('div');note.className='routing-warning';
   note.textContent='Reconnect '+missing.join(', ')+' or mute its assignments.';summary.append(note);
 }
 const drivenJaw=tracks.modulation.some(m=>m.target==='open'&&!m.add);
 $('#drive').disabled=!sound||drivenJaw;
 $('#drive').title=drivenJaw?'Mute the jaw assignment in Audio routing first.':'Create jaw keys from the track selected in Listen.';
 $('#blinkMode').value=tracks.blinkMode||'auto';
 $('#link').value=tracks.link||'off';
 const linked=$('#link').value!=='off';
 all('[data-group="BrowR"] input,[data-group="BrowR"] button').forEach(el=>el.disabled=linked);
 const layers=$('#layers');layers.replaceChildren();
 for(const [index,f] of (tracks.fx||[]).entries()){
   const row=document.createElement('div');row.className='layer';
   const toggle=document.createElement('input');toggle.type='checkbox';toggle.checked=f.enabled;toggle.title='Enable layer';
   toggle.onchange=()=>{record();f.enabled=toggle.checked;refresh()};
   const edit=document.createElement('button');edit.textContent=f.motion==='eyebrow_wave_wink'&&(f.secondary===0||protectLids(tracks))?'Eyebrow Wave · no wink':template(f.motion).title;
   if(usesAudio(f)&&!tracks.signals[f.track])edit.textContent+=' · needs audio';
   edit.onclick=()=>fxEditor(index);row.append(toggle,edit);layers.append(row);
 }
 palette();timeline();sync();
}
const grid=$('#grid');let drag=null;
function frameAt(e){const box=grid.getBoundingClientRect();return Math.round(clamp((e.clientX-box.left)/box.width)*(n-1))}
grid.onpointerdown=e=>{
 if(e.button!==0)return;
 if(e.target.dataset.fx!=null){fxEditor(+e.target.dataset.fx);return}
 pause();grid.setPointerCapture(e.pointerId);
 const k=e.target.closest('.diamond'),g=e.target.closest('.lane')?.dataset.g;
 if(g)selection=g;
 t=k?+k.dataset.t:frameAt(e);drag={key:k?tracks[g].find(a=>a.t===t):null,x:e.clientX,moved:false};
 sync();
};
grid.onpointermove=e=>{
 if(!drag)return;
 const next=frameAt(e);
 if(drag.key){
   if(!drag.moved&&Math.abs(e.clientX-drag.x)<4)return;
   if(tracks[selection].some(k=>k.t===next&&k!==drag.key))return;
   if(!drag.moved){record();drag.moved=true}
   drag.key.t=next;tracks[selection].sort((a,b)=>a.t-b.t);timeline();
 }
 t=next;sync();
};
grid.onlostpointercapture=grid.onpointerup=()=>{drag=null};
grid.ondblclick=e=>{
 const g=e.target.closest('.lane')?.dataset.g;if(!g||e.target.closest('.diamond'))return;
 record();selection=g;put(g,sample(tracks[g],t,g));refresh();
};
function pause(){playing=false;audio.pause();$('#play').textContent='▶';takeId++}
function seek(f){pause();t=clamp(f,0,n-1);sync()}
function soundStart(){if(sound&&t/24<audio.duration){audio.currentTime=t/24;audio.play().catch(()=>{})}}
function play(){
 if(playing)return pause();if(t>=n-1)t=0;playing=true;
 $('#play').textContent='Ⅱ';const run=++takeId;now=performance.now();startAt=t;soundStart();
 function step(ts){
   if(run!==takeId||!playing)return;
   let frame=startAt+Math.floor(Math.max(0,ts-now)*24/1000);
   if(frame>=n){
     if(!loop)return seek(n-1);
     startAt=frame=0;now=ts;audio.pause();soundStart();
   }
   if(frame!==t){t=frame;sync()}requestAnimationFrame(step);
 }
 requestAnimationFrame(step);
}
$('#play').onclick=play;$('#rewind').onclick=()=>seek(0);
$('#loop').onclick=e=>{loop=!loop;e.target.classList.toggle('accent',loop)};
function neighbor(dir){const a=names.flatMap(g=>tracks[g]).map(k=>k.t).filter(f=>(f-t)*dir>0);seek(dir>0?Math.min(n-1,...a):Math.max(0,...a))}
$('#prev').onclick=()=>neighbor(-1);$('#next').onclick=()=>neighbor(1);
window.onkeydown=e=>{
 if(dialog.open||busy||(/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)&&e.target.type!=='range'))return;
 if(e.target.type==='range'&&['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
 if(e.key===' '){e.preventDefault();play()}
 if(e.key==='Home')seek(0);
 if(e.key==='End')seek(n-1);
 if(e.key==='ArrowLeft')seek(t-1);
 if(e.key==='ArrowRight')seek(t+1);
 if(e.key==='Delete')removeKey();
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undo(!e.shiftKey)}
};
function setSound(item){
 pause();sound=item;audio.removeAttribute('src');if(sound)audio.src=item.url;

 $('#loadedAudio').hidden=!sounds.length;
 $('#sound').hidden=!!sounds.length;
 $('#monitor').value=item?.id||'mute';
 $('#monitor').title=item?.label||'Muted';
 refresh();
}
function waveform(){
 const c=$('#waveform');if(!c)return;const a=c.getContext('2d');a.clearRect(0,0,c.width,c.height);
 if(!sound)return;
 a.fillStyle='#91c9d4';
 for(let i=0;i<n;i++){let h=1+sound.energy[i]*30;a.fillRect(i*1600/n,16-h/2,1600/n-2,h)}
}
$('#drive').onclick=()=>{
 if(!sound)return;
 record();const source=tracks.Mouth;tracks.Mouth=[];
 for(let i=0;i<n;i+=2){
   const amount=sound.energy[i]*.65+(sound.energy[i+1]||0)*.35;
   tracks.Mouth.push(key(i,{...sample(source,i,'Mouth'),open:Math.round(85*amount)}));
 }
 selection='Mouth';refresh();toast('Jaw keyed to audio volume. Undo to restore the previous mouth track.');
};

function adjustDepth(){
 const value=Number($('#relief').value);
 $('#depthValue').value=value.toFixed(2)+'×';
 if(!face)return;
 face.base=depthShape(face.original,face.depth,value,$('#invertDepth').checked);
 paint();
}
$('#relief').oninput=$('#invertDepth').onchange=adjustDepth;
$('#outputAudio').onchange=e=>{
 const chosen=sounds.find(s=>s.id===e.target.value);
 $('#outputAudio').title=chosen?.label||'Silent';
 if(chosen)setSound(chosen);
};
$('#monitor').onchange=e=>setSound(sounds.find(s=>s.id===e.target.value));
$('#routingButton').onclick=()=>editRoutes({tracks,sounds,n,record,pop,refresh,fxEditor,monitor:sound?.id});
$('#curve').onclick=()=>editCurve({pop,tracks,n,sounds,curve:{track:sound?.id,...curve},save:(opts,g,keys)=>{
 record();curve=opts;selection=g;tracks[g]=keys;
 dialog.close();refresh();toast('Curve applied to '+groups[g][opts.target][0]+'. Undo to restore keys.');
}});
window.initializeMoGraph=async ({take,portrait,format:initialFormat,depth:map,audioTracks=[],outputAudio="",results,selectedResult,onClose})=>{
 $('#cancel').onclick=()=>onClose();
 const ratioSelect=$('#outputRatio'),resolutionSelect=$('#outputResolution');
 format=outputFormat(initialFormat);
 ratioSelect.replaceChildren(...outputRatios.map(value=>new Option(value,value)));
 resolutionSelect.replaceChildren(...outputResolutions.map(value=>new Option(value,value)));
 ratioSelect.value=format.ratio;resolutionSelect.value=format.resolution;
 function updateFormat(){
   format=outputFormat({ratio:ratioSelect.value,resolution:resolutionSelect.value});
   $('#outputDimensions').textContent=format.width+' × '+format.height+' · 24 fps';
   resize();
 }
 ratioSelect.onchange=resolutionSelect.onchange=updateFormat;
 updateFormat();
 $('#apply').onclick=()=>{
   if(busy||!face)return;
   const state=snapshot();state.monitor=sounds.length?sound?.id||'mute':undefined;
   onClose({...state,device:nameDevice,amount:Number($('#relief').value),invert:$('#invertDepth').checked,curve},sounds.length?$('#outputAudio').value:outputAudio,{ratio:format.ratio,resolution:format.resolution});
 };
 $('#results').textContent='Results ('+results.length+')';
 $('#results').onclick=()=>{
   pop('MoGraph results',results.length?'<video id="comparison" controls playsinline loop></video><div class="actions" id="clips"></div>':'<p>Apply your take, choose an output on MoGraph and click Run. Videos from this node will appear here.</p>');
   results.forEach((r,i)=>{
    const b=document.createElement('button');b.textContent=(i+1)+' · '+(r.label||'Video');
    b.onclick=()=>{$('#comparison').src=r.url;$('#comparison').play().catch(()=>{})};
    $('#clips').append(b);
   });
   ($('#clips')?.children[selectedResult]||$('#clips')?.lastChild)?.click();
 };
 try{
   const state=readTake(take,audioTracks);
   ({tracks,n,t,selection,bank}=state);
   curve=state.curve||defaults;
   depth=map;
   $('#depthState').textContent=depth?'Connected map · white is near':'Face mesh · connect a Depth image for custom relief';
   $('#invertDepth').disabled=!depth;$('#invertDepth').checked=!!state.invert;
   $('#relief').value=state.amount;
   $('#device').value=state.device;
   src=portrait;file=portrait.endsWith('/mograph/Mara.png')?'Mara · sample':'Connected portrait';
   loadingAudio=audioTracks.length>0;
   $('#apply').disabled=$('#routingButton').disabled=$('#curve').disabled=$('#addFx').disabled=loadingAudio;
   if(loadingAudio)$('#sound').textContent='Loading audio…';
   refresh();
   await loadFace(src,file,state.device);
   sounds=await decodeTracks(audioTracks);
   const output=$('#outputAudio');
   trackOptions(output,sounds,outputAudio);
   output.insertBefore(new Option('Silent',''),output.firstChild);
   output.value=outputAudio;
   output.title=output.selectedOptions[0]?.textContent||'Silent';
   trackOptions($('#monitor'),sounds);
   $('#monitor').add(new Option('Muted','mute'));
   setSound(state.monitor==='mute'?null:sounds.find(s=>s.id===state.monitor)||sounds.find(s=>s.id===outputAudio)||sounds[0]);
 }catch(e){report(e)}
 finally{
   loadingAudio=false;
   $('#apply').disabled=$('#routingButton').disabled=$('#curve').disabled=$('#addFx').disabled=false;
   if(!sounds.length)$('#sound').textContent=audioTracks.length?'Check audio inputs.':'Connect audio on MoGraph.';
   if(face)refresh();
 }
};
