import {layouts,channels,neutral,clamp,cloudAt,poseAt,warpPoints,warpSignals} from './warp.mjs';
import {loadWarpImage,createSurface,drawWarp} from './warp-render.mjs';
import {outputFormat,outputRatios,outputResolutions} from './output-format.mjs';
import {decodeTracks} from './runtime.mjs';
import {modes} from './shaper.mjs';

const $=id=>document.getElementById(id);
const canvas=$('screen');
const el=(tag,parent,text)=>{
  const item=document.createElement(tag);
  if (text!=null) item.textContent=text;
  parent.append(item);
  return item;
};
function button(parent,text,action,title) {
  const b=el('button',parent,text);
  b.onclick=action;
  if (title) b.title=title;
  return b;
}
function options(select,items,value) {
  select.replaceChildren();
  for (const [id,label] of items) select.add(new Option(label,id));
  select.value=value;
}
const geometry={
  rows:['Rows',0,12],columns:['Columns',1,64],radius:['Radius',0,100,.5],
  spacing:['Spacing',0,50,.5],arc:['Arc °',0,360],angle:['Angle °',-180,180],
  stagger:['Row turn °',-180,180],falloff:['Influence',1,100],delay:['Row delay (f)',0,24]
};
const motions={
  Pulse:[{}, {expand:38}, {}, {expand:-18}, {}],
  Swirl:[{}, {twist:32}, {}, {twist:-32}, {}],
  Wave:[{}, {wave:5,phase:90}, {wave:5,phase:180}, {wave:5,phase:270}, {phase:360}],
  Drift:[{}, {x:5,y:-3}, {y:4}, {x:-5,y:-3}, {}]
};
const undo=[],redo=[],audio=new Audio();
let data,image,mask,surface,signals,points,sounds=[],tracks=[],drawing;
let view='Edit',placement='Point',loop=true,playing=false,started,playback,error='';
const cloud=()=>data.clouds[data.selected];
const currentKey=()=>cloud()?.keys.find(k=>k.t===data.t);
const percent=t=>100*t/(data.n-1)+'%';

function snapshot() {
  stop();
  undo.push(structuredClone(data));
  if (undo.length>50) undo.shift();
  redo.length=0;
  $('undo').disabled=false;
  $('redo').disabled=true;
}
function change(action) {
  snapshot();
  action();
  refresh();
}
function restore(from,to) {
  if (!from.length) return;
  stop();
  to.push(data);
  data=from.pop();
  placement=null;
  refresh();
}
function selectCloud(index) {
  data.selected=index;
  placement=null;
  refresh();
}
function setView(mode) {
  view=mode;
  if (mode!=='Edit') placement=null;
  draw();
}
function place(type,x,y) {
  change(()=>{
    const name=typeof type==='string'?type:type.name;
    const next=typeof type==='string'?cloudAt(type,x,y,name):{...structuredClone(type),x,y,enabled:true};
    let i=1;
    while (data.clouds.some(c=>c.name===next.name)) next.name=name+' '+(++i);
    data.selected=data.clouds.push(next)-1;
    placement=null;
  });
}
function keyPose(v=poseAt(cloud().keys,data.t),t=data.t) {
  const c=cloud(), key=c.keys.find(k=>k.t===t);
  if (key) key.v=v;
  else {
    c.keys.push({t,v,ease:$('ease').value});
    c.keys.sort((a,b)=>a.t-b.t);
    timeline();
  }
}
function setTime(t) {
  data.t=clamp(Math.round(t),0,data.n-1);
  draw();
}
function stop() {
  playing=false;
  cancelAnimationFrame(playback);
  audio.pause();
  $('play').textContent='▶';
  $('play').ariaLabel='Play';
}
function restartAudio() {
  const track=tracks.find(s=>s.id===data.monitor);
  audio.pause();
  if (track) {
    audio.src=track.url;
    audio.currentTime=data.t/24;
    audio.play().catch(e=>{ if (e.name!=='AbortError') $('hint').textContent=e.message; });
  }
}
function tick(now) {
  if (!playing) return;
  let frame=Math.floor((now-started)*24/1000);
  if (frame>=data.n-1) {
    if (!loop) {stop();setTime(data.n-1);return;}
    started=now;
    frame=0;
    data.t=0;
    restartAudio();
  }
  if (data.t!==frame || frame===0) setTime(frame);
  playback=requestAnimationFrame(tick);
}
function togglePlay() {
  if (playing) return stop();
  if (data.t===data.n-1) data.t=0;
  playing=true;
  started=performance.now()-data.t*1000/24;
  restartAudio();
  $('play').textContent='Ⅱ';
  $('play').ariaLabel='Pause';
  playback=requestAnimationFrame(tick);
}

