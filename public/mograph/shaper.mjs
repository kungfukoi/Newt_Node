// Curve shaping and depth calibration adapted for MediaPipe. See SYSTMS-LICENSE.txt.
export const modes=['scale','invert','drop_pulse','bipolar_alternate','bipolar_swing','bipolar_centered','bipolar_random'];
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
export const defaults={mode:'bipolar_swing',source:'Beat',target:'yaw',strength:18,bias:0,gamma:1,smooth:0,offset:0,threshold:.35,seed:1,min:-60,max:60,bpm:100,inverted:false};
function hitSign(seed,index){
 const mask=0xffffffffffffffffn;
 function mix(value){
   let h=(value+0x9e3779b97f4a7c15n)&mask;
   h=((h^(h>>30n))*0xbf58476d1ce4e5b9n)&mask;
   h=((h^(h>>27n))*0x94d049bb133111ebn)&mask;
   return h^(h>>31n);
 }
 const hash=mix(mix(mix(mix(BigInt(Math.trunc(seed)))^BigInt(index))^9137n));
 return hash&0x80000000n?1:-1;
}

function segments(a,threshold){
 const hits=[];
 let start=-1,peak;
 for(let i=0;i<a.length;i++){
   if(start<0){
     if(a[i]<threshold)continue;
     start=peak=i;
     while(start>0&&a[start-1]<=a[start]&&a[start-1]>.0001)start--;
   }
   if(a[i]>a[peak])peak=i;
   if(a[i]<.55*threshold||i===a.length-1){
     let end=i;
     while(end<a.length-1&&a[end+1]<a[end]&&a[end]>.0001)end++;
     hits.push({start,peak,end});start=-1;
   }
 }
 return hits;
}

export function shape(input,opts){
 const f={...defaults,...opts},n=input.length;
 const raw=input.map((_,i)=>{
   const x=clamp(i+f.offset,0,n-1),k=Math.floor(x),v=input[k]+(input[Math.min(k+1,n-1)]-input[k])*(x-k);
   return Math.sign(v)*Math.abs(v)**Math.max(.1,f.gamma);
 });
 const a=raw.map(x=>clamp(x)),hits=segments(a,clamp(f.threshold,.02,.98));
 const signed=raw.some(x=>x<-.0001);
 let y;
 switch(f.mode){
  case 'invert':
   y=raw.map((v,i)=>1-(signed?(v+1)/2:a[i]));break;
  case 'drop_pulse':
   y=a.map(()=>0);
   hits.forEach(({peak,end},j)=>{
    const next=hits[j+1]?.start??Math.min(n-1,end+6);
    const length=clamp(next-peak,2,8);
    for(let d=1;d<=length&&peak+d<n;d++){
     const fall=Math.max(0,a[peak]-a[peak+d]);
     y[peak+d]=Math.max(y[peak+d],fall*Math.sin(Math.PI*d/length)**.7);
    }
   });
   break;
  case 'bipolar_alternate':case 'bipolar_random':{
   y=a.slice();
   const signs=[];
   let left=0;
   hits.forEach(({peak},j)=>{
    let sign=f.mode==='bipolar_random'?hitSign(f.seed,j):j%2?-1:1;
    if(j>1&&signs[j-1]===sign&&signs[j-2]===sign)sign=-sign;
    signs.push(sign);
    const next=hits[j+1]?.peak;
    let right=next?peak+1:n;
    for(let k=right+1;k<next;k++)if(a[k]<a[right])right=k;
    for(let k=left;k<right;k++)y[k]*=sign;
    left=right;
   });
   break;
  }
  case 'bipolar_centered':y=a.map(v=>2*v-1);break;
  case 'bipolar_swing':{
   y=a.map(()=>0);
   let prev=0,value=0;
   hits.forEach(({start,peak},j)=>{
    const ramp=Math.min(peak,Math.max(prev+1,Math.min(start,peak-3)));
    const target=(j%2?-1:1)*a[peak];
    y.fill(value,prev,ramp);
    for(let k=ramp;k<peak;k++){
     const u=(k-ramp)/(peak-ramp);
     y[k]=value+(target-value)*u*u*(3-2*u);
    }
    prev=peak;value=target;
   });
   y.fill(value,prev);y[0]=0;break;
  }
  default:y=raw;
 }
 if(f.inverted){
   if(f.mode==='drop_pulse')y=a;
   else if(f.mode.startsWith('bipolar')||(f.mode==='scale'&&signed))y=y.map(v=>-v);
   else y=y.map(v=>1-v);
 }
 if(f.smooth>.0001&&n>2){
   const sigma=clamp(f.smooth,0,.95)*7.5,r=Math.ceil(2.5*sigma);
   y=y.map((_,i)=>{
    let sum=0,total=0;
    for(let j=-r;j<=r;j++){
     const w=Math.exp(-.5*(j/Math.max(.25,sigma))**2);
     sum+=y[clamp(i+j,0,n-1)]*w;total+=w;
    }
    return sum/total;
   });
 }
 return y.map(v=>clamp(v*f.strength+f.bias,f.min,f.max));
}

