import {outputFormat, renderSize} from "./output-format.mjs";
import {FilesetResolver, FaceLandmarker} from './vendor/vision_bundle.mjs';
import {draw,pose,fromScores} from './rig.mjs';
let detector, backend;
export const mesh=FaceLandmarker.FACE_LANDMARKS_TESSELATION;
export async function faceDetector(delegate='CPU'){
  if(backend!==delegate){detector?.close();detector=null;backend=delegate}
  detector??=await FaceLandmarker.createFromOptions(await FilesetResolver.forVisionTasks('/mograph/vendor'),{
    baseOptions:{modelAssetPath:'/mograph/vendor/face_landmarker.task',delegate},runningMode:'IMAGE',outputFaceBlendshapes:true,numFaces:1
  });
  return detector;
}
export async function track(src,delegate='CPU'){
  const img=new Image();img.src=src;await img.decode();
  const detector=await faceDetector(delegate);
  let w=img.naturalWidth,h=img.naturalHeight;
  const temp=document.createElement('canvas'),s=Math.min(1,1440/Math.max(w,h));
  temp.width=Math.max(1,Math.round(w*s));temp.height=Math.max(1,Math.round(h*s));temp.getContext('2d').drawImage(img,0,0,temp.width,temp.height);
  const start=performance.now(),result=detector.detect(temp),ms=performance.now()-start,landmarks=result.faceLandmarks[0];
  if(!landmarks)throw Error('No face detected. Try a closer, front-facing portrait with both eyes visible.');
  return {img,ms,base:landmarks.map(p=>[p.x,p.y*h/w,p.z]),values:fromScores(result.faceBlendshapes[0].categories)};
}
export function fit(img,width,height){
  const ratio=Math.min(width/img.width,height/img.height),w=ratio*img.width,h=ratio*img.height;
  return {x:(width-w)/2,y:(height-h)/2,w,h};
}
export const png=c=>new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('Image export failed.')),'image/png'));
// Prefix photographic frames with their length so the server can validate each
// JPEG before encoding. Keep long, high-resolution takes within the upload limit.
export async function photoFrame(canvas,n){
  const budget=Math.floor(250*1024*1024/n)-4;
  for(const quality of [.94,.84,.70,.50,.32]){
    const image=await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('Frame export failed.')),'image/jpeg',quality));
    if(image.size>budget)continue;
    const header=new ArrayBuffer(4);new DataView(header).setUint32(0,image.size);
    return new Blob([header,image]);
  }
  throw Error("This take exceeds the frame upload limit. Choose a smaller resolution or a shorter take.");
}

export async function frames(face,tracks,n,mode,update=()=>{},format){
  const output=outputFormat(format),paid=mode==='fal',size=renderSize(output,paid);
  const photographic=mode==='Overlay' && output.edge>640;
  if(paid)mode='Control';
  const c=document.createElement('canvas');c.width=size.width;c.height=size.height;
  const ctx=c.getContext('2d'),box=fit(face.img,output.width,output.height),data=[];
  // Match FFmpeg’s centred crop on chroma-aligned coordinates.
  box.x+=2*Math.floor((size.width-output.width)/4);box.y+=2*Math.floor((size.height-output.height)/4);
  let image;
  if(paid){
    draw(ctx,face.base,{},'Source',mesh,face.img,box);
    image=await png(c);
  }
  for(let i=0;i<n;i++){
    draw(ctx,face.base,pose(tracks,i),mode,mesh,face.img,box);
    data.push(photographic?await photoFrame(c,n):await png(c));update(i+1);
  }
  return {image,frameCodec:photographic?'jpeg':'png',frames:new Blob(data,{type:'application/octet-stream'})};
}
