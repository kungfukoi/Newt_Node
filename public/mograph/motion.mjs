// Face Motion FX adapted from SYSTMS engine_face_fx.py. See SYSTMS-LICENSE.txt.
// All movements use eye separation as one unit. Index sets here refer to MediaPipe.
export const templates=[
 ['eyebrow_wave_wink','Eyebrow Wave Wink','A wave travels along the brows. Each eye winks as the brow dips above it.'],
 ['mouth_wave','Mouth Wave','The lips ripple from side to side, parting gently at the crest.'],
 ['rodent_chew_circle','Rodent Chew Circle','Puckered lips follow a tight circle with two small bites and a trailing nose twitch.'],
 ['strong_wink','Strong Wink','An emphatic wink draws the same cheek and mouth corner up. The opposite brow lifts.'],
 ['soundwave_ripple','Soundwave Ripple','A smooth wave travels across the entire face, including the nose and eyelids.'],
 ['bass_shockwave','Bass Shockwave','A pulse radiates across the cheeks and forehead with a sudden open mouth.'],
 ['audio_eq_face','Audio EQ Face','The temples, brows, eyes and jaw pulse in staggered beats like an equalizer.'],
 ['vocal_vibrato_trill','Vocal Vibrato Trill','A rapid vocal trill makes the open lips flutter, with small pulses in the chin and brows.'],
 ['crossed_eyes_goofy','Crossed Eyes Goofy','Both pupils converge toward the nose. The brows lift above a lopsided puckered smile.'],
 ['wall_eyed_derp','Wall-Eyed Derp','The eyes drift outward and roll independently as the brows seesaw.'],
 ['rubber_vortex','Rubber Vortex','The face twists around the nose like elastic while the outer head shape stays still.'],
 ['inhale_squash_pop','Inhale Squash Pop','The features pinch toward the nose, then spring out into wide-eyed surprise.']
].map(([id,title,hint])=>({id,title,hint}));
export const template=id=>templates.find(m=>m.id===id);
export const directions=['left_to_right','right_to_left','center_out','outside_in'];
export const playbacks=['loop','ping_pong','once','driver_phase'];
const {sin,cos,exp,abs,PI,hypot,min,max}=Math,TAU=PI*2;
const bound=(x,a=0,b=1)=>min(b,max(a,x));
export function layer(opts={},n=121){
  const number=(k,f,lo,hi)=>Number.isFinite(opts[k])?bound(opts[k],lo,hi):f;
  const start=Math.round(number('start',0,0,n-1));
  return {motion:template(opts.motion)?.id||templates[0].id,
    direction:directions.includes(opts.direction)?opts.direction:directions[0],
    playback:playbacks.includes(opts.playback)?opts.playback:'loop',
    cycle:number('cycle',24,2,1000),bpm:number('bpm',0,0,300),beats:number('beats',2,.25,32),
    strength:number('strength',1,0,2.5),secondary:number('secondary',1,0,2),
    mix:number('mix',1,0,1),offset:number('offset',0,-4,4),waves:number('waves',1,.25,4),
    start,end:Math.round(number('end',n-1,start,n-1)),lock:opts.lock!==false,
    track:typeof opts.track==='string'?opts.track:'audioIn',
    audio:opts.audio===true,enabled:opts.enabled!==false};
}
export function atFrame(f,frame,energy){
  if(!f.enabled||frame<f.start||frame>f.end||!f.mix||!f.strength)return null;
  const t=frame-f.start,driver=f.playback==='driver_phase',value=energy?.[frame]??0;
  const period=f.bpm?max(2,24*60*f.beats/f.bpm):f.cycle;
  const time=f.offset+(driver?value:t/period),turn=Math.floor(time),part=time-turn;
  const reverse=f.playback==='ping_pong'&&abs(turn%2)===1;
  let phase=part;
  if(driver&&['strong_wink','crossed_eyes_goofy'].includes(f.motion))phase=bound(time)/2;
  if(f.playback==='once')phase=bound(time);
  if(reverse&&f.motion!=='strong_wink')phase=1-part;
  const amp=f.strength*(f.lock&&!driver?min(1,t/3):1)*(f.audio?value:1);
  if(!amp||((driver||f.audio)&&!energy))return null;
  return {...f,phase,reverse,amp};
}
// Keys describe eyelid motion before the FX pass. Don't let a template
// overwrite explicit blink timing or a keyed hold at zero.
export function protectLids(tracks){
  if(tracks.blinkMode==='open')return true;
  if(tracks.blinkMode==='fx')return false;
  return !!tracks.Eyes?.length || !!tracks.modulation?.some(r=>r.target==='blinkL'||r.target==='blinkR');
}
export function activeEffects(tracks,frame){
  const protectedLids=protectLids(tracks);
  const active=[];
  for(const f of tracks.fx||[]){
    const effect=atFrame(f,frame,tracks.signals?.[f.track]);
    if(effect)active.push({...effect,protectedLids});
  }
  return active;
}
export function effectHint(f,tracks){
  if(f.motion==='eyebrow_wave_wink'&&(f.secondary===0||protectLids(tracks))){
    return 'A smooth wave travels along the eyebrows, independently of the eyelids.';
  }
  if(f.motion==='strong_wink'&&protectLids(tracks)){
    return 'One cheek and mouth corner lift while the opposite eyebrow rises.';
  }
  return template(f.motion).hint;
}
function enabledLayers(tracks){
  return (tracks.fx||[]).filter(f=>f.enabled&&f.mix&&f.strength&&(!(f.audio||f.playback==='driver_phase')||tracks.signals?.[f.track]));
}
const open='Both eyes stay naturally open throughout the shot, with both irises continuously visible.';
export function correctEyes(tracks){
  return tracks.blinkMode==='open'||(enabledLayers(tracks).some(f=>f.motion==='eyebrow_wave_wink')&&eyeDirection(tracks)===open);
}
export function eyeDirection(tracks){
  if(tracks.blinkMode==='open')return open;
  const timed=tracks.Eyes?.some(k=>k.v.blinkL>0||k.v.blinkR>0)
    ||tracks.modulation?.some(r=>r.target==='blinkL'||r.target==='blinkR');
  if(protectLids(tracks))return timed?'Follow only the eyelid movement in the control video.':open;
  const effects=enabledLayers(tracks);
  const waveOnly=effects.some(f=>f.motion==='eyebrow_wave_wink'&&f.secondary===0);
  const otherBlink=effects.some(f=>['strong_wink','inhale_squash_pop'].includes(f.motion)
    ||(f.secondary>0&&['eyebrow_wave_wink','audio_eq_face','vocal_vibrato_trill'].includes(f.motion)));
  return waveOnly&&!timed&&!otherBlink?open:'';
}
export function renderHint(tracks){
  return [...new Set(enabledLayers(tracks).map(f=>effectHint(f,tracks)))].join(' ');
}
// Transform in the eye-aligned plane before the animated head rotation.
export function applyMotion(points,fx,anatomy,visibility){
  const {brows,lids,inner,outer,oval}=anatomy;
  const {direction:dir,phase:ph,waves:wc,amp:A,secondary:B,mix}=fx;
  const positive=dir==='left_to_right'||dir==='center_out',sign=positive?1:-1;
  const center=(a,b,k)=>(points[a][k]+points[b][k])*.5;
  const x0=center(33,133,0),y0=center(33,133,1),dx=center(362,263,0)-x0,dy=center(362,263,1)-y0;
  const scale=dx*dx+dy*dy;if(scale<1e-9)return;
  const p=points.map(([x,y])=>[((x-x0)*dx+(y-y0)*dy)/scale-.5,((y-y0)*dx-(x-x0)*dy)/scale]);
  const upper=[...outer.slice(1,10),...inner.slice(1,10)],lower=[...outer.slice(11,20),...inner.slice(11,20)];
  const lips=[...upper,...lower,61,291,78,308],mouthX=(p[61][0]+p[291][0])*.5,mouthY=(p[13][1]+p[14][1])*.5;
  const half=max(.075,abs(p[61][0]-p[291][0])*.5);
  const nose=[98,97,2,326,327,1,4,5,45,275,49,279,64,294,48,278,240,460,60,290];
  const temples=[[127,234,93,132,162,21,54],[356,454,323,361,389,251,284]];
  const arch=brows.map(row=>row.slice(0,10)),allBrows=arch.flat();
  const shift=(ids,x,y)=>{for(const i of ids){p[i][0]+=x;p[i][1]+=y}};
  const chin=(x,y)=>{shift([152,175,199,200],x,y);shift([148,377,176,400,171,396],x*.65,y*.72)};
  function blink(j,value,lift=0){
    if(fx.protectedLids||value===0)return;
    const row=lids[j],amt=bound(value,-1.5,1),c=468+j*5;
    const y=p[c][1];
    for(let k=1;k<8;k++){
      const a=p[row[k]],b=p[row[16-k]],w=sin(k*PI/8);
      const seam=a[1]*.32+b[1]*.68-lift*.046*w;
      if(amt>0){a[1]+=(seam-a[1])*amt;b[1]+=(seam-b[1])*amt}
      else{a[1]+=.085*w*amt;b[1]-=.032*w*amt}
    }
    if(amt>0){
      for(let i=c;i<c+5;i++)p[i][1]=y+(p[i][1]-y)*(1-.95*amt);
      visibility[j]*=1-bound((amt-.70)/.25)*mix;
    }
  }
  const coord=u=>dir==='left_to_right'?u:dir==='right_to_left'?1-u:dir==='center_out'?abs(2*u-1):1-abs(2*u-1);
  const wave=u=>TAU*(ph-coord(bound(u))*wc);
  const env=sin(PI*bound(ph))**.65*A,angle=TAU*ph*sign;
  function aperture(amount){
    for(const i of lower)p[i][1]+=amount*cos(.45*PI*min(1,abs(p[i][0]-mouthX)/half));
  }
  switch(fx.motion){
  case 'eyebrow_wave_wink':{
    const xs=allBrows.map(i=>p[i][0]),left=min(...xs),span=max(.2,max(...xs)-left);
    const theta=i=>wave((p[i][0]-left)/span);
    const browOnly=fx.protectedLids||B===0;
    for(const j of [0,1]){
      // The control map uses unlabelled dots. Keep the trough separated from
      // the upper lid in eye-aligned coordinates, even on a tilted portrait.
      const upperLid=min(...lids[j].slice(0,9).map(i=>p[i][1]));
      const row=arch[j];
      for(let k=0;k<5;k++){
        const pair=[row[k],row[9-k]];
        const room=max(0,upperLid-.12-max(...pair.map(i=>p[i][1])));
        for(const i of pair){
          const a=theta(i),down=-.24*A*sin(a);
          p[i][1]+=browOnly&&down>0?room*Math.tanh(down/max(room,1e-6)):down;
          p[i][0]+=.025*A*cos(a);
        }
      }
    }
    if(browOnly)break;
    for(const i of [130,247,30,29,27,28,56,190,359,467,260,259,257,258,286,414])p[i][1]-=.055*A*sin(theta(i));
    for(const j of [0,1]){
      const v=sin(theta(468+j*5)),wink=bound((-v-.15)/.85)**.85*min(1.3,A*B);
      blink(j,wink-.35*A*B*bound((v-.35)/.65),.25*wink);
    }break;
  }
  case 'mouth_wave':{
    for(const i of lips){
      const u=bound(.5+(p[i][0]-mouthX)/(2*half)),a=wave(u),taper=.45+.55*sin(u*PI);
      const part=(.5+.5*cos(a))*.045*B*(lower.includes(i)?.95:upper.includes(i)?-.45:0);
      p[i][1]+=(-.17*sin(a)+part)*A*taper;p[i][0]+=.025*cos(a)*A*taper*min(1,B);
    }
    chin(.03*cos(TAU*ph)*A,-.08*sin(wave(.5))*A);break;
  }
  case 'rodent_chew_circle':{
    const puck=min(1.3,.72*A),bite=.5+.5*sin(2*angle),x=.14*A*cos(angle),y=.11*A*sin(angle);
    for(const i of lips){
      p[i][0]=mouthX+(p[i][0]-mouthX)*max(.46,1-.36*puck-.06*bite*A)+x;
      p[i][1]=mouthY+(p[i][1]-mouthY)*(1+.22*puck-.14*bite*A)+y;
    }
    const nib=max(0,y);shift(lower,0,nib);chin(x*.75,y*.75+nib*.65);
    const a=angle-.62,origin=p[1][0];
    for(const i of nose)p[i][0]+=(p[i][0]-origin)*(.08+.08*sin(2*a))*A*B;
    shift(nose,.07*cos(a)*A*B,(.055*sin(a)-.025)*A*B);break;
  }
  case 'strong_wink':{
    const j=Number(positive===fx.reverse),side=j?1:-1,cheek=env*B;
    blink(j,1.15*env,min(1.5,env*(.85+.5*B)));blink(1-j,-.25*cheek);
    shift(arch[j],-side*.03*env,.16*env);shift(arch[1-j],0,-.08*cheek);
    shift(j?[263,446,359]:[33,226,130],-.025*side*env,-.035*env);
    shift(j?[346,347,280,352,330,425]:[117,118,50,123,101,205],side*.028*cheek,-.10*cheek);
    for(const i of lips){
      const weight=bound(((p[i][0]-mouthX)*side/half+.45)/1.45)**1.45*cheek;
      p[i][0]+=side*.13*weight;p[i][1]-=.25*weight;
    }
    shift(j?[327,326,294,278]:[98,97,64,48],side*.035*cheek,-.075*cheek);
    chin(.05*side*cheek,-.06*cheek);break;
  }
  case 'soundwave_ripple':{
    const h=dir==='left_to_right'||dir==='right_to_left';
    for(const v of p){
      const a=TAU*(ph-sign*(h?(v[0]+1.1)/2.2:(v[1]+.6)/2)*wc);
      v[0]+=A*(h?.045*B*cos(a):.21*sin(a));v[1]+=A*(h?.19*sin(a):.05*B*cos(a));
    }break;
  }
  case 'bass_shockwave':{
    const cx=p[1][0],cy=p[1][1]+.12,progress=positive?ph:1-ph;
    for(const v of p){
      const x=v[0]-cx,y=v[1]-cy,r=hypot(x,y);
      const dr=(r-1.45*progress)*max(.5,wc)/.32;
      const push=.17*A*exp(-.5*dr*dr)/max(.001,r);
      v[0]+=x*push;v[1]+=y*push;
    }
    const pop=.3*A*B*exp(-.5*((progress-.12)/.16)**2);
    shift(lower,0,pop);chin(0,.75*pop);break;
  }
  case 'audio_eq_face':{
    const beat=offset=>sin(TAU*(ph-sign*wc*offset)),gain=o=>A*max(0,beat(o))**1.3;
    for(const j of [0,1]){
      shift(temples[j],0,-.14*gain(j?.78:0));shift(arch[j],0,-.2*gain(j?.58:.18));
      blink(j,-.55*A*B*beat(j?.68:.28));
    }
    const m=gain(.38);shift(lower,0,.34*m);shift(upper,0,-.06*m);chin(0,.25*m);break;
  }
  case 'vocal_vibrato_trill':{
    const a=TAU*ph*max(2,3*wc),trill=sin(a),open=(.45+.32*trill)*A;
    for(const i of lips)p[i][0]=mouthX+(p[i][0]-mouthX)*max(.58,1-.26*cos(a)*A);
    aperture(.38*open);shift(upper,0,-.06*open);chin(0,.28*open);
    shift(allBrows,0,-(.06+.045*trill)*A*B);
    for(const j of [0,1])blink(j,max(0,-trill)*.28*A*B);break;
  }
  case 'crossed_eyes_goofy':
  case 'wall_eyed_derp':{
    const cross=fx.motion==='crossed_eyes_goofy';
    for(const j of [0,1]){
      blink(j,cross?-.55*env:-.50*A);
      const row=lids[j],c=468+5*j,outerSide=j?1:-1;
      const dest=p[row[Number(!!j!==cross)*8]],span=abs(p[row[0]][0]-p[row[8]][0]);
      const margin=max(.16*span,.9*hypot(p[c+1][0]-p[c][0],p[c+1][1]-p[c][1]));
      const pull=cross?min(1,.95*env):min(1,A)*(.58+.38*cos(angle));
      const x=(dest[0]+(cross?1:-1)*outerSide*margin-p[c][0])*pull;
      const y=cross?(dest[1]-p[c][1])*.35*pull:outerSide*sin(angle)*max(.015,(p[row[12]][1]-p[row[4]][1])*.5-margin*.35)*min(1,A);
      shift([c,c+1,c+2,c+3,c+4],x,y);
      if(!cross)shift(arch[j],0,-outerSide*sin(angle)*.15*A*B);
    }
    if(cross){
      const g=env*B;shift(allBrows,0,-.12*g);shift(nose,0,-.055*g);
      for(const i of lips)p[i][0]=mouthX+(p[i][0]-mouthX)*max(.6,1-.24*g)+.06*g;
      aperture(.18*g);chin(0,.13*g);
    }else shift(lips,cos(angle)*.09*A*B,0);
    break;
  }
  case 'rubber_vortex':{
    const cx=p[1][0],cy=p[1][1]+.08,sigma=.72/max(.5,wc*.7),maxTwist=32*PI/180*A*sin(angle);
    for(let i=0;i<p.length;i++){
      if(oval.includes(i))continue;
      const x=p[i][0]-cx,y=p[i][1]-cy,a=maxTwist*exp(-(x*x+y*y)/(2*sigma*sigma));
      p[i]=[cx+x*cos(a)-y*sin(a),cy+x*sin(a)+y*cos(a)];
    }break;
  }
  case 'inhale_squash_pop':{
    const val=-sin(TAU*ph)*A,cx=p[1][0],cy=p[1][1]+.05;
    if(val<0){
      const sq=min(1.4,-val);
      for(let i=0;i<p.length;i++)if(!oval.includes(i)){
        p[i][0]+=(cx-p[i][0])*.28*sq;p[i][1]+=(cy-p[i][1])*.25*sq;
      }
      for(const j of [0,1])blink(j,1.05*sq,.65*sq);
    }else{
      const pop=min(1.5,val);shift(allBrows,0,-.24*pop);
      for(const j of [0,1]){blink(j,-.85*pop);shift(temples[j],(j?1:-1)*.06*pop*B,-.06*pop*B)}
      shift(lower,0,.40*pop);shift(upper,0,-.07*pop);chin(0,.30*pop);
    }break;
  }
  }
  for(let i=0;i<p.length;i++){
    const [u,v]=p[i],pt=points[i];
    pt[0]+=(x0+(u+.5)*dx-v*dy-pt[0])*mix;
    pt[1]+=(y0+(u+.5)*dy+v*dx-pt[1])*mix;
  }
}
