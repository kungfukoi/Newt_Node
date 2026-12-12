import React, { useEffect, useMemo, useRef, useState } from "react";
import { moGraphApi } from "../api/newtApi.js";
import { sliceSettings } from "../timeSlice.js";
import { geometry, paintStrip, slicePlan } from "../timeSliceSampling.js";
import TimeSliceControls from "./TimeSliceControls.jsx";

async function loadPreview(source, width, height, mask, signal) {
  const { image, cols, count, ...clip } = await moGraphApi.slicePreview({ source, width, height }, signal);
  signal.throwIfAborted();
  const img = new Image();
  img.src = "data:image/jpeg;base64," + image;
  await img.decode();
  signal.throwIfAborted();
  const canvas = document.createElement("canvas");
  canvas.width=clip.width; canvas.height=clip.height;
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  const frames=[];
  for (let i=0; i<count; i++) {
    ctx.drawImage(img,(i%cols)*clip.width,Math.floor(i/cols)*clip.height,clip.width,clip.height,0,0,clip.width,clip.height);
    const rgba=ctx.getImageData(0,0,clip.width,clip.height).data;
    if (mask) {
      const gray=new Uint8Array(clip.width*clip.height);
      for (let p=0;p<gray.length;p++) gray[p]=Math.round(.299*rgba[4*p]+.587*rgba[4*p+1]+.114*rgba[4*p+2]);
      frames.push(gray);
    } else frames.push(rgba);
  }
  return { ...clip, at:index=>frames[Math.min(frames.length-1,Math.round(index/clip.stride))] };
}

function useClip(source, width, height, mask=false) {
  const [state,setState]=useState(null);
  const key=JSON.stringify([source,width,height]);
  useEffect(()=>{
    if (!source) return;
    const ctl=new AbortController();
    loadPreview(source,width,height,mask,ctl.signal).then(
      clip=>{if (!ctl.signal.aborted) setState({key,clip});},
      error=>{if (!ctl.signal.aborted) setState({key,error:error.message});}
    );
    return ()=>ctl.abort();
  },[source,width,height,mask,key]);
  return source && state?.key===key ? state : {};
}

export default function TimeSliceEditor({ inputs, initial, onClose }) {
  const [settings,setSettings]=useState(()=>sliceSettings(initial));
  const [playing,setPlaying]=useState(true);
  const [frame,setFrame]=useState(0);
  const [retry,setRetry]=useState(0);
  const dialog=useRef(null);
  useEffect(()=>{dialog.current.showModal();},[]);
  return <dialog ref={dialog} className="slice-editor" aria-label="TimeSlice editor"
    onCancel={e=>{e.preventDefault();onClose();}} onKeyDown={e=>e.stopPropagation()}
    onClick={e=>e.stopPropagation()} onPointerDown={e=>e.stopPropagation()} onWheel={e=>e.stopPropagation()}>
    <header><h2>TimeSlice</h2><div><button onClick={()=>onClose()}>Cancel</button>
      <button className="slice-apply" onClick={()=>onClose(settings)}>Apply</button></div></header>
    <section className="slice-workspace">
      <SliceMonitor key={retry} {...{inputs,settings,playing,setPlaying,frame,setFrame}} retry={()=>setRetry(n=>n+1)} />
      <aside aria-label="TimeSlice controls"><TimeSliceControls raw={settings} save={setSettings} /></aside>
    </section>
  </dialog>;
}

function SliceMonitor({inputs,settings,playing,setPlaying,frame,setFrame,retry}) {
  const canvas=useRef(null), liveFrame=useRef(0), surface=useRef(null);
  const source=useClip(inputs.videoIn), a=source.clip;
  const dual=settings.effect==="Dual";
  const sourceB=useClip(a && dual && inputs.videoBIn,a?.width,a?.height);
  const mask=useClip(a && inputs.sliceMaskIn,a?.width,a?.height,true);
  const b=sourceB.clip, matte=mask.clip;
  const error=source.error || sourceB.error || mask.error;
  const missing=!inputs.videoIn ? "Connect a clip to Video A to preview." : dual && !inputs.videoBIn ? "Connect Video B to preview Dual." : "";
  const ready=a && (!dual || b) && (!inputs.sliceMaskIn || matte) && !missing && !error;
  const plan=useMemo(()=>ready ? slicePlan(settings,dual?[a.frames,b.frames]:[a.frames]) : null,[ready,settings,dual,a,b]);
  const total=plan?.frames || 1, t=Math.min(total-1,frame);
  liveFrame.current=t;
  useEffect(()=>{
    if (!plan || !playing) return;
    const start=performance.now(), from=liveFrame.current;
    let id;
    function tick(now) {
      setFrame((from+Math.floor((now-start)*a.fps/1000))%total);
      id=requestAnimationFrame(tick);
    }
    id=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(id);
  },[playing,a,total,!!plan,setFrame]);
  useEffect(()=>{
    if (!plan || !canvas.current) return;
    const {width,height}=a, ctx=canvas.current.getContext("2d");
    if (!surface.current || surface.current.width!==width || surface.current.height!==height) {
      surface.current=ctx.createImageData(width,height);
      surface.current.data.fill(255);
    }
    const {map,count,angle,indices}=plan.at(t);
    const samples=map.map((src,i)=>(src?b:a).at(indices[i]));
    const geo=geometry(settings,count,angle,width,height);
    paintStrip({s:{...settings,blend:settings.blend*width/a.sourceWidth},geo,count,samples,width,y:0,size:width*height,
      matte:matte?.at(t),original:matte && a.at(plan.original(t)),channels:4,out:surface.current.data});
    ctx.putImageData(surface.current,0,0);
  },[a,b,matte,plan,settings,t]);
  return <div className="slice-monitor">
    <div className="slice-screen">{plan ? <canvas ref={canvas} width={a.width} height={a.height} aria-label="TimeSlice live preview" /> :
      <p role="status">{missing || error || "Preparing preview frames…"}{error && <button onClick={retry}>Retry</button>}</p>}</div>
    <div className="slice-transport"><button disabled={!plan} onClick={()=>setPlaying(!playing)}>{playing?"Pause":"Play"}</button>
      <input type="range" aria-label="Preview frame" min="0" max={total-1} value={t} disabled={!plan}
        onChange={e=>{setPlaying(false);setFrame(e.target.valueAsNumber);}} />
      <output>{plan ? (t+1)+" / "+total : "—"}</output></div>
    {plan && <small>{a.width} × {a.height} preview · {a.fps.toFixed(2)} fps{a.stride>1 ? " · sampled frames" : ""}</small>}
  </div>;
}
