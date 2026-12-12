import { execFile } from "node:child_process";
import { mkdtemp, rename, rm, stat, statfs } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { Worker } from "node:worker_threads";
import { sliceSettings } from "../../src/timeSlice.js";

const run = promisify(execFile);

async function displaySize(ffmpeg, file, signal) {
  const { stdout } = await run(ffmpeg, ["-v","error","-i",file,"-map","0:v:0","-frames:v","1",
    "-c:v","wrapped_avframe","-f","framehash","-"], { windowsHide:true, signal, timeout:30000 });
  const dimensions = stdout.match(/#dimensions 0:\s*(\d+)x(\d+)/);
  if (!dimensions) throw Error("Could not read the clip’s display dimensions.");
  return { width:Number(dimensions[1]), height:Number(dimensions[2]) };
}

export async function timeSlicePreview(body, services, signal) {
  const source = await services.resolveAsset(body.source);
  let meta = await services.probeVideoFile(source.filePath);
  if (!meta.num_frames) meta = await services.probeVideoFile(source.filePath, { countFrames:true });
  const frames = meta.num_frames;
  if (!Number.isSafeInteger(frames) || frames < 1) throw Error("Could not read the frame count for this preview.");
  const display = await displaySize(services.ffmpeg, source.filePath, signal);
  const stride = Math.ceil(frames/180), count = Math.ceil(frames/stride);
  const scale = Math.min(1,480/Math.max(display.width,display.height),Math.sqrt(10000000/(count*display.width*display.height)));
  const width = body.width ?? Math.max(1,Math.round(display.width*scale));
  const height = body.height ?? Math.max(1,Math.round(display.height*scale));
  if (![width,height].every(n=>Number.isInteger(n)&&n>=1&&n<=480)) throw Error("Invalid preview dimensions.");
  const cols = Math.ceil(Math.sqrt(count)), rows = Math.ceil(count/cols);
  const filter = "select=not(mod(n\\,"+stride+")),scale="+width+":"+height+":flags=area,tile="+cols+"x"+rows;
  const { stdout } = await run(services.ffmpeg, ["-hide_banner","-loglevel","error","-nostdin","-i",source.filePath,
    "-map","0:v:0","-an","-vf",filter,"-frames:v","1","-c:v","mjpeg","-q:v","3","-f","image2pipe","pipe:1"],
    { windowsHide:true,encoding:"buffer",maxBuffer:48*1024*1024,timeout:180000,signal });
  if (!stdout.length) throw Error("TimeSlice could not decode the preview.");
  return { width,height,sourceWidth:display.width,frames,fps:meta.fps||24,stride,count,cols,image:stdout.toString("base64") };
}

function sliceFrames(job, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./timeSliceEngine.js", import.meta.url), { workerData: { timeSlice: job } });
    let frames;
    const stop = () => worker.terminate();
    signal?.addEventListener("abort", stop, { once: true });
    worker.on("message", count => { frames = count; });
    worker.on("error", reject);
    worker.on("exit", code => {
      signal?.removeEventListener("abort", stop);
      if (code || !frames || signal?.aborted) reject(Error("TimeSlice rendering stopped."));
      else resolve(frames);
    });
  });
}

