import { isMagi2Model, buildMagi2AtlasRequest, estimateMagi2Cost } from "./magi2.js";
import { isKling4Model, buildKling4Request, kling4Endpoints } from "./kling4.js";
import { validateSeedance25Task } from "./seedance25.js";
import { validateSeedanceDraft } from "./seedanceDraft.js";
import { getPricingCatalog } from "./pricingCatalog.js";
import { estimateAtlasImageCost as catalogImageCost, estimateAtlasVideoCost as catalogVideoCost } from "./atlasPricing.js";
import { isOpenAiImage26Model, openAiImage26Variant } from "./openAiImageModels.js";
import { imageModelNames } from "./modelOptions.js";

export const atlasVideoInputPixelLimits = Object.freeze({
  minimum: 407696,
  maximum: 8295044
});

export function atlasVideoInputDimensions(width, height) {
  const sourceWidth = Math.trunc(Number(width));
  const sourceHeight = Math.trunc(Number(height));
  if (!(sourceWidth > 0) || !(sourceHeight > 0)) {
    return { width: 0, height: 0, pixelCount: 0, needsNormalization: false };
  }

  const pixelCount = sourceWidth * sourceHeight;
  const { minimum, maximum } = atlasVideoInputPixelLimits;
  if (pixelCount >= minimum && pixelCount <= maximum) {
    return { width: sourceWidth, height: sourceHeight, pixelCount, needsNormalization: false };
  }

  const targetPixels = pixelCount < minimum ? minimum : maximum;
  const scale = Math.sqrt(targetPixels / pixelCount);
  const roundEven = pixelCount < minimum
    ? (value) => Math.max(2, Math.ceil(value / 2) * 2)
    : (value) => Math.max(2, Math.floor(value / 2) * 2);
  const targetWidth = roundEven(sourceWidth * scale);
  const targetHeight = roundEven(sourceHeight * scale);
  return {
    width: targetWidth,
    height: targetHeight,
    pixelCount: targetWidth * targetHeight,
    needsNormalization: true
  };
}

const imageModels = Object.freeze({
  [imageModelNames.legacyOpenAiImage2]: { id: "openai/gpt-image-2", family: "openai", maxReferences: 10 },
  [imageModelNames.nanoBanana2]: { id: "google/nano-banana-2", family: "nano", maxReferences: 14 },
  [imageModelNames.nanoBananaPro]: { id: "google/nano-banana-pro", family: "nano", maxReferences: 10 },
  [imageModelNames.reve21]: { id: "reve-ai/reve-2.1", family: "reve", maxReferences: 6 }
});

const videoModels = new Map([
  ["seedance 2.0", { id: "bytedance/seedance-2.0", family: "seedance", version: "2.0", limits: [9, 3, 3] }],
  ["seedance 2.5", { id: "bytedance/seedance-2.5", family: "seedance", version: "2.5", limits: [30, 10, 10] }],
  ["minimax h3", { id: "minimax/h3", family: "minimax", limits: [9, 3, 3] }]
]);

export function supportsAtlasImageModel(model) {
  return isOpenAiImage26Model(model) || Object.hasOwn(imageModels, model);
}

export function supportsAtlasVideoModel(model) {
  return isMagi2Model(model) || isKling4Model(model) || videoModels.has(String(model || "").trim().toLowerCase());
}