function draw() {
  if (!surface) return;
  const c=cloud(),key=currentKey();
  points=drawWarp(surface,data.clouds,data.t,signals,view,data.selected);
  const {ctx,x,y,w,h}=surface;
  if (view==='Edit' && (drawing||data.region.length)) {
    ctx.save();
    ctx.beginPath();
    for (const [u,v] of drawing||data.region) ctx.lineTo(x+u*w,y+v*h);
    ctx.closePath();
    ctx.setLineDash([5,4]);
    ctx.lineWidth=2;
    ctx.strokeStyle='#ffdc45';
    ctx.stroke();
    ctx.restore();
  }
  for (const b of document.querySelectorAll('#modes button')) b.classList.toggle('selected',b.textContent===view);
  for (const b of document.querySelectorAll('#presets button,#saved button,#lasso')) b.classList.toggle('chosen',!!placement&&b.layout===placement);
  $('state').textContent=view;
  $('hint').textContent=error || (view!=='Edit'?'Switch to Edit to place or move points.'
    :placement==='lasso'?'Drag around the area to deform. Release to close the boundary.'
    :placement?'Click the image to place '+(placement.name||placement)+'.'
    :'Drag center to position · Shift-drag center to key motion · Drag a dot to key it');
  $('frame').textContent=data.t+' / '+(data.n-1);
  $('head').style.left=percent(data.t);
  $('delete').disabled=!key;
  for (const id of ['key','next','prev','ease']) $(id).disabled=!c;
  if (key) $('ease').value=key.ease;
  if (!c) return;
  const pose=poseAt(c.keys,data.t);
  $('count').textContent=points.filter(p=>p.index===data.selected).length+' pts';
  for (const id of [...Object.keys(geometry),...Object.keys(channels)]) {
    const value=geometry[id]?c[id]:pose[id];
    const slider=$(id+'Range'),field=$(id+'Value');
    slider.value=value;
    if (document.activeElement!==field) field.value=Math.round(value*100)/100;
  }
}
function buildControls(parent,spec,animate) {
  for (const [id,[label,min,max,step=1]] of Object.entries(spec)) {
    const row=el('div',$(parent));
    row.className='control';
    el('span',row,label);
    const slider=el('input',row),field=el('input',row);
    slider.type='range';
    field.type='number';
    slider.id=id+'Range';
    field.id=id+'Value';
    for (const input of [slider,field]) {
      input.min=min;
      input.max=max;
      input.step=step;
      input.ariaLabel=label+(input===slider?' slider':'');
    }
    function update(input) {
      const c=cloud();
      const value=clamp(Number(input.value),min,max);
      const next=animate?value:Math.round(value/step)*step;
      if (animate) keyPose({...poseAt(c.keys,data.t),[id]:next});
      else {
        c[id]=next;
        if (id==='columns'&&!c.rows) c.rows=1;
        for (const b of $('motions').children) b.disabled=!c.rows&&b.textContent!=='Drift';
      }
      field.value=next;
      draw();
    }
    let sliding=false;
    slider.oninput=()=>{
      if (!sliding) snapshot();
      sliding=true;
      update(slider);
    };
    slider.onchange=()=>{sliding=false;};
    field.onchange=()=>{snapshot();update(field);};
    field.onkeydown=e=>{if (e.key==='Enter') field.blur();};
  }
}
function drivers() {
  $('routes').replaceChildren();
  $('route').disabled=!tracks.length;
  if (!tracks.length) el('p',$('routes'),'Connect audio inputs to drive motion.').className='note';
  for (const [i,r] of cloud().routes.entries()) {
    const group=el('div',$('routes'));
    group.className='grp';
    function select(parent,id,label,items) {
      const field=el('select',parent);
      field.ariaLabel=label+' '+(i+1);
      options(field,items,r[id]);
      field.onchange=()=>change(()=>{r[id]=field.value;});
    }
    const choices=tracks.map(t=>[t.id,t.label]);
    if (!tracks.some(t=>t.id===r.track)) choices.unshift([r.track,'Disconnected']);
    select(group,'track','Driver',choices);
    const row=el('div',group);
    row.className='row';
    select(row,'target','Target',Object.entries(channels).map(([id,[label]])=>[id,label]));
    select(row,'mode','Curve',modes.map(m=>[m,m.replaceAll('_',' ')]));
    const strength=el('label',group,'Strength');
    strength.className='row';
    const input=el('input',strength);
    input.type='number';
    input.value=r.strength;
    input.onchange=()=>change(()=>{r.strength=clamp(Number(input.value),-720,720);});
    button(group,'Remove driver',()=>change(()=>cloud().routes.splice(i,1))).className='link';
  }
}
function timeline() {
  const grid=$('grid'),labels=$('labels');
  grid.replaceChildren();
  labels.replaceChildren();
  el('div',labels,'Clouds').className='label';
  grid.style.setProperty('--step',percent(6));
  const ruler=el('div',grid);
  ruler.className='ruler';
  const monitor=sounds.find(s=>s.id===data.monitor);
  if (monitor) {
    const wave=el('canvas',ruler);
    wave.width=data.n-1;
    wave.height=30;
    const ctx=wave.getContext('2d');
    ctx.fillStyle='#386459';
    monitor.energy.forEach((v,i)=>ctx.fillRect(i,30,1,-v*30));
  }
  for (let t=0;t<data.n;t+=24) el('span',ruler,t/24+'s').style.left=percent(t);
  data.clouds.forEach((c,index)=>{
    const active=index===data.selected?' active':'';
    button(labels,c.name,()=>selectCloud(index)).className=active;
    const lane=el('div',grid);
    lane.className='lane'+active;
    lane.dataset.index=index;
    for (const k of c.keys) {
      if (k.t>=data.n) continue;
      const dot=el('button',lane);
      dot.title=c.name+' · '+k.t;
      dot.className='diamond';
      dot.style.left=percent(k.t);
      dot.dataset.time=k.t;
    }
  });
  el('div',grid).id='head';
}
$('grid').onpointerdown=e=>{
  if (!surface || e.button!==0) return;
  e.preventDefault();
  stop();
  const grid=$('grid'),rect=grid.getBoundingClientRect();
  const frame=event=>clamp(Math.round((event.clientX-rect.left)/rect.width*(data.n-1)),0,data.n-1);
  const lane=e.target.closest('.lane');
  if (lane) selectCloud(Number(lane.dataset.index));
  const key=e.target.dataset.time!=null && cloud()?.keys.find(k=>k.t===Number(e.target.dataset.time));
  setTime(key?key.t:frame(e));
  grid.setPointerCapture(e.pointerId);
  let moved=false;
  grid.onpointermove=event=>{
    const t=frame(event);
    if (key) {
      if (cloud().keys.some(k=>k.t===t)) return;
      if (!moved) snapshot();
      moved=true;
      key.t=t;
      cloud().keys.sort((a,b)=>a.t-b.t);
      timeline();
    }
    setTime(t);
  };
  grid.onlostpointercapture=()=>{grid.onpointermove=null;};
};

