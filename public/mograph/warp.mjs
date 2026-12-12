import {curveValues} from './shaper.mjs';

export const layouts = {
  Point: {rows:0, columns:12},
  Ring: {rows:1, columns:12},
  Ripple: {rows:4, columns:18, radius:6, spacing:7, delay:2},
  Fan: {rows:3, columns:9, arc:120, angle:-90},
  Spiral: {rows:5, columns:6, radius:4, spacing:5, stagger:15},
  Line: {rows:6, columns:1, arc:0, radius:5, spacing:5}
};
export const channels = {
  x:['Move X',-60,60], y:['Move Y',-60,60], expand:['Expand',-90,150],
  twist:['Twist',-180,180], wave:['Wave',-30,30], phase:['Phase',-720,720]
};
export const neutral = Object.fromEntries(Object.keys(channels).map(id=>[id,0]));
export const clamp = (n,min,max)=>Math.min(max,Math.max(min,n));
export function cloudAt(type,x,y,name) {
  return {name,x,y,radius:14,spacing:7,arc:360,angle:0,stagger:0,falloff:18,delay:0,
    enabled:true,keys:[],routes:[],...layouts[type]};
}

export function poseAt(keys,t) {
  const a=keys.findLast(k=>k.t<=t) || {t:0,v:neutral};
  const b=keys.find(k=>k.t>t);
  if (!b || a.ease==='Hold' || a.t===t) return {...neutral,...a.v};
  let u=clamp((t-a.t)/(b.t-a.t),0,1);
  if (a.ease!=='Linear') u=u*u*(3-2*u);
  const out={...neutral,...a.v};
  for (const id of new Set([...Object.keys(out),...Object.keys(b.v)])) {
    out[id]=(a.v[id]||0)*(1-u)+(b.v[id]||0)*u;
  }
  return out;
}

export function warpSignals(clouds,sounds,n) {
  const signals=new Map();
  for (const cloud of clouds) {
    if (!cloud.enabled) continue;
    for (const route of cloud.routes) {
      const sound=sounds.find(s=>s.id===route.track);
      if (!sound) throw Error('Reconnect the audio for '+cloud.name+' or remove its assignment.');
      const [,min,max]=channels[route.target];
      signals.set(route,curveValues({...route,source:'Audio',min,max},n,sound.energy).values);
    }
  }
  return signals;
}

// Coordinates use the shorter image dimension so a circle stays round in every format.
export function warpPoints(clouds,t,width,height,signals=new Map()) {
  const unit=Math.min(width,height)/100;
  const points=[];
  for (const [index,c] of clouds.entries()) {
    if (!c.enabled) continue;
    const cx=c.x*width, cy=c.y*height;
    for (let row=0; row<=c.rows; row++) {
      const frame=t-Math.max(0,row-1)*c.delay;
      const pose=frame<0 ? {...neutral} : poseAt(c.keys,frame);
      for (const r of c.routes) pose[r.target]+=signals.get(r)?.[frame] || 0;
      const count=row && c.arc>0 ? c.columns : 1;
      const radius=row ? (c.radius+(row-1)*c.spacing)*unit : 0;
      for (let col=0; col<count; col++) {
        const pin=row+'_'+col;
        const fraction=count===1 ? 0 : c.arc===360 ? col/count : col/(count-1)-.5;
        const angle=(c.angle+c.arc*fraction+(row-1)*c.stagger)*Math.PI/180;
        const target=angle+pose.twist*Math.PI/180;
        const ripple=pose.wave*unit*Math.sin(2*angle+pose.phase*Math.PI/180);
        const distance=row ? radius*(1+pose.expand/100)+ripple : 0;
        const x=cx+radius*Math.cos(angle), y=cy+radius*Math.sin(angle);
        const u=cx+distance*Math.cos(target)+(pose.x+(pose['x'+pin]||0))*unit;
        const v=cy+distance*Math.sin(target)+(pose.y+(pose['y'+pin]||0))*unit;
        points.push({index,row,col,pin,x,y,u,v,reach:c.falloff*unit});
      }
    }
  }
  return points;
}

// Sample inverse displacement on a regular grid. The compact support leaves
// distant pixels fixed and averaging overlapping pins avoids adding their offsets.
export function warpField(points,width,height) {
  const step=Math.max(1,Math.ceil(Math.max(width,height)/180));
  const cols=Math.ceil(width/step)+1, rows=Math.ceil(height/step)+1;
  const dx=new Float32Array(cols*rows),dy=new Float32Array(cols*rows),weights=new Float32Array(cols*rows);
  for (const {x,y,u,v,reach} of points) {
    const radius=Math.max(reach,step*2,Math.hypot(x-u,y-v)*1.4);
    const left=Math.max(0,Math.floor((u-radius)/step)), right=Math.min(cols-1,Math.ceil((u+radius)/step));
    const top=Math.max(0,Math.floor((v-radius)/step)),bottom=Math.min(rows-1,Math.ceil((v+radius)/step));
    for (let j=top;j<=bottom;j++) {
      for (let i=left;i<=right;i++) {
        const d=((i*step-u)**2+(j*step-v)**2)/(radius*radius);
        if (d>=1) continue;
        const weight=(1-d)**3/(d+.001), k=j*cols+i;
        weights[k]+=weight;
        dx[k]+=(x-u)*weight;
        dy[k]+=(y-v)*weight;
      }
    }
  }
  for (let k=0;k<dx.length;k++) {
    dx[k]/=weights[k]+1;
    dy[k]/=weights[k]+1;
  }
  return {cols,step,dx,dy};
}

function bilinear(data,i,stride,a,b,skip=1) {
  return (data[i]*(1-a)+data[i+skip]*a)*(1-b)+(data[i+stride]*(1-a)+data[i+stride+skip]*a)*b;
}

export function displace(source,out,width,height,field,mask) {
  const {cols,step,dx,dy}=field;
  for (let y=0;y<height;y++) {
    const j=Math.floor(y/step), b=y/step-j;
    for (let x=0;x<width;x++) {
      const i=Math.floor(x/step), a=x/step-i, k=j*cols+i, p=y*width+x;
      const amount=mask ? mask[p]/255 : 1;
      const sx=clamp(x+amount*bilinear(dx,k,cols,a,b),0,width-1);
      const sy=clamp(y+amount*bilinear(dy,k,cols,a,b),0,height-1);
      const ix=Math.min(width-2,Math.floor(sx)),iy=Math.min(height-2,Math.floor(sy));
      const offset=(iy*width+ix)*4;
      for (let c=0;c<3;c++) out[4*p+c]=bilinear(source,offset+c,width*4,sx-ix,sy-iy,4);
      out[4*p+3]=255;
    }
  }
}