export function curveValues(opts,n,energy,sample){
 const f={...defaults,...opts};
 const raw=Array.from({length:n},(_,i)=>{
  const phase=i*f.bpm/1440;
  if(f.source==='Audio')return energy?.[i]||0;
  if(f.source==='Sine')return .5-.5*Math.cos(phase*2*Math.PI);
  if(f.source==='Keys')return sample(i);
  return Math.exp(-.5*((phase-.5-Math.floor(phase))/.12)**2);
 });
 return {raw,values:shape(raw,f)};
}
export function depthShape(base,depth,amount=1,invert=false){
 const center=(i,j)=>(base[i][2]+base[j][2])/2;
 const pivot=center(234,454),iod=Math.max(.001,Math.hypot(...[0,1].map(k=>(base[263][k]+base[362][k]-base[33][k]-base[133][k])/2)));
 const vals=depth?.map(([median,near,far],i)=>{
   const edge=Math.abs(base[i][0]-base[1][0])>.82*iod||i===152;
   return invert?1-(edge?far:median):edge?near:median;
 });
 let mean=0,slope=0;
 if(vals){
   mean=vals.reduce((a,b)=>a+b,0)/vals.length;
   const sigma=Math.sqrt(vals.reduce((s,v)=>s+(v-mean)**2,0)/vals.length);
   if(sigma>.001)slope=iod*.255/sigma;
 }
 const zAvg=base.reduce((s,v)=>s+v[2],0)/base.length;
 return base.map(([x,y,z],i)=>{
   const delta=slope?clamp(zAvg+(mean-vals[i])*slope-z,-.35*iod,.35*iod):0;
   return [x,y,pivot+(z+.8*delta-pivot)*amount];
 });
}
export async function readDepth(face,url){
 const image=new Image();image.src=url;await image.decode();
 const c=document.createElement('canvas'),ratio=face.img.height/face.img.width;
 c.width=Math.round(900/Math.max(1,ratio));c.height=Math.round(c.width*ratio);
 const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0,c.width,c.height);
 const pixels=ctx.getImageData(0,0,c.width,c.height).data;
 const r=clamp(Math.round(.035*Math.abs(face.base[473][0]-face.base[468][0])*c.width),2,12);
 return face.base.map(([x,y])=>{
  const samples=[],u=Math.round(x*c.width),v=Math.round(y*c.width);
  for(let i=-r;i<=r;i++)for(let j=-r;j<=r;j++){
    const k=4*(clamp(i+u,0,c.width-1)+c.width*clamp(j+v,0,c.height-1));
    samples.push((.2126*pixels[k]+.7152*pixels[k+1]+.0722*pixels[k+2])/255);
  }
  samples.sort((a,b)=>a-b);
  return [.5,.8,.2].map(q=>samples[Math.floor(samples.length*q)]);
 });
}
