import { createHash, randomUUID } from "node:crypto";
import { objectSelectionEndpoints, objectSelectionInput, validateSam2Settings } from "../../src/objectSelection.js";
import { nanoBanana3ModelName, nanoBanana3Providers } from "../../src/nanoBanana3.js";
import { validateBoxNameRegion } from "../image-edit-box-names.js";
import { decodeNanoBanana3Scan, prepareNanoBanana3Scan } from "../nano-banana-3-masks.js";
import { estimateSam31ImageCost } from "../../src/samSegmentation.js";
import { prepareObjectSource, encodeObjectMask, readObjectMask } from "../object-selection.js";
import { objectSourceHash, objectQueryKey } from "../object-selection-cache.js";
import { normalizeImageEditSelectionState } from "../../src/imageEditSelectionState.js";
import { beginGenerationProgress, updateGenerationProgress } from "../generation-progress.js";

export function registerObjectSelectionRoutes(app, { limiter, available, readSource, upload, subscribe, segment, recordHistory, sendError, readMask = readObjectMask, cache, isRestartPending = () => false }) {
  const jobs = new Map();
  const activeJobs = () => [...jobs.values()].filter(job => !job.finished);
  // This route only reads/copies local maps. It never submits provider work.
  app.post("/api/node/image-object-cache", limiter, async (req, res) => {
    try {
      const { sourceUrl, targetUrl, draftScope, draftState, selectionState } = req.body;
      if (typeof sourceUrl !== "string" || (targetUrl !== undefined && typeof targetUrl !== "string")) throw Object.assign(new Error("An image source is required."), { status: 400 });
      if (draftScope !== undefined && (typeof draftScope !== "string" || !draftScope.trim() || draftScope.length > 2048 || selectionState !== undefined) ||
          draftState !== undefined && draftScope === undefined) throw Object.assign(new Error("Invalid image editor draft scope."), { status: 400 });
      const source = await readSource(sourceUrl);
      const hash = objectSourceHash(source.buffer);
      const draftHash = draftScope ? objectSourceHash(JSON.stringify([hash, draftScope])) : hash;
      const stateToSave = draftScope ? draftState : selectionState;
      if (stateToSave !== undefined) {
        if (targetUrl !== undefined || !cache?.saveSelection) throw Object.assign(new Error("Cannot save selections for this image."), { status: 400 });
        let state;
        try { state = normalizeImageEditSelectionState(stateToSave); }
        catch (error) { throw Object.assign(error, { status: 400 }); }
        await cache.saveSelection(draftHash, state);
        return res.json({ saved: true });
      }
      const entries = cache ? await cache.get(hash) : [];
      if (targetUrl !== undefined) {
        const target = await readSource(targetUrl);
        const [before, after] = await Promise.all([prepareObjectSource(source.buffer), prepareObjectSource(target.buffer)]);
        if (before.info.width !== after.info.width || before.info.height !== after.info.height) return res.json({ entries: [], inherited: false, warning: "Image dimensions changed. Rescan objects to align the selection map." });
        if (cache && entries.length) await cache.inherit(objectSourceHash(target.buffer), entries);
        return res.json({ inherited: Boolean(entries.length) });
      }
      const restored = await cache?.getSelection?.(draftHash) || null;
      res.json(draftScope ? { entries, draftState: restored } : { entries, selectionState: restored });
    } catch (error) { sendError(res, error, "Could not restore the object scan."); }
  });
  app.post("/api/node/image-objects", limiter, async (req, res) => {
    try {
      const { sourceUrl, requestId, point, prompt } = req.body;
      if (req.body.rescan !== undefined && typeof req.body.rescan !== "boolean") throw Object.assign(new Error("Invalid rescan option."), { status: 400 });
      const { scanModel, scanProvider, box } = req.body;
      const nano = scanModel === nanoBanana3ModelName;
      if ((scanModel !== undefined || scanProvider !== undefined || box !== undefined) && (!nano || !nanoBanana3Providers.includes(scanProvider) || req.body.sam2 !== undefined)) {
        throw Object.assign(new Error("Choose Fal, Google, or Krea for Nano Banana 3 Object Selection."), { status: 400 });
      }
      if (box !== undefined) {
        if (point !== undefined) throw Object.assign(new Error("Choose a box or a point, not both."), { status: 400 });
        try { req.body.box = validateBoxNameRegion(box); }
        catch (error) { throw Object.assign(error, { status: 400 }); }
      }
      if (req.body.sam31Scan !== undefined) {
        throw Object.assign(new Error("Choose SAM 2 or Nano Banana 3 for full-image scans."), { status: 400 });
      }
      if (!nano && !point && !prompt) {
        try { req.body.sam2 = validateSam2Settings(req.body.sam2); }
        catch (error) { throw Object.assign(error, { status: 400 }); }
      }
      if (typeof sourceUrl !== "string" || !/^[a-z0-9-]{16,80}$/i.test(requestId || "")) throw Object.assign(new Error("An image source and request ID are required."), { status: 400 });
      if (point !== undefined && (!point || ![point.x, point.y].every(n => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1))) throw Object.assign(new Error("Choose a point inside the image."), { status: 400 });
      if (prompt !== undefined && (typeof prompt !== "string" || !prompt.trim() || prompt.length > 300 || point !== undefined)) throw Object.assign(new Error("Describe the selection in 1–300 characters, or choose a point."), { status: 400 });
      const fingerprint = createHash("sha256").update(JSON.stringify(req.body)).digest("hex");
      for (const [id, job] of jobs) if (job.finished && Date.now() - job.finished > 3600000) jobs.delete(id);
      if (!jobs.has(requestId)) {
        if (isRestartPending()) throw Object.assign(new Error("Newt Node is restarting. The selection was not submitted."), { status: 503 });
        if (jobs.size >= 1000) throw Object.assign(new Error("Object Selection is busy. Try again later."), { status: 429 });
        if (activeJobs().length >= 4) throw Object.assign(new Error("Four selections are already running. Wait for one to finish."), { status: 429 });
        const job = { fingerprint };
        const runId = "object-selection:" + requestId;
        beginGenerationProgress({ runId, kind: "image", label: "Object Selection", nodeId: req.body.nodeId, nodeTitle: req.body.nodeTitle });
        updateGenerationProgress(runId, { status: "running", phase: "generating", message: "Selecting objects" });
        job.promise = run(req).then(result => {
          job.result = result;
          updateGenerationProgress(runId, { status: "completed", phase: "complete", percent: 100, message: "Object selection ready" });
          // Keep request tombstones after releasing old maps: never replay paid work.
          const cached = [...jobs.values()].filter(entry => entry.result);
          for (const old of cached.slice(0, Math.max(0, cached.length - 8))) old.result = null;
        }, error => {
          updateGenerationProgress(runId, { status: "failed", phase: "failed", message: "Object selection failed" });
          throw error;
        }).finally(() => { job.finished = Date.now(); });
        jobs.set(requestId, job);
      }
      if (jobs.get(requestId).fingerprint !== fingerprint) throw Object.assign(new Error("This request ID belongs to a different selection."), { status: 409 });
      const job = jobs.get(requestId);
      await job.promise;
      if (!job.result) throw Object.assign(new Error("This selection result has expired. The paid request was not repeated."), { status: 410 });
      res.json(job.result);
    } catch (error) { sendError(res, error, "Object Selection failed."); }
  });

  async function run(req) {
    const { sourceUrl, point, prompt, sam2, box, scanModel, scanProvider } = req.body;
    const source = await readSource(sourceUrl);
    const hash = objectSourceHash(source.buffer);
    const options = scanModel ? { scanModel, scanProvider, ...(point && { point }), ...(prompt && { prompt }), ...(box && { box }) }
      : prompt ? { prompt } : point ? { point } : { sam2 };
    if (cache && !req.body.rescan) {
      const saved = (await cache.get(hash)).find(entry => entry.key === objectQueryKey(options));
      if (saved) return { ...saved.data, cached: true };
    }
    if (!available(scanProvider || "fal")) {
      const message = scanModel ? "Enable the selected Image Model provider’s key in Settings to use Nano Banana 3 Object Selection." : "Enable a Fal key in Settings to use Object Selection.";
      throw Object.assign(new Error(message), { status: 400 });
    }
    const { data, info } = await prepareObjectSource(source.buffer).catch(() => { throw Object.assign(new Error("Use an image up to 24 megapixels."), { status: 400 }); });
    if (scanModel) return runNanoSelection(req, hash, data, info, options);
    const sam3 = Boolean(point || prompt);
    const endpoint = objectSelectionEndpoints[sam3 ? "point" : "auto"];
    const model = sam3 ? "SAM 3.1" : "SAM 2";
    const imageUrl = await upload({ buffer: data, mimeType: "image/png", fileName: "object-selection.png" });
    const result = await subscribe(endpoint, { input: objectSelectionInput({ imageUrl, point, prompt, sam2, width: info.width, height: info.height }), logs: true }, { route: "image-objects", model });
    const remote = (sam3 ? result?.data?.masks : result?.data?.individual_masks) || [];
    // Record completed paid inference even if its masks are empty or cannot be downloaded.
    const cost = sam3 ? estimateSam31ImageCost() : { amountUsd: null, currency: "USD", units: 1, unit: "request", mediaType: "image", endpoint,
      pricingBasis: "SAM 2: awaiting matched Fal billing; no verified fixed rate", pricingSource: "fal-model-page-2026-10-06" };
    let warning = "";
    try {
      await recordHistory({ id: result.requestId || randomUUID(), requestId: result.requestId, createdAt: new Date().toISOString(), mediaType: "image", provider: "fal.ai", modelName: model,
        endpoint, mode: "Image Edit: Object Selection", prompt: prompt || "", project: { id: req.body.projectId || "node-workspace", name: req.body.projectName || "Node workspace" },
        node: { id: req.body.nodeId, title: req.body.nodeTitle || "Image Edit" }, localImage: sourceUrl,
        settings: { sourceUrl, point, ...(!sam3 ? { sam2 } : {}), imageSize: `${info.width}x${info.height}`, maskCount: remote.length }, cost });
    } catch { warning = "Selection completed, but its usage could not be added to History."; }
    try {
      if (!Array.isArray(remote)) throw new Error("Invalid mask response.");
      const masks = [], signal = AbortSignal.timeout(180000); let runCount = 0;
      for (let offset = 0; offset < Math.min(remote.length, 128); offset += 4) {
        signal.throwIfAborted();
        const batch = await Promise.all(remote.slice(offset, Math.min(offset + 4, 128)).map(async (image, index) =>
          encodeObjectMask(await readMask(typeof image === "string" ? image : image.url, signal), info.width, info.height, `${req.body.requestId}:${offset + index}`)));
        for (const mask of batch) {
          runCount += mask.runs.length;
          if (runCount > 2000000) throw new Error("The selection map is too complex. Use manual selection for this image.");
          if (mask.area) masks.push(mask);
        }
      }
      if (remote.length > 128) warning = [warning, "Showing the first 128 objects; click an unhighlighted area to select it with SAM 3.1."].filter(Boolean).join(" ");
      return saveMasks(hash, options, { masks, model, warning, inherited: false });
    } catch (error) { throw Object.assign(new Error(`${model} completed, but its masks could not be loaded. Check History before retrying. ${error.message}`), { status: 502 }); }
  }

  async function runNanoSelection(req, hash, image, info, options) {
    const { sourceUrl, requestId, projectId, projectName, nodeId, nodeTitle } = req.body;
    const prepared = await prepareNanoBanana3Scan(image, info, options);
    const result = await segment({ provider: options.scanProvider, ...prepared });
    let masks = [], maskFailure, warning = "";
    try {
      const buffer = result.imageBuffer || (result.remoteImage?.url && await readMask(result.remoteImage.url, AbortSignal.timeout(180000)));
      if (!buffer?.length) throw new Error("The provider returned no segmentation map.");
      masks = await decodeNanoBanana3Scan(buffer, prepared.frame, requestId, { provider: options.scanProvider });
    } catch (error) { maskFailure = error; }
    try {
      await recordHistory({ id: result.requestId || randomUUID(), requestId: result.requestId, createdAt: new Date().toISOString(), mediaType: "image",
        provider: result.provider, modelName: nanoBanana3ModelName, endpoint: result.endpoint, keyIdentity: result.keyIdentity,
        billing: { requestId: result.requestId, outputCount: 1, resolution: "1K" },
        mode: "Image Edit: Object Selection", prompt: result.submittedPrompt, error: maskFailure?.message,
        project: { id: projectId || "node-workspace", name: projectName || "Node workspace" }, node: { id: nodeId, title: nodeTitle || "Image Edit" },
        localImage: sourceUrl, settings: { sourceUrl, ...options, imageSize: `${info.width}x${info.height}`, maskCount: masks.length, resolution: "1K" }, cost: result.cost });
    } catch { warning = "Selection completed, but its usage could not be added to History."; }
    if (maskFailure) throw Object.assign(new Error(`Nano Banana 3 completed, but its masks could not be loaded. Check History before retrying. ${maskFailure.message}`), { status: 502 });
    return saveMasks(hash, options, { masks, model: nanoBanana3ModelName, provider: result.provider, warning, inherited: false });
  }

  async function saveMasks(hash, options, data) {
    if (cache) {
      try { await cache.put(hash, options, data); }
      catch { data.warning = [data.warning, "Objects are ready, but the scan could not be saved. Keep this editor open to reuse it."].filter(Boolean).join(" "); }
    }
    return data;
  }

  return { hasActiveJobs: () => activeJobs().length > 0 };
}
