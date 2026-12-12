import {warpPoints,warpSignals,warpField,displace} from './warp.mjs';
import {decodeTracks} from './runtime.mjs';
import {fit,photoFrame,png} from './tracking.mjs';
import {outputFormat,renderSize} from './output-format.mjs';

export async function loadWarpImage(src) {
  const image=new Image();
  image.crossOrigin='anonymous';
  image.src=src;
  await image.decode();
  return image;
}

export function createSurface(canvas,image,mask,format,paid=false,region=[]) {
  const size=renderSize(format,paid);
  canvas.width=size.width;
  canvas.height=size.height;
  const rect=fit(image,format.width,format.height);
  const w=Math.max(2,Math.round(rect.w)), h=Math.max(2,Math.round(rect.h));
  const x=Math.round(rect.x)+2*Math.floor((size.width-format.width)/4);
  const y=Math.round(rect.y)+2*Math.floor((size.height-format.height)/4);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  function raster(img) {
    ctx.fillStyle='black';
    ctx.fillRect(0,0,size.width,size.height);
    ctx.drawImage(img,x,y,w,h);
    return ctx.getImageData(x,y,w,h);
  }
  let matte;
  if (mask) {
    const pixels=raster(mask).data;
    matte=new Uint8Array(w*h);
    for (let p=0;p<w*h;p++) matte[p]=Math.round(.299*pixels[4*p]+.587*pixels[4*p+1]+.114*pixels[4*p+2]);
  }
  if (region.length>=3) {
    ctx.fillStyle='black';
    ctx.fillRect(x,y,w,h);
    ctx.fillStyle='white';
    ctx.beginPath();
    for (const [u,v] of region) ctx.lineTo(x+u*w,y+v*h);
    ctx.fill();
    const pixels=ctx.getImageData(x,y,w,h).data;
    matte ??= new Uint8Array(w*h).fill(255);
    for (let p=0;p<w*h;p++) matte[p]=Math.round(matte[p]*pixels[4*p]/255);
  }
  const source=raster(image), result=ctx.createImageData(w,h);
  return {ctx,x,y,w,h,source,result,matte};
}

export function drawWarp(surface,clouds,t,signals,mode,selected=-1) {
  const {ctx,x,y,w,h,source,result,matte}=surface;
  const points=warpPoints(clouds,t,w,h,signals);
  ctx.fillStyle='#000';
  ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height);
  if (mode==='Source') ctx.putImageData(source,x,y);
  if (mode==='Overlay'||mode==='Edit') {
    if (points.some(p=>p.x!==p.u||p.y!==p.v)) {
      displace(source.data,result.data,w,h,warpField(points,w,h),matte);
      ctx.putImageData(result,x,y);
    } else ctx.putImageData(source,x,y);
  }
  if (mode==='Overlay'||mode==='Source') return points;
  ctx.save();
  ctx.translate(x,y);
  ctx.beginPath();
  ctx.rect(0,0,w,h);
  ctx.clip();
  if (mode==='Rig') {
    ctx.fillStyle='#11191e';
    ctx.fillRect(0,0,w,h);
    const mesh=warpField(points.map(p=>({...p,x:p.u,y:p.v,u:p.x,v:p.y})),w,h);
    const {cols,step,dx,dy}=mesh;
    const stride=Math.max(1,Math.round(w/step/35));
    const vertex=(i,j,first)=>{
      const k=i+j*cols;
      const alpha=matte ? (matte[j*step*w+i*step]||0)/255 : 1;
      const depth=Math.hypot(dx[k],dy[k])*alpha;
      const u=i*step+dx[k]*alpha,v=j*step+dy[k]*alpha-depth*.35;
      if (first) ctx.moveTo(u,v); else ctx.lineTo(u,v);
    };
    ctx.strokeStyle='#477b89';
    ctx.lineWidth=Math.max(.8,w/1100);
    ctx.beginPath();
    for (let j=0;j*step<h;j+=stride) for(let i=0;i*step<w;i++) vertex(i,j,i===0);
    for (let i=0;i*step<w;i+=stride) for(let j=0;j*step<h;j++) vertex(i,j,j===0);
    ctx.stroke();
  }
  for (const p of points) {
    const active=selected===p.index;
    const radius=mode==='Control' ? Math.max(2,Math.min(w,h)*.005) : (p.row?3.4:6);
    ctx.beginPath();
    ctx.arc(p.u,p.v,radius,0,2*Math.PI);
    ctx.fillStyle=mode==='Control'?'white':active?'#ffdc45':'#75e4d0';
    ctx.fill();
    if (mode==='Edit') {
      ctx.strokeStyle='#141417';
      ctx.lineWidth=1.4;
      ctx.stroke();
    }
  }
  ctx.restore();
  return points;
}

export async function renderWarp({take,portrait,warpMask,audioTracks=[],mode,format},update) {
  if (!take?.clouds?.some(c=>c.enabled)) throw Error('Place a point or a preset in Warp Director first.');
  const {n,clouds}=take;
  if (![73,121,169,241].includes(n)) throw Error('Choose a Warp Director duration.');
  const used=new Set(clouds.filter(c=>c.enabled).flatMap(c=>c.routes.map(r=>r.track)));
  const [image,mask,sounds]=await Promise.all([loadWarpImage(portrait),warpMask && loadWarpImage(warpMask),
    decodeTracks(audioTracks.filter(s=>used.has(s.id)))]);
  const signals=warpSignals(clouds,sounds,n);
  const canvas=document.createElement('canvas'),paid=mode==='fal';
  const surface=createSurface(canvas,image,mask,outputFormat(format),paid,take.region);
  const still=paid ? await png(canvas) : undefined;
  const data=[];
  for (let t=0;t<n;t++) {
    drawWarp(surface,clouds,t,signals,paid?'Overlay':mode);
    data.push(await photoFrame(canvas,n));
    update(t+1);
  }
  return {image:still,frameCodec:'jpeg',frames:new Blob(data,{type:'application/octet-stream'})};
}
