import {activeEffects,applyMotion} from './motion.mjs';
export const groups = {
  Eyes:{look:['Gaze X',-100],vertical:['Gaze Y',-100],blinkL:['Blink L',0],blinkR:['Blink R',0]},
  Brows:{furrow:['Furrow',-150,150],wave:['S-wave',-150,150]},
  BrowL:{left:['Lift L',-150,150],innerL:['Inner L',-150,150],archL:['Arch L',-150,150],tailL:['Tail L',-150,150]},
  BrowR:{right:['Lift R',-150,150],innerR:['Inner R',-150,150],archR:['Arch R',-150,150],tailR:['Tail R',-150,150]},
  Mouth:{smile:['Smile',-100],open:['Jaw open',0],purse:['Pucker',0]},
  Head:{yaw:['Turn',-60,60],pitch:['Nod',-45,45],roll:['Tilt',-45,45]}
};
export const names=Object.keys(groups);
export const zero=g=>Object.fromEntries(Object.keys(groups[g]).map(k=>[k,0]));
export const neutral=Object.assign({},...names.map(zero));
export const clamp=(n,a=0,b=1)=>Math.max(a,Math.min(n,b));
export const key=(t,v={},ease='Smooth')=>({t,v,ease});
export function sample(keys,t,g){
  let k=keys.findLast(x=>x.t<=t),n=keys.find(x=>x.t>t);
  let v={...zero(g),...k?.v};
  if(!n||k?.ease==='Hold') return v;
  let a=(t-(k?.t||0))/(n.t-(k?.t||0));
  if(k?.ease!=='Linear')a=a*a*(3-2*a);
  for(let id in v)v[id]+=((n.v[id]||0)-v[id])*a;
  return v;
}
export function pose(tracks,t){
  const controls=Object.assign({},...names.map(g=>sample(tracks[g]||[],t,g)));
  for(const {target,add,min,max,values} of tracks.modulation||[]){
    controls[target]=clamp((add?controls[target]:0)+(values[t]||0),min,max);
  }
  if(tracks.blinkMode==='open')controls.blinkL=controls.blinkR=0;
  if(tracks.link==='mirror'||tracks.link==='opposite'){
    const sign=tracks.link==='mirror'?1:-1;
    controls.right=sign*controls.left;
    for(const k of ['inner','arch','tail'])controls[k+'R']=sign*controls[k+'L'];
  }
  if(tracks.fx?.length)controls.fx=activeEffects(tracks,t);
  return controls;
}
export function demo(){
  const eyes=(t,look=0,b=0)=>key(t,{look,blinkL:b,blinkR:b});
  return {
    Eyes:[eyes(0),eyes(10),eyes(18,-96),eyes(33,-96),eyes(36,-96,100),eyes(40,-96),eyes(49,-96),eyes(61,0),eyes(96),eyes(99,0,100),eyes(103),eyes(120)],
    BrowL:[key(0),key(17),key(32,{left:93}),key(48,{left:93}),key(66),key(96),key(114,{left:-24})],
    BrowR:[key(0),key(17),key(32,{right:30}),key(48,{right:30}),key(66),key(96),key(114,{right:-24})],
    Brows:[key(0),key(96),key(114,{furrow:60})],
    Mouth:[key(0),key(55),key(76,{smile:93,open:19}),key(91,{smile:93,open:19}),key(111),key(120)],
    Head:[key(0),key(22),key(48,{yaw:-19,roll:-7,pitch:5}),key(57,{yaw:-19,roll:-7,pitch:5}),key(82,{roll:5,yaw:4,pitch:-4}),key(115)]
  };
}
export function fromScores(scores) {
  const s=Object.fromEntries(scores.map(c=>[c.categoryName,c.score]));
  const avg=name=>(s[name+'Left']+s[name+'Right'])/2;
  return {...neutral, blinkL:100*s.eyeBlinkLeft,blinkR:100*s.eyeBlinkRight,
    left:100*(s.browOuterUpLeft+s.browInnerUp*.6-s.browDownLeft),
    right:100*(s.browOuterUpRight+s.browInnerUp*.6-s.browDownRight),
    furrow:100*avg('browDown'),smile:100*(avg('mouthSmile')-avg('mouthFrown')),
    open:100*s.jawOpen,purse:100*s.mouthPucker,
    look:100*(s.eyeLookOutLeft+s.eyeLookInRight-s.eyeLookOutRight-s.eyeLookInLeft),
    vertical:100*(avg('eyeLookDown')-avg('eyeLookUp'))};
}
const oval=[10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109,10];
const lids=[[33,246,161,160,159,158,157,173,133,155,154,153,145,144,163,7,33],[362,398,384,385,386,387,388,466,263,249,390,373,374,380,381,382,362]];
const brows=[[70,63,105,66,107,55,65,52,53,46,70],[336,296,334,293,300,276,283,282,295,285,336]];
const outer=[61,185,40,39,37,0,267,269,270,409,291,375,321,405,314,17,84,181,91,146,61];
const inner=[78,191,80,81,82,13,312,311,310,415,308,324,318,402,317,14,87,178,88,95,78];
const nose=[[168,6,197,195,5,4,1],[98,97,2,326,327]];
const iris=[[469,470,471,472,469],[474,475,476,477,474]];
const lips=new Set([...outer,...inner]);
const jawLine=[234,93,132,58,172,136,150,149,152,378,379,365,397,288,361,323,454];
const mapIndices=[...jawLine,...brows.flatMap(a=>a.slice(0,5)),168,197,5,1,98,97,2,326,327,
 ...lids.flatMap(a=>[0,3,5,8,11,13].map(i=>a[i])),...[0,2,3,5,7,8,10,12,13,15,17,18].map(i=>outer[i]),...[0,3,5,7,10,13,15,17].map(i=>inner[i])];
