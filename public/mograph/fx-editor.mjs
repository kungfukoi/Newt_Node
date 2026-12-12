import {templates,template,effectHint,protectLids,directions,playbacks,layer} from './motion.mjs';
import {trackOptions} from './routing.mjs';
import {pose,draw} from './rig.mjs';
import {mesh,fit} from './tracking.mjs';
const $=s=>document.querySelector(s);
const options=arr=>arr.map(id=>'<option value="'+id+'">'+id.replaceAll('_',' ')+'</option>').join('');
const controls=[
 ['strength','Strength',0,2.5,.05],['secondary','Secondary',0,2,.05],['mix','Mix',0,1,.01],
 ['waves','Wave cycles',.25,4,.05],['offset','Phase offset',-4,4,.02],
 ['browOffsetY','Vertical offset',-100,100,1]
];
const numbers=[['cycle','Cycle frames',2,1000,1],['bpm','BPM',0,300,.5],['beats','Beats / cycle',.25,32,.25],['start','First frame',0,0,1],['end','Last frame',0,0,1]];
export function editFX({tracks,sounds,face,n,index,pop,audioDriven=false,save}){
 const source=tracks.fx||[],editing=index>=0,fx=layer(source[index]||{playback:'ping_pong',track:sounds[0]?.id,audio:audioDriven&&!!sounds.length},n);
 const list=source.slice();list[editing?index:list.length]=fx;
 const preview={...tracks,signals:tracks.signals,modulation:tracks.modulation,fx:list},single={blinkMode:protectLids(tracks)?'open':'fx',Eyes:[],BrowL:[],BrowR:[],Brows:[],Mouth:[],Head:[],fx:[fx],signals:tracks.signals};
 pop(editing?'Edit motion layer':'Face Motion FX',`
   <section id="fxEditor">
    <div id="choices"></div>
    <div id="audition">
      <div class="fxTop"><strong id="fxName"></strong><select id="fxView" aria-label="Preview style"><option>Rig</option><option>Overlay</option><option>Control</option></select></div>
      <canvas id="sample" width="470" height="470"></canvas>
      <div class="fxTop"><button id="fxPlay" title="Pause or play preview">Ⅱ</button><input type="range" aria-label="Preview frame" id="fxTime" min="0" max="${n-1}" value="0"><output id="fxFrame"></output></div>
      <label class="check"><input id="solo" type="checkbox" checked> Solo preview</label>
      <p id="fxHint"></p>
    </div>
    <div id="tune">
     <label class="row">Playback<select id="playback">${options(playbacks)}</select></label>
     <label class="row">Direction<select id="direction">${options(directions)}</select></label>
     <div class="fxNumbers">${numbers.map(([id,label,a,b,s])=>'<label>'+label+'<input type="number" id="'+id+'" min="'+a+'" max="'+(b||n-1)+'" step="'+s+'"></label>').join('')}</div>
     ${controls.map(([id,label,a,b,s])=>'<label class="fxValue">'+label+'<input type="range" id="'+id+'" min="'+a+'" max="'+b+'" step="'+s+'"><output id="'+id+'Out"></output></label>').join('')}
     <label class="check"><input id="lock" type="checkbox"> Ease in over 3 frames</label>
     <label class="check"><input id="audioMod" type="checkbox"> Drive strength with audio</label>
     <label class="row">Audio track<select id="fxTrack"></select></label>
     <div id="fxNote"></div>
    </div>
   </section>
   <div class="fxFoot"><span>24 fps · ${n} frames</span><div class="spacer"></div>
   ${editing?'<button id="removeFx">Remove layer</button>':''}<button id="cancelFx">Cancel</button><button id="applyFx" class="primary">${editing?'Save layer':'Add layer'}</button></div>`);
 const sample=$('#sample'),ctx=sample.getContext('2d'),popup=$('#popup');
 const span=Math.max(.01,Math.hypot(face.base[454][0]-face.base[234][0],face.base[454][1]-face.base[234][1]));
 const zoom=280/span,box={w:zoom,h:zoom*face.img.height/face.img.width,x:235-zoom*(face.base[234][0]+face.base[454][0])/2,y:226-zoom*(face.base[10][1]+face.base[152][1])/2};
 let running=true,time=fx.start,last=performance.now(),prev=-1;
 const render=()=>{
   const current=pose($('#solo').checked?single:preview,time);
   draw(ctx,face.base,current,$('#fxView').value,mesh,face.img,$('#fxView').value==='Control'?fit(face.img,470,470):box);
   $('#fxFrame').textContent='F '+time;$('#fxTime').value=time;
 };
 function configure(){
   const chosen=template(fx.motion);
   $('#fxName').textContent=chosen.title;$('#fxHint').textContent=effectHint(fx,tracks);
   for(const b of $('#choices').children)b.setAttribute('aria-pressed',b.dataset.id===fx.motion);
   const driver=fx.playback==='driver_phase';
   $('#cycle').disabled=driver||fx.bpm>0;$('#bpm').disabled=driver;$('#beats').disabled=driver||!fx.bpm;
   $('#lock').disabled=driver;
   $('#secondary').closest('label').hidden=fx.motion==='eyebrow_wave_wink';
   $('#browOffsetY').closest('label').hidden=fx.motion!=='eyebrow_wave_wink';
   $('#fxTrack').disabled=!(driver||fx.audio);
   const missing=(driver||fx.audio)&&!tracks.signals?.[fx.track];
   $('#applyFx').disabled=missing;
   $('#fxNote').textContent=missing?'Choose a connected track or add an audio input on MoGraph.':driver?'Phase follows the audio level.':fx.bpm?'Tempo overrides cycle frames.':'BPM 0 uses cycle frames.';
   for(const [id] of controls)$('#'+id+'Out').textContent=fx[id].toFixed(2);
   $('#browOffsetYOut').textContent=fx.browOffsetY+'%';
   render();
 }
 for(const [idx,m] of templates.entries()){
   const b=document.createElement('button');b.dataset.id=m.id;b.title=m.hint;
   b.innerHTML='<canvas width="132" height="66"></canvas><span>'+m.title+'</span>';
   const c=b.firstChild.getContext('2d');
   const peaks=[7,7,5,12,7,9,12,2,12,5,6,18];
   const thumb=pose({...single,fx:[layer({motion:m.id},n)]},peaks[idx]);
   const base=face.base,d=Math.max(.001,Math.hypot(base[454][0]-base[234][0],base[454][1]-base[234][1]));
   const size=54/d;
   draw(c,base,thumb,'Rig',mesh,face.img,{w:size,h:size,x:66-size*(base[234][0]+base[454][0])/2,y:33-size*(base[10][1]+base[152][1])/2});
   b.onclick=()=>{fx.motion=m.id;time=fx.start;last=performance.now();running=true;$('#fxPlay').textContent='Ⅱ';configure()};
   $('#choices').append(b);
 }
 $('#browOffsetY').title='Negative raises the wave. Positive lowers it. Measured as a percentage of eye spacing.';
 for(const id of ['direction','playback',...numbers.map(x=>x[0]),...controls.map(x=>x[0])]){
   const el=$('#'+id);el.value=fx[id];
   const update=()=>{
     if(el.value==='')return;
     const value=el.tagName==='SELECT'?el.value:+el.value;
     Object.assign(fx,layer({...fx,[id]:value},n));
     if(id==='start'||id==='end'){
       $('#end').value=fx.end;time=fx.start;last=performance.now();
     }
     configure();
   };
   el.oninput=update;el.onchange=()=>{update();el.value=fx[id]};
 }
 for(const [id,prop] of [['lock','lock'],['audioMod','audio']]){
   const el=$('#'+id);el.checked=fx[prop];el.onchange=()=>{fx[prop]=el.checked;configure()};
 }
 trackOptions($('#fxTrack'),sounds,fx.track);
 $('#fxTrack').onchange=e=>{fx.track=e.target.value;configure()};
 $('#fxView').onchange=$('#solo').onchange=render;
 $('#fxTime').oninput=e=>{running=false;$('#fxPlay').textContent='▶';time=+e.target.value;render()};
 $('#fxPlay').onclick=e=>{running=!running;last=performance.now();e.target.textContent=running?'Ⅱ':'▶'};
 $('#cancelFx').onclick=()=>popup.close();
 if(editing)$('#removeFx').onclick=()=>{popup.close();save(null)};
 $('#applyFx').onclick=()=>{popup.close();save({...fx,enabled:true})};
 function tick(ts){
   if(!popup.open||!sample.isConnected)return;
   if(running&&ts-last>=1000/24){
     const delta=Math.floor((ts-last)*24/1000);
     last+=delta*1000/24;
     time=fx.start+((Math.max(0,time-fx.start)+delta)%(fx.end-fx.start+1));
     if(prev!==time){render();prev=time}
   }
   requestAnimationFrame(tick);
 }
 fx.enabled=true;configure();requestAnimationFrame(tick);
}
