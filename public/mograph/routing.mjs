import {groups, names} from './rig.mjs';
import {curveValues, defaults, modes} from './shaper.mjs';

export const targets=Object.fromEntries(names.flatMap(group=>
 Object.entries(groups[group]).map(([id,[label,min,max=100]])=>[id,{label,group,min,max}])));
export const usesAudio=f=>f.audio||f.playback==='driver_phase';
export const trackLabel=id=>'Audio '+(id?.match(/^audio(\d+)In/)?.[1]||1);
// A port-only take used the last wire on that port before individual sources were selectable.
export function resolveTrack(id,inputs){
 if(!id||id==='mute'||id.includes(':'))return id;
 return inputs.findLast(input=>input.port===id)?.id||id;
}
export function normalizeRoute(route){
 if(!Object.hasOwn(targets,route?.target)||!/^audio(?:[2-9]|1[0-6])?In(?::[^:]+:[^:]+)?$/.test(route.track))throw Error('Invalid audio assignment.');
 const opts={...defaults,track:route.track,source:'Audio',target:route.target,enabled:route.enabled!==false,
   add:route.add===true,inverted:!!route.inverted,mode:modes.includes(route.mode)?route.mode:'scale'};
 for(const key of ['strength','bias','offset','smooth','threshold','gamma','seed','min','max']){
   if(Number.isFinite(route[key]))opts[key]=route[key];
 }
 return opts;
}

export function bindAudio(tracks,sounds,n){
 const signals=Object.fromEntries(sounds.map(s=>[s.id,s.energy]));
 const missing=new Set(),modulation=[];
 const check=id=>{
   if(!signals[id])missing.add(trackLabel(id));
   return signals[id];
 };
 for(const route of tracks.routes||[]){
   if(!route.enabled)continue;
   if(tracks.blinkMode==='open'&&(route.target==='blinkL'||route.target==='blinkR'))continue;
   const {min,max,group}=targets[route.target];
   if(group==='BrowR'&&tracks.link&&tracks.link!=='off')continue;
   const energy=check(route.track);
   if(!energy)continue;
   const {values}=curveValues(route,n,energy);
   modulation.push({target:route.target,add:route.add,min,max,values});
 }
 for(const f of tracks.fx||[])if(f.enabled&&usesAudio(f))check(f.track);
 // Keep decoded audio and sampled curves out of workflow files and undo snapshots.
 Object.defineProperties(tracks,{
   signals:{value:signals,configurable:true},
   modulation:{value:modulation,configurable:true}
 });
 return [...missing];
}

export function trackOptions(select,sounds,id){
 select.replaceChildren(...sounds.map(s=>new Option(s.label,s.id)));
 if(id&&!sounds.some(s=>s.id===id))select.add(new Option(trackLabel(id)+' · disconnected',id));
 select.value=id||sounds[0]?.id||'';
 select.title=select.selectedOptions[0]?.textContent||'';
}