export function deform(base,p){
  const d=base.map(a=>a.slice()),pt=i=>base[i],X=i=>pt(i)[0],Y=i=>pt(i)[1];
  const w=Math.hypot(X(454)-X(234),Y(454)-Y(234)),h=Y(152)-Y(10);
  const cx=(X(234)+X(454))/2,cy=(Y(10)+Y(152))/2,cz=(pt(234)[2]+pt(454)[2])/2;
  // Move the chin with the lower jaw, keeping the upper lip anchored.
  for(let i=0;i<468;i++){
    const a=d[i], u=clamp((Y(i)-Y(13))/(h*.21)), smile=p.smile/100;
    if(!lips.has(i)){
      a[1]+=u*w*.083*p.open/100;
      for(let j of [61,291]){
        const r=Math.hypot(X(i)-X(j),Y(i)-Y(j))/w;
        a[1]-=Math.exp(-r*r*48)*smile*w*.044;
      }
    }
  }
  for(const row of [outer,inner]){
    for(let n=0;n<20;n++){
      const i=row[n],a=d[i],u=Math.min(1,Math.abs((X(i)-X(13))/(X(291)-X(61))*2));
      a[1]+=w*((n>10?.109:-.012)*p.open*(1-u**2)-.064*p.smile*u**1.35)/100;
      a[0]+=(X(i)-X(13))*(p.smile*.0015-p.purse*.0036);
      a[2]-=w*.04*p.purse/100;
    }
  }
  for(let j=0;j<2;j++){
    const row=lids[j], b=(j?p.blinkL:p.blinkR)/100;
    for(let n=1;n<8;n++){
      const top=row[n],bot=row[16-n],y=Y(top)*.24+Y(bot)*.76;
      for(let i of [top,bot]) d[i][1]+=(y-Y(i))*b;
    }
    const c=468+5*j, gap=Math.abs(Y(row[12])-Y(row[4])),width=Math.abs(X(row[0])-X(row[8]));
    for(let i=c;i<c+5;i++){
      d[i][0]+=width*.225*p.look/100;
      d[i][1]=Y(c)+(Y(i)-Y(c))*(1-b)+gap*(.26*p.vertical/100*(1-b)+.23*b);
    }
    // Five landmarks on each rim, parameterized from inner end to tail.
    const side=j?'L':'R',lift=(j?p.left:p.right)/100,knit=p.furrow/100;
    const iod=Math.hypot(X(263)+X(362)-X(33)-X(133),Y(263)+Y(362)-Y(33)-Y(133))/2;
    for(const [index,i] of brows[j].slice(0,10).entries()){
      const s=Math.min(index,9-index)/4,u=j?s:1-s;
      const inner=(1-u)**1.6,arc=Math.sin(u*Math.PI);
      const shape=(p['inner'+side]||0)*Math.max(0,1-2*u)+(p['arch'+side]||0)*arc+(p['tail'+side]||0)*Math.max(0,2*u-1);
      d[i][1]+=iod*(-.17*lift*(.65+.55*arc)+.11*knit*inner);
      d[i][0]+=(j?-1:1)*iod*.09*knit*inner;
      d[i][1]-=iod*(.13*(p.wave||0)*Math.cos(u*Math.PI)+.15*shape)/100;
    }
    for(const i of (j?[359,467,260,259,257,258,286,414]:[130,247,30,29,27,28,56,190])){
      d[i][1]+=iod*(-.048*lift+.03*knit);
    }
  }
  if(p.fx?.length){
    const visibility=[1-p.blinkR/100,1-p.blinkL/100];
    for(const fx of p.fx)applyMotion(d,fx,{brows,lids,outer,inner,oval},visibility);
    Object.defineProperty(d,'visibility',{value:visibility});
  }
  // Rotate around a pivot behind the nose, in image-width units for all axes.
  const [y,a,r]=[-p.yaw,p.pitch,p.roll].map(n=>n*Math.PI/180),C=Math.cos,S=Math.sin;
  for(const v of d){
    const [x0,y0,z0]=[v[0]-cx,v[1]-cy,v[2]-cz];
    const x=x0*C(y)+z0*S(y),z=z0*C(y)-x0*S(y),yy=y0*C(a)-z*S(a);
    v[0]=cx+x*C(r)-yy*S(r);v[1]=cy+x*S(r)+yy*C(r);v[2]=cz+z*C(a)+y0*S(a);
  }
  return d;
}
export function draw(ctx,base,p,mode,mesh,image,box){
  const {width:W,height:H}=ctx.canvas;
  const {x,y,w,h}=box||{x:0,y:0,w:W,h:H};
  ctx.fillStyle=mode==='Rig'?'#10171b':'#000';ctx.fillRect(0,0,W,H);
  if(mode==='Overlay'||mode==='Source'){
    ctx.drawImage(image,x,y,w,h);
    if(mode==='Source')return;
    ctx.fillStyle='rgba(5,12,15,.22)';ctx.fillRect(x,y,w,h);
  }
  const shape=deform(base,p);
  const points=shape.map(([u,v,z])=>[x+u*w,y+v*w,z*w]);
  const visible=shape.visibility||[1-p.blinkR/100,1-p.blinkL/100];
  function dot(i,size){
    const a=points[i];ctx.moveTo(a[0]+size,a[1]);ctx.arc(a[0],a[1],size,0,Math.PI*2);
  }
  if(mode==='Control'){
    ctx.fillStyle='white';ctx.beginPath();
    for(let i of mapIndices)dot(i,Math.max(1.6,w*.004));
    for(let j=0;j<2;j++)if(visible[j]>.18)dot(468+j*5,w*.004);
    ctx.fill();return;
  }
  function line(seq){
    const a=points[seq[0]];ctx.moveTo(a[0],a[1]);
    for(let i of seq.slice(1))ctx.lineTo(points[i][0],points[i][1]);
  }
  if(mode==='Rig'){
    ctx.lineWidth=.6;ctx.strokeStyle='#88c8cf44';
    for(let i=0;i<mesh.length;i+=3){
      const ids=[mesh[i].start,mesh[i+1].start,mesh[i+2].start];
      const [a,b,c]=ids.map(j=>points[j]),u=b.map((n,j)=>n-a[j]),v=c.map((n,j)=>n-a[j]);
      const nx=u[1]*v[2]-u[2]*v[1],ny=u[2]*v[0]-u[0]*v[2],nz=u[0]*v[1]-u[1]*v[0];
      const intensity=clamp((nx*.4+ny*.5+nz*.75)*Math.sign(nz)/(Math.hypot(nx,ny,nz)||1));
      ctx.fillStyle='hsl(192 24% '+(10+intensity*36)+'%)';
      ctx.beginPath();line(ids);ctx.closePath();ctx.fill();ctx.stroke();
    }
    ctx.beginPath();line(inner);ctx.fillStyle='#102026';ctx.fill();
  }
  ctx.beginPath();ctx.fillStyle=mode==='Rig'?'#aeedeeaa':'#a2ffeca0';
  for(let i=0;i<468;i++)dot(i,Math.max(1.05,w*.0019));ctx.fill();
  ctx.lineJoin='round';ctx.lineWidth=Math.max(1.3,w*.0023);
  for(let [color,rows] of [['#6df6db',[oval,...nose]],['#d0fff3',[...lids,...brows]],['#ffc785',[outer,inner]]]){
    ctx.beginPath();for(let row of rows)line(row);ctx.strokeStyle=color;ctx.stroke();
  }
  for(let j=0;j<2;j++)if(visible[j]>.10){
    ctx.beginPath();line(iris[j]);ctx.strokeStyle='#b8ff85';ctx.stroke();
    ctx.beginPath();dot(468+j*5,w*.0048);ctx.fillStyle='#b8ff85';ctx.fill();
  }
}
