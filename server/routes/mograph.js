import { outputFormat, renderSize, supportedDelivery } from "../../public/mograph/output-format.mjs";
import sharp from "sharp";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { spawn, execFile } from "node:child_process";
import { writeFile, rename, rm, stat } from "node:fs/promises";
import multer from "multer";
import { renderTimeSlice, timeSlicePreview } from "./timeSlice.js";
import { createSingleSubmissionFalClient } from "../fal-single-submission.js";

const runFile = promisify(execFile);
const endpoint = "fal-ai/ltx-2.3-quality/reference-video-to-video";
const model = "LTX 2.3 Quality";
const multipart = multer({ storage: multer.memoryStorage(), limits: {
  files: 2, fileSize: 256 * 1024 * 1024, fields: 32, fieldSize: 16384
} }).fields([{ name: "frames", maxCount: 1 }, { name: "image", maxCount: 1 }]);

function lengthOfTake(value) {
  const n = Number(value);
  if (![73, 121, 169, 241].includes(n)) throw Error("Choose a MoGraph duration.");
  return n;
}

export async function moGraphPrice(key, n, request = fetch, format) {
  if (!key) throw Error("Select a fal credential in NewtNode Settings.");
  const response = await request("https://api.fal.ai/v1/models/pricing?endpoint_id=" + encodeURIComponent(endpoint), {
    headers: { Authorization: "Key " + key }, redirect: "error", signal: AbortSignal.timeout(15000)
  });
  const price = response.ok && (await response.json()).prices?.find(p => p.endpoint_id === endpoint);
  const rate = Number(price?.unit_price);
  if (price?.currency !== "USD" || price.unit !== "megapixels" || !Number.isFinite(rate) || rate <= 0)
    throw Error("Could not confirm fal pricing. No render started.");
  const {width,height} = renderSize(outputFormat(format),true);
  const units = Math.ceil(width * height * lengthOfTake(n) / 1e6);
  return { usd: units * rate, rate, units };
}

function validatePngs(buffer, count, {width,height}) {
  let offset = 0;
  for (let i = 0; i < count; i++) {
    if (!buffer || offset + 33 > buffer.length || buffer.toString("hex", offset, offset + 8) !== "89504e470d0a1a0a"
      || buffer.readUInt32BE(offset + 16) !== width || buffer.readUInt32BE(offset + 20) !== height)
      throw Error(`Expected ${width} × ${height} PNG frames.`);
    offset += 8;
    while (true) {
      if (offset + 12 > buffer.length) throw Error("Incomplete motion frame.");
      const end = buffer.toString("ascii", offset + 4, offset + 8) === "IEND";
      offset += 12 + buffer.readUInt32BE(offset);
      if (end) break;
    }
  }
  if (offset !== buffer.length) throw Error("Incorrect frame count.");
}

async function unpackPhotos(buffer, n, size) {
  const frames = [];
  let offset = 0;
  for (let i = 0; i < n; i++) {
    if (!buffer || offset + 4 > buffer.length) throw Error("Missing photographic frame.");
    const length = buffer.readUInt32BE(offset);
    offset += 4;
    if (!length || offset + length > buffer.length) throw Error("Incomplete photographic frame.");
    const frame = buffer.subarray(offset, offset + length);
    const meta = await sharp(frame).metadata();
    if (meta.format !== "jpeg" || meta.width !== size.width || meta.height !== size.height) throw Error("Unexpected photographic frame dimensions.");
    frames.push(frame);
    offset += length;
  }
  if (offset !== buffer.length) throw Error("Incorrect frame count.");
  return frames;
}

async function encode(ffmpeg, buffer, n, size, still = false, audioPath = "", codec = "png") {
  const photos = codec === "jpeg" ? await unpackPhotos(buffer, n, size) : null;
  if (!photos) validatePngs(buffer, still ? 1 : n, size);
  return new Promise((resolve, reject) => {
    const chunks = [];
    const child = spawn(ffmpeg, ["-loglevel", "error", "-xerror", "-f", "image2pipe", "-framerate", "24",
      "-threads", "2", "-c:v", photos ? "mjpeg" : "png", "-i", "pipe:0",
      ...(audioPath ? ["-i", audioPath, "-map", "0:v:0", "-map", "1:a:0", "-c:a", "copy"] : []),
      ...(still ? ["-vf", "tpad=stop_mode=clone:stop_duration=20"] : []),
      ...(audioPath ? [] : ["-frames:v", String(n)]), "-threads", "3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", still ? "15" : "9",
      // Delay the header for copied AAC so encoder priming doesn't stretch frame zero.
      "-preset", "veryfast", "-movflags", audioPath ? "frag_keyframe+delay_moov+default_base_moof" : "frag_keyframe+empty_moov+default_base_moof",
      "-bf", "0", "-f", "mp4", "pipe:1"
    ], { windowsHide: true, timeout: 300000 });
    child.on("error", reject);
    child.stdout.on("data", chunk => chunks.push(chunk));
    child.stderr.resume();
    child.stdin.on("error", () => {});
    child.on("close", code => code === 0 && chunks.length ? resolve(Buffer.concat(chunks)) : reject(Error("Could not encode the MoGraph video.")));
    if (photos) { for (const frame of photos) child.stdin.write(frame); child.stdin.end(); }
    else child.stdin.end(buffer);
  });
}

