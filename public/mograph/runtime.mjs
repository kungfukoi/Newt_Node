import {groups, names, demo, zero, neutral, key, clamp} from './rig.mjs';
import {layer, renderHint, eyeDirection, correctEyes} from './motion.mjs';
import {normalizeRoute,bindAudio,usesAudio,resolveTrack} from './routing.mjs';
import {track, frames} from './tracking.mjs';
import {readDepth, depthShape} from './shaper.mjs';

export function readTake(data,audioTracks=[]){
 if(!data)return {tracks:demo(),n:121,t:0,selection:'Eyes',bank:[],device:'CPU',amount:1};
  if(![73,121,169,241].includes(data.n)||!names.includes(data.selection)||!Number.isInteger(data.t)||data.t<0||data.t>=data.n)throw Error('Invalid Face Director take.');
 const checked={blinkMode:['open','fx'].includes(data.tracks.blinkMode)?data.tracks.blinkMode:'auto'};
 const resolve=id=>resolveTrack(id,audioTracks);
 if(data.tracks.routes?.length)checked.routes=data.tracks.routes.map(r=>normalizeRoute({...r,track:resolve(r.track)}));
 if(['mirror','opposite'].includes(data.tracks.link))checked.link=data.tracks.link;
 if(data.tracks.fx?.length)checked.fx=data.tracks.fx.map(f=>layer({...f,track:resolve(f.track||'audioIn')},data.n));
 for(const g of names){
   let prev=-1;
   checked[g]=data.tracks[g].map(k=>{
     if(!Number.isInteger(k.t)||k.t<=prev||k.t>=data.n||!['Hold','Linear','Smooth'].includes(k.ease))throw Error('Invalid keyframe.');
     prev=k.t;const v=zero(g);
     for(const [id,[,min,max=100]] of Object.entries(groups[g])){
       const val=k.v[id]??0;if(!Number.isFinite(val))throw Error('Invalid pose.');v[id]=clamp(val,min,max);
     }
     return key(k.t,v,k.ease);
   });
 }
 const library=data.bank.map(([name,p])=>[String(name),Object.fromEntries(Object.keys(neutral).map(id=>[id,Number(p[id])||0]))]);
 return {tracks:checked,bank:library,n:data.n,t:data.t,selection:data.selection,
   device:data.device==='GPU'?'GPU':'CPU',amount:Number.isFinite(data.amount)?clamp(data.amount,0,2.5):1,
   invert:!!data.invert,curve:data.curve&&{...data.curve,track:resolve(data.curve.track)},monitor:resolve(data.monitor)};
}

export async function decodeTracks(inputs=[]){
 if(!inputs.length)return [];
 const ac=new AudioContext(),sounds=[];
 try{
   for(const {id,url,label} of inputs){
    try{
      const data=await (await fetch(url)).arrayBuffer(),buffer=await ac.decodeAudioData(data);
      const channel=buffer.getChannelData(0),step=buffer.sampleRate/24,energy=[];
      for(let j=0;j<241;j++){
        let sum=0;for(let i=Math.floor(j*step);i<(j+1)*step&&i<channel.length;i++)sum+=channel[i]**2;
        energy.push(Math.sqrt(sum/step));
      }
      const peak=Math.max(.001,...energy);
      sounds.push({id,url,label,energy:energy.map(e=>e/peak)});
    }catch{throw Error("Could not decode "+label+". Check the connected audio file.")}
   }
   return sounds;
 }finally{await ac.close()}
}

export async function prepareFace(src,device,depth){
 const face=await track(src,device);
 face.original=face.base;
 if(depth)face.depth=await readDepth(face,depth);
 return face;
}

export async function renderGuide({take,portrait,depth,audioTracks=[],mode},update){
 const {tracks,n,device,amount,invert}=readTake(take,audioTracks);
 const face=await prepareFace(portrait,device,depth);
 face.base=depthShape(face.original,face.depth,amount,invert);
 const needed=new Set([...(tracks.routes||[]).filter(r=>r.enabled),...(tracks.fx||[]).filter(f=>f.enabled&&usesAudio(f))].map(r=>r.track));
 const missing=bindAudio(tracks,await decodeTracks(audioTracks.filter(s=>needed.has(s.id))),n);
 if(missing.length)throw Error("Connect "+missing.join(", ")+" or disable its assignments in Audio routing.");
 const pack=await frames(face,tracks,n,mode==='fal'?'Control':mode,update);
 return {...pack,hint:renderHint(tracks),eyeDirection:eyeDirection(tracks),correctEyes:correctEyes(tracks)};
}