export function buildAtlasImageRequest({
  model,
  variant = "flare",
  prompt,
  images = [],
  aspectRatio = "16:9",
  resolution = "2K",
  quality = "high",
  background = "auto",
  size,
  maskUrl = ""
} = {}) {
  const isImage26 = isOpenAiImage26Model(model);
  const config = isImage26
    ? { id: `openai/gpt-image-2.6-${openAiImage26Variant(model, variant)}`, family: "openai26", maxReferences: 16 }
    : imageModels[model];
  if (!config) fail(`Atlas Cloud does not support ${model || "this image model"}.`);
  if (!String(prompt || "").trim()) fail(`Atlas Cloud ${model} needs a prompt.`);
  if (!Array.isArray(images) || images.length > config.maxReferences || images.some((url) => !validRemoteUrl(url))) {
    fail(`Atlas Cloud ${model} accepts up to ${config.maxReferences} uploaded image references.`);
  }
  if (maskUrl && (config.family !== "openai26" || !images.length || !validRemoteUrl(maskUrl))) {
    fail("Atlas Cloud edit masks require OpenAI Image 2.6 and a reference image.");
  }

  const route = config.family === "reve" && images.length > 1 ? "remix" : images.length ? "edit" : "text-to-image";
  const request = {
    model: `${config.id}/${route}`,
    prompt: String(prompt).trim(),
    output_format: "png"
  };
  // GPT Image 2.6 has a strict per-model schema and rejects this legacy
  // Atlas envelope option as an extra field, especially on masked edits.
  if (config.family !== "openai26") request.enable_sync_mode = false;
  const normalizedResolution = config.family === "reve"
    ? "4K"
    : normalizedChoice(resolution, ["1K", "2K", "4K"], "2K");
  const ratio = normalizedAspectRatio(aspectRatio, config.family === "openai26");

  if (config.family === "openai" || config.family === "openai26") {
    request.size = size || atlasImageSize(ratio, normalizedResolution);
    request.quality = normalizedChoice(
      quality,
      config.family === "openai26" ? ["auto", "low", "medium", "high", "xhigh", "max"] : ["low", "medium", "high"],
      "high"
    );
    if (config.family === "openai26") {
      request.background = normalizedChoice(background, ["auto", "transparent", "opaque"], "auto");
      request.n = 1;
      if (maskUrl) request.mask = maskUrl;
    }
  } else {
    request.aspect_ratio = ratio;
    request.resolution = normalizedResolution;
    if (config.family === "nano") {
      request.media_resolution = "high";
      if (model === imageModelNames.nanoBanana2) request.thinking_level = "high";
    } else {
      request.remove_background = background === "transparent";
    }
  }

  if (images.length) {
    if (config.family === "reve" && images.length === 1) request.image = images[0];
    else request.images = images;
  }
  return request;
}

