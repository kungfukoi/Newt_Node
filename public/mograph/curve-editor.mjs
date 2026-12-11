import {modes,defaults,curveValues} from './shaper.mjs';
import {trackOptions} from './routing.mjs';
import {groups,names,key,clamp,sample} from './rig.mjs';

export function editCurve({pop,tracks,n,sounds,curve,save,live=false,back}){
 const options={...defaults,...curve};
 const channels=names.flatMap(g=>Object.keys(groups[g]).filter(()=>g!=='BrowR'||!tracks.link||tracks.link==='off'));
 if(!channels.includes(options.target))options.target='yaw';
 if(!sounds.length&&options.source==='Audio'&&!live)options.source='Beat';
 const group=id=>names.find(g=>Object.hasOwn(groups[g],id));
 pop(live?'Edit audio assignment':'Curve Shaper','<form id="curveForm"><canvas width="1040" height="240"></canvas><p>Gray shows the source. Gold shows the output after limits. Apply replaces this channel across the take and samples the other channels in its group at every frame.</p></form>');
 const form=document.querySelector('#curveForm'),ctx=form.querySelector('canvas').getContext('2d');
 if(live)form.querySelector('p').textContent='Gray shows the selected track. Gold shows its contribution before mixing with keys. Changes follow the connected audio.';
 function field(name,title,choices,range){
   const label=document.createElement('label'),input=document.createElement(choices?'select':'input');
   input.name=name;
   if(choices){
    for(const id of choices){
     const text=name==='target'?groups[group(id)][id][0]:id.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());
     input.add(new Option(text,id));
    }
    input.value=options[name];
    if(!input.value)input.selectedIndex=0;
   }else if(range){
    input.type='number';[input.min,input.max]=range;input.step='any';input.required=true;input.value=options[name];
   }else{input.type='checkbox';input.checked=!!options[name]}
   label.append(title,input);form.append(label);
 }
 if(!live)field('source','Source',['Beat','Sine',...(sounds.length?['Audio']:[]),'Keys']);
 if(sounds.length||live){
   field('track','Audio track',[]);
   trackOptions(form.elements.track,sounds,options.track||sounds[0]?.id);
 }
 field('target','Target',['yaw','pitch','roll',...channels.filter(k=>!['yaw','pitch','roll'].includes(k))]);
 if(live){
   form.elements.target.disabled=true;
   field('add','Add to keys');
 }
 field('mode','Mode',modes);
 field('inverted','Reverse');
 for(const [id,title,a,b] of [
   ['bpm','BPM',1,500],['threshold','Beat threshold',.01,1],['strength','Strength',-150,150],
   ['bias','Bias',-150,150],['offset','Offset (frames)',-240,240],['smooth','Smoothing',0,.95],
   ['gamma','Gamma',.1,8],['seed','Random seed',0,2147483647],['min','Minimum',-150,150],['max','Maximum',-150,150]
 ])field(id,title,null,[a,b]);
 const button=document.createElement('button');button.className='primary';button.textContent=live?'Save assignment':'Apply as keys';form.append(button);
 if(live){
   const cancel=document.createElement('button');cancel.type='button';cancel.textContent='Back';cancel.onclick=back;form.append(cancel);
 }
 function preview(){
   for(const input of form.elements)if(input.name)options[input.name]=input.type==='checkbox'?input.checked:input.type==='number'?clamp(+input.value,+input.min,+input.max):input.value;
   const sound=sounds.find(s=>s.id===options.track);
   if(form.elements.track)form.elements.track.disabled=options.source!=='Audio';
   form.elements.bpm.disabled=['Audio','Keys'].includes(options.source);
   form.elements.seed.disabled=options.mode!=='bipolar_random';
   const id=options.target,g=group(id),[,low,high=100]=groups[g][id],at=i=>sample(tracks[g],i,g);
   const {raw,values}=curveValues(options,n,sound?.energy,i=>clamp((at(i)[id]-low)/(high-low)));
   const y=values.map(v=>clamp(v,low,high));
   const scale=Math.max(1,...y.map(Math.abs));
   ctx.clearRect(0,0,1040,240);
   function line(points,color){
    ctx.beginPath();points.forEach((v,i)=>ctx.lineTo(i*1040/(n-1),120-104*v));ctx.strokeStyle=color;ctx.lineWidth=3;ctx.stroke();
   }
   line(Array(n).fill(0),'#383838');line(raw,'#888');line(y.map(v=>v/scale),'#f0c83b');
   button.disabled=options.min>options.max||(options.source==='Audio'&&!sound);
   if(!live&&tracks.modulation.some(r=>r.target===id&&!r.add)){
     button.disabled=true;button.textContent='Mute this target in Audio routing to key it';
   }else if(!live)button.textContent='Apply as keys';
   return ()=>save(options,g,y.map((v,t)=>key(t,{...at(t),[id]:v},'Linear')));
 }
 form.oninput=preview;preview();
 form.onsubmit=e=>{e.preventDefault();const apply=preview();if(!button.disabled)apply()};
}
