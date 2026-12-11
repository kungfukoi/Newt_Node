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
export async function frames(face,tracks,n,mode,update=()=>{}){
  const c=document.createElement('canvas');c.width=c.height=640;
  const ctx=c.getContext('2d'),box=fit(face.img,640,640),data=[];
  draw(ctx,face.base,{},'Source',mesh,face.img,box);
  const image=await png(c);
  for(let i=0;i<n;i++){
    draw(ctx,face.base,pose(tracks,i),mode,mesh,face.img,box);
    data.push(await png(c));update(i+1);
  }
  return {image,frames:new Blob(data,{type:'application/octet-stream'})};
}
