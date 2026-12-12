import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import express from "express";
import ffmpeg from "ffmpeg-static";
import ffprobe from "@ffprobe-installer/ffprobe";
import { sliceSettings } from "../src/timeSlice.js";
import { slicePlan } from "../src/timeSliceSampling.js";
import { renderSlices } from "../server/routes/timeSliceEngine.js";
import { registerMoGraphRoutes } from "../server/routes/mograph.js";
import { nodeSchedulingKey } from "../src/nodeScheduling.js";

const execute = promisify(execFile);
async function scratch(t) {
  const dir = await mkdtemp(path.join(tmpdir(), "timeslice-test-"));
  t.after(() => rm(dir, { recursive:true, force:true }));
  return name => path.join(dir, name);
}

test("TimeSlice samples distinct frames and sources, blends edges and respects matte polarity", async t => {
  const file = await scratch(t);
  const width = 5;
  for (const [i, source] of ["a","b"].entries()) {
    await writeFile(file(source), Buffer.from(Array.from({length:45}, (_, k) => i*100 + 20*Math.floor(k/15))));
  }
  await writeFile(file("mask"), Buffer.from([255,255,255,128,0]));
  async function render(raw, mask = false) {
    const dual = raw.effect === "Dual";
    const frames = renderSlices({ settings:sliceSettings({ slices:2, ...raw }), paths:dual ? [file("a"),file("b")] : [file("a")],
      lengths:dual ? [3,3] : [3], width, height:1, output:file("out"), maskPath:mask && file("mask"), maskFrames:1 });
    return { frames, pixels:[...await readFile(file("out"))].filter((_,i)=>i%3===0) };
  }
  assert.deepEqual((await render({})).pixels.slice(0,5), [0,0,20,20,20]);
  assert.deepEqual((await render({blend:4})).pixels.slice(0,5), [0,5,10,15,20]);
  assert.deepEqual((await render({},true)).pixels.slice(0,5), [0,0,20,10,0]);
  assert.deepEqual((await render({output:"Mask"},true)).pixels.slice(0,5), [255,255,255,128,0]);
  assert.deepEqual((await render({output:"Slice edges"})).pixels.slice(0,5), [0,0,255,0,0]);
  assert.deepEqual((await render({effect:"Dual", offsetB:0})).pixels.slice(0,5), [0,0,100,100,100]);
  assert.equal((await render({loop:"trim"})).frames, 2);
  assert.equal(slicePlan(sliceSettings({effect:"Wave", maxOffset:2, loop:"trim"}),[9]).frames,5);
  assert.equal(nodeSchedulingKey({type:"mograph",data:{moGraphTool:"TimeSlice",moGraphMode:"fal"}}),"localMedia");
  assert.throws(() => sliceSettings({slices:0}), /Slices/);
});

test("MoGraph HTTP route renders Cascade, Wave and Dual as managed MP4s", async t => {
  const file = await scratch(t);
  await execute(ffmpeg, ["-v","error","-f","lavfi","-i","testsrc2=s=64x48:r=8:d=1","-f","lavfi","-i","sine=d=1",
    "-c:v","libx264","-pix_fmt","yuv420p","-c:a","aac",file("a.mp4")]);
  await execute(ffmpeg, ["-v","error","-f","lavfi","-i","color=red:s=32x32:r=8:d=1","-c:v","libx264",file("b.mp4")]);
  const probe = async f => {
    const { stdout } = await execute(ffprobe.path, ["-v","error","-show_streams","-of","json",f]);
    const streams = JSON.parse(stdout).streams, v = streams.find(x => x.codec_type === "video");
    return { width:v.width, height:v.height, fps:8, frameRate:v.avg_frame_rate, num_frames:Number(v.nb_frames), hasAudio:streams.some(x=>x.codec_type==="audio") };
  };
  const app = express(), history = [];
  app.use(express.json());
  registerMoGraphRoutes(app, { ffmpeg, probeVideoFile:probe, resolveAsset:async name => ({filePath:file(name)}),
    createTarget:async () => ({fileName:"out.mp4",filePath:file("out.mp4"),publicPath:"/outputs/out.mp4"}),
    appendHistory:async row=>history.push(row), projectFromBody:()=>({}),nodeFromBody:()=>({}) });
  const server = app.listen(0,"127.0.0.1");
  await new Promise(resolve => server.once("listening",resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const preview = await fetch("http://127.0.0.1:"+server.address().port+"/api/mograph/timeslice-preview",{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({source:"a.mp4"}) });
  const sheet = await preview.json();
  assert.equal(preview.status,200,sheet.error);
  assert.equal(sheet.frames,8);
  assert.equal(sheet.width,64);
  assert.equal(sheet.count,8);
  assert.ok(Buffer.from(sheet.image,"base64").length>100);
  for (const effect of ["Cascade","Wave","Dual"]) {
    const form = new FormData();
    form.set("mode","TimeSlice"); form.set("videoA","a.mp4"); form.set("videoB","b.mp4");
    form.set("settings", JSON.stringify({effect,slices:3, maxOffset:1, loop:"trim", animate:true, slicesEnd:3, offsetEnd:1,
      offsetBEnd:1, angleEnd:30, output:effect==="Dual"?"Slice edges":"Sliced video"}));
    const response = await fetch("http://127.0.0.1:"+server.address().port+"/api/node/mograph",{method:"POST",body:form});
    const result = await response.json();
    assert.equal(response.status,200,result.error);
    const verified = await probe(file("out.mp4"));
    assert.equal(verified.num_frames,result.item.video.num_frames);
    assert.ok(verified.num_frames>0 && verified.num_frames<8);
    assert.equal(verified.hasAudio,effect!=="Dual");
    assert.equal(verified.width,64);
    assert.equal(result.item.url,"/outputs/out.mp4");
  }
  assert.deepEqual(history.map(x=>x.mode),["Cascade","Wave","Dual"]);
  assert.equal((await readdir(file("."))).length,3);
});