function cursor(e) {
  const rect=canvas.getBoundingClientRect();
  const scale=Math.min(rect.width/canvas.width,rect.height/canvas.height);
  return {
    x:(e.clientX-rect.left-rect.width/2)/scale+canvas.width/2-surface.x,
    y:(e.clientY-rect.top-rect.height/2)/scale+canvas.height/2-surface.y,scale
  };
}
canvas.onpointerdown=e=>{
  if (!surface || view!=='Edit' || e.button!==0) return;
  stop();
  const {x,y,scale}=cursor(e), {w,h}=surface;
  if (x<0||y<0||x>w||y>h) return;
  if (placement==='lasso') {
    drawing=[[x/w,y/h]];
    canvas.setPointerCapture(e.pointerId);
    canvas.onpointermove=event=>{
      const next=cursor(event);
      const [u,v]=drawing.at(-1);
      if (Math.hypot(next.x-u*w,next.y-v*h)<2) return;
      drawing.push([clamp(next.x/w,0,1),clamp(next.y/h,0,1)]);
      draw();
    };
    canvas.onlostpointercapture=()=>{
      canvas.onpointermove=null;
      const region=drawing;
      drawing=null;
      placement=null;
      if (region.length>=3) change(()=>{data.region=region;});
      else draw();
    };
    return;
  }
  if (placement) return place(placement,x/w,y/h);
  let pin,nearest=12/scale;
  for (const p of points) {
    const d=Math.hypot(x-p.u,y-p.v);
    if (d<nearest) {nearest=d;pin=p;}
  }
  if (!pin) return place('Point',x/w,y/h);
  selectCloud(pin.index);
  const c=cloud(),origin={x:c.x,y:c.y};
  // Delayed rows sample earlier poses. Key the pose that drives the visible pin.
  const keyTime=data.t-Math.max(0,pin.row-1)*c.delay;
  if (keyTime<0) {
    $('hint').textContent='Scrub forward past the row delay to key this point.';
    return;
  }
  const original=poseAt(c.keys,keyTime);
  const reposition=!pin.row && !e.shiftKey;
  const suffix=pin.row?pin.pin:'';
  const unit=Math.min(w,h)/100;
  let moved=false;
  canvas.setPointerCapture(e.pointerId);
  canvas.onpointermove=event=>{
    const to=cursor(event);
    if (!moved) {
      if (Math.hypot(to.x-x,to.y-y)*scale<2) return;
      snapshot();
      moved=true;
    }
    if (reposition) {
      c.x=clamp(origin.x+(to.x-x)/w,0,1);
      c.y=clamp(origin.y+(to.y-y)/h,0,1);
    } else {
      const move=(id,delta)=>clamp((original[id+suffix]||0)+delta/unit,-60,60);
      keyPose({...original,['x'+suffix]:move('x',to.x-x),['y'+suffix]:move('y',to.y-y)},keyTime);
    }
    draw();
  };
  canvas.onlostpointercapture=()=>{canvas.onpointermove=null;};
};
function refresh() {
  const c=cloud();
  $('undo').disabled=!undo.length;
  $('redo').disabled=!redo.length;
  $('edit').hidden=!c;
  $('help').hidden=!!c;
  $('save').disabled=$('duplicate').disabled=!c;
  $('clear').disabled=!data.region.length;
  $('maskInfo').textContent=mask?'White areas of the connected mask can move. A drawn region limits them further.'
    :data.region.length?'Only pixels inside the outline can move.':'Draw a boundary or connect a grayscale mask.';
  $('clouds').replaceChildren();
  data.clouds.forEach((item,i)=>{
    const row=el('div',$('clouds'));
    row.className='row';
    const toggle=el('input',row);
    toggle.type='checkbox';
    toggle.checked=item.enabled;
    toggle.ariaLabel='Enable '+item.name;
    toggle.onchange=()=>change(()=>{item.enabled=toggle.checked;});
    button(row,item.name,()=>selectCloud(i)).className=i===data.selected?'chosen':'';
  });
  $('saved').replaceChildren();
  data.bank.forEach((item,i)=>{
    const row=el('div',$('saved'));
    row.className='row';
    button(row,item.name,()=>arm(item)).layout=item;
    button(row,'×',()=>change(()=>{data.bank.splice(i,1);placement=null;}),'Delete preset');
  });
  if (c) {
    $('name').value=c.name;
    drivers();
    for (const b of $('motions').children) b.disabled=!c.rows&&b.textContent!=='Drift';
  }
  $('duration').value=data.n;
  for (const id of ['monitor','outputAudio']) {
    const items=[['','Silent'],...tracks.map(t=>[t.id,t.label])];
    if (!items.some(([value])=>value===data[id])) items.push([data[id],'Disconnected']);
    options($(id),items,data[id]);
  }
  const format=outputFormat(data.format);
  $('resolution').value=format.resolution;
  $('ratio').value=format.ratio;
  $('dimensions').textContent=format.width+' × '+format.height+' · MP4';
  if (!surface || surface.region!==data.region || surface.ratio!==format.ratio) {
    surface=createSurface(canvas,image,mask,outputFormat({...format,resolution:'640 px'}),false,data.region);
    surface.region=data.region;
    surface.ratio=format.ratio;
  }
  error='';
  try { signals=warpSignals(data.clouds,sounds,data.n); }
  catch (e) {error=e.message;signals=new Map();}
  timeline();
  draw();
}
function arm(type) {
  stop();
  placement=placement===type?null:type;
  setView('Edit');
}
function bind() {
  for (const mode of ['Edit','Overlay','Control','Rig','Source']) button(document.querySelector('.tabs'),mode,()=>setView(mode));
  for (const type of Object.keys(layouts)) {
    const b=button($('presets'),'',()=>arm(type));
    b.layout=type;
    const icon=el('canvas',b);
    icon.width=104;
    icon.height=64;
    const ctx=icon.getContext('2d');
    const dots=warpPoints([cloudAt(type,.5,.5,type)],0,100,100);
    const scale=26/Math.max(1,...dots.map(p=>Math.max(Math.abs(p.x-50),Math.abs(p.y-50))));
    for (const p of dots) {
      ctx.fillStyle=p.row?'#8fd3c2':'#f0c83b';
      ctx.beginPath();
      ctx.arc(52+(p.x-50)*scale,32+(p.y-50)*scale,p.row?2:4,0,Math.PI*2);
      ctx.fill();
    }
    b.append(type);
  }
  for (const [name,poses] of Object.entries(motions)) {
    button($('motions'),name,()=>change(()=>{
      const c=cloud();
      const end=Math.max(4,data.n-1-Math.max(0,c.rows-1)*c.delay);
      c.keys=poses.map((v,i)=>({t:Math.round(i*end/(poses.length-1)),v:{...neutral,...v},ease:name==='Wave'?'Linear':'Smooth'}));
      data.t=c.keys[1].t;
      view='Edit';
      placement=null;
    }));
  }
  buildControls('geometry',geometry,false);
  buildControls('motion',channels,true);
  $('lasso').onclick=()=>arm('lasso');
  $('clear').onclick=()=>change(()=>{data.region=[];placement=null;});
  $('save').onclick=()=>change(()=>data.bank.push(structuredClone(cloud())));
  $('duplicate').onclick=()=>{
    setView('Edit');
    place(cloud(),clamp(cloud().x+(cloud().x>.85?-.1:.1),0,1),cloud().y);
  };
  $('name').onchange=e=>change(()=>{cloud().name=e.target.value.trim()||cloud().name;});
  $('remove').onclick=()=>change(()=>{
    data.clouds.splice(data.selected,1);
    data.selected=Math.min(data.clouds.length-1,data.selected);
  });
  $('route').onclick=()=>change(()=>cloud().routes.push({
    track:tracks[0].id,target:cloud().rows?'expand':'y',mode:'scale',strength:cloud().rows?25:5
  }));
  $('undo').onclick=()=>restore(undo,redo);
  $('redo').onclick=()=>restore(redo,undo);
  $('duration').onchange=e=>change(()=>{
    data.n=Number(e.target.value);
    data.t=Math.min(data.t,data.n-1);
  });
  $('key').onclick=()=>change(()=>keyPose());
  $('resetPose').onclick=()=>change(()=>keyPose({...neutral}));
  $('ease').onchange=e=>change(()=>{keyPose();currentKey().ease=e.target.value;});
  $('delete').onclick=()=>change(()=>{cloud().keys=cloud().keys.filter(k=>k.t!==data.t);});
  $('play').onclick=togglePlay;
  $('loop').onclick=()=>{loop=!loop;$('loop').classList.toggle('accent',loop);};
  $('first').onclick=()=>{stop();setTime(0);};
  $('prev').onclick=()=>{stop();setTime(cloud().keys.findLast(k=>k.t<data.t)?.t??0);};
  $('next').onclick=()=>{stop();setTime(cloud().keys.find(k=>k.t>data.t)?.t??(data.n-1));};
  for (const [id,choices] of [['ratio',outputRatios],['resolution',outputResolutions]]) {
    options($(id),choices.map(x=>[x,x]),data.format[id]);
    $(id).onchange=e=>change(()=>{data.format[id]=e.target.value;});
  }
  for (const id of ['monitor','outputAudio']) $(id).onchange=e=>change(()=>{data[id]=e.target.value;if (id==='outputAudio'&&data[id]) data.monitor=data[id];});
  document.onkeydown=e=>{
    if (document.querySelector('dialog').open || e.target.matches('input,select')) return;
    if (e.key==='Escape') {placement=null;draw();}
    else if (e.code==='Space') {e.preventDefault();togglePlay();}
    else if (e.key==='ArrowRight'||e.key==='ArrowLeft') {e.preventDefault();stop();setTime(data.t+(e.key==='ArrowRight'?1:-1));}
    else if ((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z') {e.preventDefault();$(e.shiftKey?'redo':'undo').click();}
  };
}
window.initializeMoGraph=async ({take,portrait,warpMask,audioTracks=[],format,outputAudio,results=[],selectedResult,onClose})=>{
  $('cancel').onclick=()=>{stop();onClose();};
  $('apply').onclick=()=>{stop();const {outputAudio,format,...take}=data;onClose(take,outputAudio,format);};
  const dialog=document.querySelector('dialog'),video=dialog.querySelector('video');
  $('results').textContent='Results ('+results.length+')';
  $('results').disabled=!results.length;
  options($('result'),results.map((v,i)=>[i,v.label||v.fileName||'Result '+(i+1)]),selectedResult||0);
  $('result').onchange=()=>{video.src=results[$('result').selectedIndex]?.url;};
  $('results').onclick=()=>{stop();$('result').onchange();dialog.showModal();};
  dialog.querySelector('button').onclick=()=>dialog.close();
  dialog.onclose=()=>video.pause();
  data={n:121,t:0,clouds:[],bank:[],selected:-1,region:[],monitor:outputAudio,...structuredClone(take),outputAudio,format:{...format}};
  tracks=audioTracks;
  if (data.clouds.length) placement=null;
  try {
    [image,mask,sounds]=await Promise.all([loadWarpImage(portrait),warpMask && loadWarpImage(warpMask),decodeTracks(tracks)]);
    bind();
    refresh();
    $('play').disabled=$('apply').disabled=false;
  } catch (e) {
    $('state').textContent='Error';
    $('hint').textContent=e.message;
  }
};