export function buildAtlasVideoRequest({
  model,
  prompt,
  startImage = "",
  endImage = "",
  images = [],
  videos = [],
  audios = [],
  aspectRatio,
  duration,
  resolution,
  generateAudio = true,
  seed, seedanceTask = "reference", seedanceDraft, outputFormat
} = {}) {
  if (isMagi2Model(model)) return buildMagi2AtlasRequest({ prompt, startImage, endImage, images, videos, audios, aspectRatio, duration });
  if (isKling4Model(model)) return buildKling4Request({ prompt, duration: typeof duration === "number" ? `${duration} seconds` : duration, resolution, startFrameUrls: startImage ? [startImage] : [], endFrameUrls: endImage ? [endImage] : [], referenceImageUrls: images, referenceVideoUrls: videos, referenceAudioUrls: audios }, "atlas").input;
  const spec = videoModels.get(String(model || "").trim().toLowerCase());
  if (!spec) fail(`Atlas Cloud does not support ${model || "this video model"}.`);
  const draft = validateSeedanceDraft({ model, seedanceDraft, provider: "atlas" });
  const editing = validateSeedance25Task({ model, seedanceTask, provider: "atlas", videos, startFrames: startImage ? [startImage] : [], endFrames: endImage ? [endImage] : [] });
  const refs = { images, videos, audios };
  if (endImage && !startImage) fail("Atlas Cloud End Frame requires a Start Frame.");
  const hasReferences = Object.values(refs).some((items) => items.length);
  if (startImage && hasReferences) fail("Atlas Cloud cannot combine Start/End Frames with reference inputs on this route.");
  Object.entries(refs).forEach(([kind, values], index) => {
    if (!Array.isArray(values) || values.length > spec.limits[index] || values.some((url) => !validRemoteUrl(url))) {
      fail(`Atlas Cloud ${model} accepts up to ${spec.limits[index]} ${kind}.`);
    }
  });
  if ([startImage, endImage].filter(Boolean).some((url) => !validRemoteUrl(url))) fail("Atlas Cloud needs uploaded frame URLs.");
  const route = startImage ? "image-to-video" : hasReferences ? "reference-to-video" : "text-to-video";
  if (!String(prompt || "").trim() && route === "text-to-video") fail(`Atlas Cloud ${model} needs a prompt.`);
  const request = { model: `${spec.id}/${route}` };
  if (String(prompt || "").trim()) request.prompt = String(prompt).trim();

  if (spec.family === "seedance") {
    const is25 = spec.version === "2.5";
    request.duration = editing ? -1 : normalizedDuration(duration, 4, is25 ? 30 : 15, 5, true);
    request.resolution = draft ? "480p" : normalizedSeedanceResolution(resolution, is25);
    if (draft) request.draft = true;
    if (is25 && outputFormat === "mov") request.output_format = "mov";
    request.ratio = editing ? "adaptive" : is25 && startImage ? "adaptive" : normalizedVideoRatio(aspectRatio, startImage ? "adaptive" : "16:9");
    request.generate_audio = generateAudio !== false;
    if (seed !== undefined && seed !== null && seed !== "") {
      if (is25) fail("Atlas Cloud Seedance 2.5 does not document a seed setting.");
      request.seed = normalizedInteger(seed, "seed");
    }
    if (startImage) request.image = startImage;
    if (endImage) request.last_image = endImage;
    if (images.length) request.reference_images = images;
    if (videos.length) request.reference_videos = videos;
    if (audios.length) request.reference_audios = audios;
    if (is25 && hasReferences) request.omni_reference_task_type = editing ? "edit" : "reference";
    return request;
  }

  if (images.length + videos.length + audios.length > 12) fail("Atlas Cloud MiniMax H3 accepts up to 12 references in total.");
  if (audios.length && !images.length && !videos.length) fail("Atlas Cloud MiniMax H3 audio references need an image or video reference.");
  request.resolution = normalizedChoice(resolution, ["768P", "2K"], "2K");
  request.duration = normalizedDuration(duration, 4, 15, 8);
  request.ratio = normalizedVideoRatio(aspectRatio, startImage || hasReferences ? "adaptive" : "16:9");
  request.prompt_expansion = false;
  if (startImage) request.image = startImage;
  if (endImage) request.end_image = endImage;
  if (hasReferences) {
    request.refers = Object.entries(refs).flatMap(([kind, urls]) => urls.map((url) => ({
      url,
      type: kind === "images" ? "image" : kind === "videos" ? "video" : "audio"
    })));
  }
  return request;
}

export function estimateAtlasImageCost({ model, resolution, referenceCount = 0, endpoint = "" } = {}) {
  const pricingEndpoint = endpoint || (imageModels[model] ? imageModels[model].id + (referenceCount ? "/edit" : "/text-to-image") : "");
  if(getPricingCatalog().entries?.["atlas:"+pricingEndpoint]) return catalogImageCost({model:pricingEndpoint,resolution,referenceCount});
  const rates = model === imageModelNames.nanoBanana2
    ? { "1K": 0.08, "2K": 0.12, "4K": 0.16 }
    : model === imageModelNames.nanoBananaPro
      ? { "1K": 0.14, "2K": 0.14, "4K": 0.24 }
      : null;
  const amountUsd = rates?.[normalizedChoice(resolution, ["1K", "2K", "4K"], "2K")] ?? null;
  return {
    amountUsd,
    currency: "USD",
    units: 1,
    unit: "image",
    mediaType: "image",
    pricingBasis: amountUsd == null
      ? "Atlas Cloud route uses provider runtime pricing; no fixed local estimate is available"
      : "Atlas Cloud published standard per-image price",
    pricingSource: "https://api.atlascloud.ai/api/v1/pricing/models",
    endpoint,
    referenceCount
  };
}