// Warp supplies actual image motion. Only the face rig uses a precomputed control map.
export async function moGraphReferences(client, image, guide, still) {
  const upload = (bytes, name, type) => client.storage.upload(new File([bytes], name, { type }));
  const [image_url, guideUrl, stillUrl] = await Promise.all([
    upload(image, "portrait.png", "image/png"),
    upload(guide, "guide.mp4", "video/mp4"),
    still && upload(still, "source.mp4", "video/mp4")
  ]);
  return still ? { image_url, video_url: stillUrl, control_video_url: guideUrl, skip_control_preprocess: true }
    : { image_url, video_url: guideUrl };
}

export function registerMoGraphRoutes(app, services) {
  app.post("/api/mograph/timeslice-preview", async (req, res) => {
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    try { res.json(await timeSlicePreview(req.body, services, controller.signal)); }
    catch (error) { if (!res.destroyed) res.status(400).json({ error:error.message }); }
  });
  app.get("/api/mograph/price", async (req, res) => {
    try {
      await services.refresh();
      res.set("Cache-Control", "no-store").json(await moGraphPrice(services.getKey(), req.query.n, fetch, req.query));
    } catch (error) { res.status(400).json({ error: error.message }); }
  });

  app.post("/api/node/mograph", multipart, async (req, res) => {
    let submitted = false;
    let requestId = "";
    try {
      const { body } = req;
      const mode = body.mode;
      const warp = body.tool === "Warp Director";
      if (mode === "TimeSlice") {
        const controller = new AbortController();
        const stop = () => controller.abort();
        res.once("close", stop);
        try {
          const item = await renderTimeSlice(body, services, controller.signal);
          return res.json({ item });
        } finally { res.off("close", stop); }
      }
      const audioCopy = mode === "Soundtrack";
      const eyeCopy = mode === "OpenEyes";
      const n = audioCopy ? null : lengthOfTake(body.n);
      if (!["Control", "Rig", "Overlay", "fal", "Soundtrack", "OpenEyes"].includes(mode)) throw Error("Unknown MoGraph output.");
      const paid = mode === "fal";
      const format = outputFormat(body);
      let size = renderSize(format, paid);
      const prompt = paid ? String(body.prompt || "").trim() : "";
      if (Array.isArray(body.soundtrackUrl) || (audioCopy && !body.soundtrackUrl)) throw Error("Select one output audio track.");
      // Validate locally before charging for a provider render. Never send audio to fal.
      const audio = body.soundtrackUrl ? await services.resolveAsset(body.soundtrackUrl) : null;
      if (audio && !(await services.probeMedia(audio.filePath)).hasAudio) throw Error("The selected output track has no audio.");
      let eyeSource, keepAudio = false;
      if (eyeCopy) {
        if (audio) throw Error("Open eyes preserves the existing soundtrack.");
        eyeSource = await services.resolveAsset(body.sourceVideoUrl);
        const meta = await services.probeVideoFile(eyeSource.filePath, { countFrames: true });
        if (!supportedDelivery(meta.width,meta.height) || meta.fps !== 24 || meta.num_frames !== n)
          throw Error("Choose a supported Face Director result at 24 fps.");
        size = { width:meta.width, height:meta.height };
        keepAudio = !!(await services.probeMedia(eyeSource.filePath)).hasAudio;
      }
      const soundtrack = keepAudio ? "Original audio" : audio ? String(body.soundtrackName || audio.fileName || "Audio").slice(0, 160) : "";
      const label = (warp ? "Warp · " : "") + (eyeCopy ? "Open eyes" : paid ? model : mode === "Control" ? "Control map" : mode);
      const guide = audioCopy ? null : await encode(services.ffmpeg, req.files?.frames?.[0]?.buffer, n, size, false, keepAudio ? eyeSource.filePath : "", body.frameCodec);
      let target, cost, remoteVideo, source;
      if (audioCopy) {
        source = await services.resolveAsset(body.sourceVideoUrl);
        if (!(await services.probeMedia(source.filePath)).width) throw Error("Select a saved MoGraph video.");
        target = await services.createTarget(body);
        if (source.filePath === target.filePath) throw Error("Choose a different output filename to preserve the original.");
      } else if (paid) {
        const limit = Number(body.approved);
        if (!prompt || (!Number.isFinite(limit) || limit <= 0)) throw Error("A current fal estimate and a prompt are required.");
        await services.refresh();
        const credentials = services.getKey();
        const { usd, rate, units } = await moGraphPrice(credentials, n, fetch, format);
        if (usd > limit) throw Error("The price changed. No render started.");
        const client = createSingleSubmissionFalClient({ credentials, endpoint, model });
        const image = req.files.image?.[0]?.buffer;
        if (warp) validatePngs(image, 1, size);
        const still = warp ? null : await encode(services.ffmpeg, image, n, size, true);
        const references = await moGraphReferences(client, image, guide, still);
        if (res.destroyed) return;
        submitted = true;
        const job = await client.queue.submit(endpoint, { input: {
          ...references, prompt, preserve_original_video: false,
          video_strength: 0.85, seed: 71453, resolution: size, frames_per_second: 24, num_frames: n, generate_audio: false,
          enable_prompt_expansion: false, enable_safety_checker: true, num_inference_steps: 15
        } });
        requestId = job.request_id;
        await client.queue.subscribeToStatus(endpoint, { requestId, pollInterval: 3000, timeout: 1500000 });
        const result = await client.queue.result(endpoint, { requestId });
        remoteVideo = result.data?.video?.url;
        if (!remoteVideo?.startsWith("https://")) throw Error("fal returned no video.");
        target = await services.downloadVideo(req, remoteVideo, "mograph", { extension: ".mp4" });
        const delivered = await services.probeVideoFile(target.filePath);
        if (size.width !== format.width || size.height !== format.height || delivered.width !== format.width || delivered.height !== format.height) {
          const temp = target.filePath + "." + randomUUID() + ".mp4";
          try {
            await runFile(services.ffmpeg, ["-loglevel","error","-i",target.filePath,"-vf",
              `scale=${size.width}:${size.height},crop=${format.width}:${format.height},setsar=1`,
              "-c:v","libx264","-pix_fmt","yuv420p","-crf","15","-preset","veryfast","-an","-movflags","+faststart",temp],
              {windowsHide:true, timeout:180000});
            await rename(temp, target.filePath);
            target.bytes = (await stat(target.filePath)).size;
          } finally { await rm(temp, {force:true}); }
        }
        cost = services.estimateFalVideoUtilityCost({ endpoint, amountUsd: usd, unitRateUsd: rate, units,
          unit: "megapixel", pricingBasis: `${size.width} × ${size.height} frames`, pricingSource: "fal-pricing-api" });
      } else {
        target = await services.createTarget(body);
        if (eyeCopy && target.filePath === eyeSource.filePath) throw Error("Choose a different output filename to preserve the original.");
        await writeFile(target.filePath, guide);
        target.bytes = guide.length;
      }
      if (audio) {
        target.bytes = await services.replaceVideoAudioTrack(source?.filePath || target.filePath, audio.filePath, target.filePath);
      }
      const video = await services.probeVideoFile(target.filePath);
      if (audio || keepAudio) video.hasAudio = true;
      const item = { type: "video", url: target.publicPath, localUrl: target.publicPath, fileName: target.fileName,
        label: soundtrack ? label + " · " + soundtrack : label, mimeType: "video/mp4", video, requestId, soundtrack };
      await services.appendHistory({
        id: requestId || randomUUID(), requestId, createdAt: new Date().toISOString(), mediaType: "video",
        provider: paid ? "fal.ai" : "local", modelName: "MoGraph · " + label, endpoint: paid ? endpoint : "local/mograph",
        mode: warp ? "Warp Director" : "Face Director", prompt, project: services.projectFromBody(body), node: services.nodeFromBody(body),
        settings: { frames: n || video.num_frames, fps: video.fps || 24, width: video.width, height: video.height, soundtrack }, cost, localVideo: item.url, remoteVideo,
        outputFileName: item.fileName, outputBytes: target.bytes, video, text: item.label
      });
      res.json({ item });
    } catch (error) {
      res.status(submitted ? 502 : 400).json({ error: error.message + (submitted ? " Check fal history " + requestId + " before retrying." : "") });
    }
  });
}