export async function renderTimeSlice(body, services, signal) {
  const settings = sliceSettings(JSON.parse(body.settings || "{}"));
  if (!body.videoA || (settings.effect === "Dual" && !body.videoB)) throw Error("Connect the required TimeSlice video inputs.");
  const urls = settings.effect === "Dual" ? [body.videoA, body.videoB] : [body.videoA];
  if (body.mask) urls.push(body.mask);
  const assets = await Promise.all(urls.map(url => services.resolveAsset(url)));
  const info = await Promise.all(assets.map(a => services.probeVideoFile(a.filePath)));
  if (info.some(v => !v.width || !v.height) || !info[0].fps) throw Error("TimeSlice could not read the connected footage or mask.");
  const fps = info[0].frameRate || String(info[0].fps);
  const dir = await mkdtemp(path.join(tmpdir(), "newt-timeslice-"));
  let partial;
  const ffmpeg = async args => {
    try {
      await run(services.ffmpeg, ["-hide_banner", "-loglevel", "error", "-nostdin", "-xerror", ...args],
        { windowsHide: true, signal, timeout: 1800000 });
    } catch (error) {
      throw Error("TimeSlice media processing failed. " + (error.stderr?.trim().slice(-450) || error.message));
    }
  };
  try {
    const { width,height } = await displaySize(services.ffmpeg, assets[0].filePath, signal);
    const estimated = info.map((v,i) => width*height*(body.mask && i===info.length-1 ? 1 : 3)*(v.num_frames || Math.ceil(v.duration*v.fps) || 1));
    const space = await statfs(dir);
    if (estimated.reduce((a,b)=>a+b,estimated[0]) > space.bavail*space.bsize) throw Error("TimeSlice needs more temporary disk space for these clips.");
    const paths = [], lengths = [];
    let maskPath, maskFrames;
    for (const [i, asset] of assets.entries()) {
      const mask = body.mask && i === assets.length-1;
      const raw = path.join(dir, i+".raw");
      await ffmpeg(["-i", asset.filePath, "-map","0:v:0","-an","-vf",`scale=${width}:${height}:flags=bilinear`,
        "-fps_mode","passthrough","-pix_fmt",mask ? "gray" : "rgb24","-f","rawvideo",raw]);
      const frames = (await stat(raw)).size / (width*height*(mask ? 1 : 3));
      if (!Number.isInteger(frames) || frames < 1) throw Error("TimeSlice received an empty or incomplete clip.");
      if (mask) { maskPath = raw; maskFrames = frames; }
      else { paths.push(raw); lengths.push(frames); }
    }
    const output = path.join(dir, "sliced.raw");
    const frames = await sliceFrames({ settings, paths, lengths, width, height, maskPath, maskFrames, output }, signal);
    const target = await services.createTarget(body);
    if (assets.some(a => !path.relative(a.filePath, target.filePath))) throw Error("Choose an output filename different from the source footage.");
    partial = target.filePath + "." + randomUUID() + ".mp4";
    const audioStart = settings.effect === "Wave" && settings.loop === "trim" ? Math.min(lengths[0]-1, settings.maxOffset)/info[0].fps : 0;
    const audio = settings.output === "Sliced video";
    await ffmpeg(["-f","rawvideo","-pixel_format","rgb24","-video_size",width+"x"+height,"-framerate",fps,"-i",output,
      ...(audio ? ["-ss",String(audioStart),"-i",assets[0].filePath,"-map","0:v:0","-map","1:a:0?","-c:a","aac"] : ["-an"]),
      "-t",String(frames/info[0].fps),"-vf","pad=ceil(iw/2)*2:ceil(ih/2)*2,setsar=1","-c:v","libx264","-pix_fmt","yuv420p",
      "-preset","veryfast","-crf","16","-movflags","+faststart",partial]);
    const video = { ...await services.probeVideoFile(partial), num_frames: frames };
    const bytes = (await stat(partial)).size;
    signal?.throwIfAborted();
    await rename(partial, target.filePath);
    const label = "TimeSlice · " + settings.effect + (audio ? "" : " · " + settings.output);
    const item = { type:"video", url:target.publicPath, localUrl:target.publicPath, fileName:target.fileName, mimeType:"video/mp4", label, video };
    await services.appendHistory({ id:randomUUID(), createdAt:new Date().toISOString(), mediaType:"video", provider:"local",
      modelName:"MoGraph · TimeSlice", mode:settings.effect, endpoint:"local/mograph/timeslice", project:services.projectFromBody(body),
      node:services.nodeFromBody(body), settings:{ ...settings, frames }, localVideo:item.url, outputFileName:item.fileName, outputBytes:bytes, video, text:label });
    return item;
  } finally {
    if (partial) await rm(partial, { force:true });
    await rm(dir, { recursive:true, force:true });
  }
}