export function estimateAtlasVideoCost({ model, duration, resolution, referenceImageCount = 0, hasVideoReference = false, endpoint = "" } = {}) {
  if (isMagi2Model(model)) return estimateMagi2Cost(duration, endpoint);
  const pricingEndpoint = endpoint || (isKling4Model(model) ? kling4Endpoints.atlas : "") || (videoModels.get(String(model).toLowerCase())?.id + (referenceImageCount ? "/reference-to-video" : "/text-to-video"));
  if(pricingEndpoint === "bytedance/seedance-2.0/reference-to-video" || pricingEndpoint?.startsWith("bytedance/seedance-2.5/") || getPricingCatalog().entries?.["atlas:"+pricingEndpoint]) return catalogVideoCost({model:pricingEndpoint,duration,resolution,referenceImageCount,hasVideoReference});
  const seconds = normalizedDuration(duration, isKling4Model(model) ? 3 : 4, 30, 5, true);
  const normalizedResolution = String(resolution || "").toUpperCase();
  let amountUsd = null;
  if (!hasVideoReference && model === "MiniMax H3" && seconds > 0 && ["768P", "2K"].includes(normalizedResolution)) {
    const rate = normalizedResolution === "2K" ? 0.13 : 0.08;
    amountUsd = seconds * rate + Math.max(0, referenceImageCount - 5) * 0.04;
  }
  return {
    amountUsd,
    currency: "USD",
    units: seconds > 0 ? seconds : null,
    unit: "second",
    mediaType: "video",
    pricingBasis: amountUsd == null
      ? "Atlas Cloud route uses provider runtime pricing; no fixed local estimate is available"
      : "Atlas Cloud published standard duration and reference estimate",
    pricingSource: "https://api.atlascloud.ai/api/v1/pricing/models",
    endpoint
  };
}

function atlasImageSize(ratio, resolution) {
  const presets = {
    "1K": { "21:9": "1344x576", "16:9": "1280x720", "1:1": "1024x1024", "9:16": "720x1280" },
    "2K": { "21:9": "2048x880", "16:9": "2048x1152", "1:1": "2048x2048", "9:16": "1152x2048" },
    "4K": { "21:9": "3840x1648", "16:9": "3840x2160", "1:1": "2880x2880", "9:16": "2160x3840" }
  };
  return presets[resolution]?.[ratio] || presets[resolution]?.["16:9"] || presets["2K"]["16:9"];
}

function normalizedAspectRatio(value, allowAuto = false) {
  const normalized = String(value || "16:9").replace(/\s+\((?:Landscape|Portrait)\)$/i, "");
  if (allowAuto && /^auto$/i.test(normalized)) return "auto";
  return /^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/.test(normalized) ? normalized : "16:9";
}

function normalizedVideoRatio(value, fallback) {
  const normalized = String(value || fallback).replace(/\s+\((?:Landscape|Portrait)\)$/i, "");
  return /^auto$/i.test(normalized) ? "adaptive" : normalized;
}

function normalizedSeedanceResolution(value, is25) {
  const choices = is25
    ? ["480p", "720p", "720p-sr", "720p-esr", "1080p", "4k", "1080p-sr", "1080p-esr", "1080p-esr & 60fps", "1440p-sr", "1440p-esr", "4k-esr"]
    : ["480p", "720p", "720p-SR", "1080p", "1080p-SR", "1440p-SR", "4k"];
  return normalizedChoice(value, choices, "720p");
}

function normalizedChoice(value, choices, fallback) {
  const requested = String(value ?? "").trim().toLowerCase();
  return choices.find((choice) => choice.toLowerCase() === requested) || fallback;
}

function normalizedDuration(value, minimum, maximum, fallback, allowAuto = false) {
  if (allowAuto && /^auto$/i.test(String(value || "").trim())) return -1;
  const parsed = Number(String(value ?? "").match(/-?\d+/)?.[0]);
  return Number.isInteger(parsed) && parsed >= minimum && parsed <= maximum ? parsed : fallback;
}

function normalizedInteger(value, field) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) fail(`Atlas Cloud ${field} must be an integer.`);
  return parsed;
}

function validRemoteUrl(value) {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function fail(message) {
  throw Object.assign(new Error(message), { status: 400 });
}
