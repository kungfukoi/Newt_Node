import {supportedDelivery} from "./output-format.mjs";
import {faceDetector, png, photoFrame} from './tracking.mjs';

const size=640;
const gap=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const midpoint=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
const smooth=x=>x<=0?0:x>=1?1:x*x*(3-2*x);
const eyeIds=[[33,133,159,145],[362,263,386,374]];

// Use the canthi for position and the line between eyes for roll. The lids
// themselves move substantially during a blink and make poor tracking anchors.
export function measureEyes(landmarks,width=size,height=size){
  const points=landmarks.map(p=>({x:p.x*width,y:p.y*height}));
  const centers=eyeIds.map(([a,b])=>midpoint(points[a],points[b]));
  const angle=Math.atan2(centers[1].y-centers[0].y,centers[1].x-centers[0].x);
  return eyeIds.map(([a,b,top,bottom],index)=>{
    const width=gap(points[a],points[b]);
    const aperture=gap(points[top],points[bottom])/width;
    if(!Number.isFinite(aperture)||width<14)throw Error('Eyes are too small or occluded to track.');
    return {x:centers[index].x,y:centers[index].y,width,angle,aperture};
  });
}

function canvas(w=size,h=w){
  const c=document.createElement('canvas');
  c.width=w;c.height=h;
  return c.getContext('2d',{willReadFrequently:true});
}

// Feather a small ellipse around each eye, leaving the animated brows,
// bridge of the nose and cheeks in the generated frame.
function eyePatch(source,eye){
  const patch=canvas(160,88);
  patch.translate(80,44);
  patch.scale(100/eye.width,100/eye.width);
  patch.rotate(-eye.angle);
  patch.drawImage(source,-eye.x,-eye.y);
  patch.setTransform(77,0,0,43,80,44);
  const mask=patch.createRadialGradient(0,0,0,0,0,1);
  mask.addColorStop(0,'white');
  mask.addColorStop(.62,'white');
  mask.addColorStop(.8,'rgba(255,255,255,.48)');
  mask.addColorStop(1,'rgba(255,255,255,0)');
  patch.globalCompositeOperation='destination-in';
  patch.fillStyle=mask;
  patch.fillRect(-2,-2,4,4);
  return patch.canvas;
}

function restore(ctx,eye,reference,opacity){
  if(!opacity)return;
  ctx.save();
  ctx.translate(eye.x,eye.y);
  ctx.rotate(eye.angle);
  ctx.scale(eye.width/100,eye.width/100);
  ctx.globalAlpha=opacity;
  ctx.drawImage(reference.patch,-80,-44);
  ctx.restore();
}

function waitFor(video,event){
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(fail,15000);
    function clean(){
      clearTimeout(timer);
      video.removeEventListener('error',fail);
      video.removeEventListener(event,ready);
    }
    function fail(){clean();reject(Error('Could not decode the selected MoGraph video.'))}
    function ready(){clean();resolve()}
    video.addEventListener('error',fail);
    video.addEventListener(event,ready);
  });
}

export async function openEyes(url,update=()=>{}){
  const video=document.createElement('video');
  video.muted=true;video.playsInline=true;video.preload='auto';
  try{
    const loaded=waitFor(video,'loadeddata');
    video.src=url;
    await loaded;
    const n=Math.round(video.duration*24);
    if(!supportedDelivery(video.videoWidth,video.videoHeight)||![73,121,169,241].includes(n))
      throw Error('Choose a supported Face Director result at 24 fps.');
    const detector=await faceDetector(),ctx=canvas(video.videoWidth,video.videoHeight);
    const photographic=Math.max(video.videoWidth,video.videoHeight)>640;
    async function read(i){
      const ready=waitFor(video,'seeked');
      video.currentTime=(i+.45)/24;
      await ready;
      ctx.drawImage(video,0,0);
      const result=detector.detect(ctx.canvas);
      const points=result.faceLandmarks[0];
      if(!points)throw Error('Face tracking lost at frame '+i+'. The original is unchanged.');
      const blink=Math.max(...result.faceBlendshapes[0].categories.filter(c=>c.categoryName.startsWith('eyeBlink')).map(c=>c.score));
      return {eyes:measureEyes(points,video.videoWidth,video.videoHeight),blink};
    }
    // Prefer an early, unobscured view from this very clip for matching color
    // and gaze. If the first frame starts closed, sample further into the take.
    let refs,score=0,baseline;
    for(let i=0;i<n;i+=i<4?1:5){
      update(0,n);
      const {eyes,blink}=await read(i);
      if(blink>.35)continue;
      const next=Math.min(...eyes.map(e=>e.aperture));
      if(next>score){
        refs=eyes.map(e=>({...e,patch:eyePatch(ctx.canvas,e)}));
        score=next;baseline=blink;
      }
      if(score>=.27)break;
    }
    if(score<.18)throw Error('No clear open-eye reference found in this result.');
    const frames=[];
    for(let i=0;i<n;i++){
      update(i+1,n);
      const {eyes,blink}=await read(i);
      // Keep both eyes in sync on the transition into and out of a blink.
      const ratio=Math.min(...eyes.map((e,j)=>e.aperture/refs[j].aperture));
      const opacity=smooth(Math.max((.99-ratio)/.18,(blink-baseline-.02)/.12));
      eyes.forEach((eye,j)=>restore(ctx,eye,refs[j],opacity));
      frames.push(photographic?await photoFrame(ctx.canvas,n):await png(ctx.canvas));
    }
    return {n,frameCodec:photographic?'jpeg':'png',frames:new Blob(frames,{type:'application/octet-stream'})};
  }finally{
    video.removeAttribute('src');
    video.load();
  }
}
