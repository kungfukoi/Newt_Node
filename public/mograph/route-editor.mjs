import {targets,normalizeRoute,trackOptions,usesAudio} from './routing.mjs';
import {template} from './motion.mjs';
import {editCurve} from './curve-editor.mjs';

const $=s=>document.querySelector(s);
const trackSelect=(sounds,id,name)=>{
 const select=document.createElement('select');
 select.setAttribute('aria-label',name);
 trackOptions(select,sounds,id);
 return select;
};
const ordered=['yaw','pitch','roll','left','right','open',...Object.keys(targets).filter(id=>!['yaw','pitch','roll','left','right','open'].includes(id))];
function targetOptions(current,routes,linked){
 const select=document.createElement('select');
 select.setAttribute('aria-label','Animation target');
 for(const id of ordered){
   const {group,label}=targets[id];
   if(id!==current&&(routes.some(r=>r.target===id)||(linked&&group==='BrowR')))continue;
   select.add(new Option((group.startsWith('Brow')?'Brows':group)+' · '+label,id));
 }
 if(current)select.value=current;
 return select;
}

export function editRoutes({tracks,sounds,n,record,pop,refresh,fxEditor,monitor}){
 const linked=tracks.link&&tracks.link!=='off';
 function change(fn){
   record();fn();refresh();show();
 }
 function show(){
   const routes=tracks.routes||[];
   pop('Audio routing',`<section id="routing">
     <p>Choose which track drives each control. One track can drive several controls. Muting an assignment restores the underlying keys.</p>
     <div id="addRouteRow"><span>Track</span><span>Animation</span><span></span></div>
     <div id="routeList"></div>
     <h2>Motion FX <button id="newAudioFx">＋ Motion FX</button></h2>
     <div id="routeFx"></div>
     <div class="fxFoot"><small>Changes are live. Apply to node saves them in the workflow.</small><span class="spacer"></span><button class="primary" id="routesDone">Done</button></div>
   </section>`);
   const addRow=$('#addRouteRow'),source=trackSelect(sounds,sounds.find(s=>!routes.some(r=>r.track===s.id))?.id||monitor||sounds[0]?.id,'New driver track');
   const dest=targetOptions('',routes,linked);
   const add=document.createElement('button');add.textContent='＋ Assign';add.className='primary';
   add.disabled=!sounds.length||!dest.options.length;
   addRow.append(source,dest,add);
   if(!sounds.length){
    $('#routing p').textContent='Connect an Audio node to MoGraph. Use + Audio input on the card for more stems.';
   }
   add.onclick=()=>change(()=>{
     const id=dest.value,head=targets[id].group==='Head';
     tracks.routes??=[];
     tracks.routes.push(normalizeRoute({target:id,track:source.value,mode:id==='yaw'||id==='roll'?'bipolar_alternate':'scale',
       strength:head?12:65,smooth:.12,min:targets[id].min,max:targets[id].max}));
   });
   if(!routes.length)$('#routeList').textContent='No controls assigned yet.';
   for(const [index,route] of routes.entries()){
     const row=document.createElement('div');row.className='assignment';
     row.innerHTML='<input type="checkbox" aria-label="Enable assignment"><span class="routeAmount"><input type="number" aria-label="Strength" min="-150" max="150" step="any"></span><button class="editRoute">Curve</button><button class="unroute" title="Remove assignment" aria-label="Remove assignment">×</button><small></small>';
     const input=trackSelect(sounds,route.track,'Driver track');
     const output=targetOptions(route.target,routes,linked);
     const [enable,strength]=row.querySelectorAll('input');
     strength.parentElement.before(input,output);
     enable.checked=route.enabled;
     enable.onchange=()=>change(()=>route.enabled=enable.checked);
     input.onchange=()=>change(()=>route.track=input.value);
     output.onchange=()=>change(()=>route.target=output.value);
     strength.value=route.strength;strength.title='Strength';
     strength.onchange=()=>{
       record();
       route.strength=Math.min(150,Math.max(-150,Number(strength.value)));
       strength.value=route.strength;
       refresh();
     };
     const absent=!sounds.some(s=>s.id===route.track),blocked=linked&&targets[route.target].group==='BrowR';
     strength.parentElement.prepend('Strength');
     const detail=row.querySelector('small');
     detail.textContent=(absent?'Reconnect track · ':blocked?'Set brows to Independent · ':'')+route.mode.replaceAll('_',' ')+' · '+(route.add?'Add to keys':'Replace keys');
     if(absent||blocked)detail.className='routing-warning';
     row.querySelector('.editRoute').onclick=()=>editCurve({pop,tracks,sounds,n,curve:route,live:true,back:show,
       save:opts=>change(()=>routes[index]=normalizeRoute(opts))});
     row.querySelector('.unroute').onclick=()=>change(()=>routes.splice(index,1));
     $('#routeList').append(row);
   }
   $('#newAudioFx').onclick=()=>fxEditor(-1,true);
   if(!tracks.fx?.length)$('#routeFx').textContent='Add a motion layer to drive its strength or phase with audio.';
   for(const [i,f] of (tracks.fx||[]).entries()){
     const row=document.createElement('div');row.className='routeEffect';
     const label=document.createElement('span');label.textContent=template(f.motion).title;
     const select=trackSelect(sounds,f.track,'Motion FX track');
     select.insertBefore(new Option('Time only',''),select.firstChild);
     select.value=usesAudio(f)?f.track:'';
     select.onchange=()=>change(()=>{
       if(select.value){f.track=select.value;if(f.playback!=='driver_phase')f.audio=true}
       else{f.audio=false;if(f.playback==='driver_phase')f.playback='loop'}
     });
     const edit=document.createElement('button');edit.textContent='Edit FX';edit.onclick=()=>fxEditor(i);
     const mode=document.createElement('small');mode.textContent=!f.enabled?'Muted':f.playback==='driver_phase'?(f.audio?'Phase + strength':'Phase'):f.audio?'Strength':'Time';
     row.append(select,label,mode,edit);$('#routeFx').append(row);
   }
   $('#routesDone').onclick=()=>$('#popup').close();
 }
 show();
}
