import { isNanoBanana3Model, nanoBanana3KreaEndpoint, buildNanoBanana3UrlRequest } from "./nanoBanana3.js";
import { isNanoBanana21Model, nanoBanana21KreaEndpoint, nanoBanana21KreaPrices, buildNanoBanana21KreaInput } from "./nanoBanana21.js";
import { applyPricingQuote } from "./pricingCatalog.js";
import { isOpenAiImage26Model, normalizeOpenAiImage26Model, openAiImage26Variant } from "./openAiImageModels.js";
import { imageModelNames } from "./modelOptions.js";
export const kreaApiBaseUrl = "https://api.krea.ai";

export const kreaEndpoints = Object.freeze({
  image: Object.freeze({
    "Ideogram 4.5": "/generate/image/ideogram/ideogram-4.5",
    "Z-Image": "/generate/image/z-image/z-image",
    "Seedream 5.0 Pro": "/generate/image/bytedance/seedream-5-pro",
    [imageModelNames.seedream55]: "/generate/image/bytedance/seedream-5-5",
    "Nano Banana 2": "/generate/image/google/nano-banana-2",
    "Nano Banana 3": nanoBanana3KreaEndpoint,
    "Nano Banana 2.1": nanoBanana21KreaEndpoint,
    "Nano Banana Pro": "/generate/image/google/nano-banana-pro",
    "OpenAI Image 2.6 Flare": "/generate/image/openai/gpt-image-2.6-flare",
    "OpenAI Image 2.6 Sunburst": "/generate/image/openai/gpt-image-2.6-sunburst",
    "OpenAI Image 2": "/generate/image/openai/gpt-image-2",
    "Krea 2 Large": "/generate/image/krea/krea-2/large"
  }),
  video: Object.freeze({
    "FLUX 3 Max": "/generate/video/black-forest-labs/flux-3-max",
    "Seedance 2.0": "/generate/video/bytedance/seedance-2",
    "Seedance 2.5": "/generate/video/bytedance/seedance-2-5",
    "MiniMax H3": "/generate/video/minimax/hailuo-3",
    "Kling O3 Pro": "/generate/video/kling/kling-3.0",
    "Kling O3 4K": "/generate/video/kling/kling-3.0",
    "Gemini Omni Flash": "/generate/video/google/gemini-omni-flash"
  }),
  model3d: Object.freeze({
    "Rodin 2.5": "/generate/3d/hyper3d/rodin-2.5",
    "Hunyuan 3D 3.1 Pro": "/generate/3d/tencent/hunyuan3d-3.1-pro"
  }),
  videoEnhance: Object.freeze({
    "Topaz Video Upscale": "/generate/enhance/topaz/video-upscale",
    "Flux Video Upscale": "/generate/enhance/black-forest-labs/flux-video-upscale",
    "Topaz SDR to HDR": "/generate/enhance/topaz/hyperion"
  })
});

const kreaImagePrices = Object.freeze({
  "Z-Image": Object.freeze({ "1K": 0.003 }),
  "Nano Banana 2": Object.freeze({ "1K": 0.08, "2K": 0.12, "4K": 0.16 }),
  "Nano Banana 2.1": nanoBanana21KreaPrices,
  "Nano Banana Pro": Object.freeze({ "1K": 0.15, "2K": 0.15, "4K": 0.3 }),
  "Krea 2 Large": Object.freeze({ "1K": 0.06 })
});

export function resolveFalKreaProvider({ falKey, kreaKey } = {}) {
  if (String(falKey || "").trim()) return "fal";
  if (String(kreaKey || "").trim()) return "krea";
  return "";
}

export function kreaEndpointForModel(kind, modelName) {
  return kreaEndpoints[kind]?.[kind === "image" ? normalizeOpenAiImage26Model(modelName) : modelName] || "";
}

export function supportsKreaModel(kind, modelName) {
  return Boolean(kreaEndpointForModel(kind, modelName));
}

export function normalizeKreaUploadedAssetUrl(value) {
  const original = String(value || "").trim();
  if (!original) return "";

  try {
    const proxyUrl = new URL(original);
    const isKreaImageProxy = proxyUrl.hostname === "krea.ai" || proxyUrl.hostname === "www.krea.ai";
    if (!isKreaImageProxy || proxyUrl.pathname !== "/api/img") return original;

    const source = new URL(proxyUrl.searchParams.get("i") || "");
    if (source.protocol === "https:" && source.hostname === "app-uploads.krea.ai") {
      return source.toString();
    }
  } catch {
    return original;
  }

  return original;
}

export function buildKreaImageInput({
  modelName,
  prompt,
  referenceUrls = [],
  aspectRatio = "16:9",
  resolution = "2K",
  quality = "high",
  creativity = "raw",
  background = "auto"
} = {}) {
  if (isNanoBanana3Model(modelName)) return buildNanoBanana3UrlRequest({ provider: "krea", prompt, imageUrls: referenceUrls, aspectRatio, resolution, background }).input;
  if (isNanoBanana21Model(modelName)) return buildNanoBanana21KreaInput({ prompt, images: referenceUrls, aspectRatio, resolution, background });
  const normalizedResolution = normalizeKreaImageResolution(modelName, resolution);
  const normalizedAspectRatio = normalizeKreaImageAspectRatio(modelName, aspectRatio);
  const refs = referenceUrls.filter(Boolean);
  const input = { prompt: String(prompt || "").trim() };

  if (modelName === "Ideogram 4.5") {
    if (refs.length > 5) throw Object.assign(new Error("Krea Ideogram 4.5 supports at most five reference images."), { status: 400 });
    return { ...input, quality: "high", image_urls: refs, aspect_ratio: normalizedAspectRatio, resolution: "2K" };
  }

  if (isOpenAiImage26Model(modelName)) {
    if (refs.length > 10) throw Object.assign(new Error("Krea Image 2.6 supports at most 10 references."), { status: 400 });
    if (!["16:9", "2:1", "3:2", "4:3", "1:1", "3:4", "2:3", "1:2", "9:16"].includes(aspectRatio)) throw Object.assign(new Error("Choose a supported Krea Image 2.6 aspect ratio."), { status: 400 });
    if (openAiImage26Variant(modelName) === "sunburst" && background !== "auto") throw Object.assign(new Error("Krea Sunburst does not support background controls. Choose Auto or use Fal/Atlas."), { status: 400 });
    return { ...input, quality: normalizeChoice(quality, ["low", "medium", "high", "xhigh", "max"], "high"), image_urls: refs,
      aspect_ratio: aspectRatio, resolution: normalizedResolution,
      ...(openAiImage26Variant(modelName) === "flare" ? { background } : {}) };
  }
  if (modelName === "OpenAI Image 2") {
    return compact({
      ...input,
      quality: normalizeChoice(quality, ["low", "medium", "high", "auto"], "high"),
      image_urls: refs.slice(0, 10),
      aspect_ratio: normalizedAspectRatio,
      resolution: normalizedResolution
    });
  }

  if (modelName === "Nano Banana 2" || modelName === "Nano Banana Pro") {
    return compact({
      ...input,
      image_urls: refs.slice(0, 14),
      aspect_ratio: normalizedAspectRatio,
      resolution: normalizedResolution
    });
  }

  if (modelName === imageModelNames.seedream55) {
    if (refs.length > 10) throw Object.assign(new Error("Krea Seedream 5.5 supports at most 10 reference images."), { status: 400 });
    const dimensions = dimensionsForAspectRatio(normalizedAspectRatio, normalizedResolution === "1K" ? 1024 : 2048, 8);
    return compact({
      ...input,
      ...dimensions,
      style_images: refs.map((url) => ({ url, strength: 1 })),
      background: normalizeChoice(background, ["auto", "opaque", "transparent"], "auto")
    });
  }

  if (modelName === "Seedream 5.0 Pro") {
    const dimensions = dimensionsForAspectRatio(normalizedAspectRatio, normalizedResolution === "2K" ? 2048 : 1536);
    return compact({
      ...input,
      width: dimensions.width,
      height: dimensions.height,
      style_images: refs.slice(0, 10).map((url) => ({ url, strength: 1 }))
    });
  }

  if (modelName === "Krea 2 Large") {
    return compact({
      ...input,
      image_style_references: refs.slice(0, 10).map((url) => ({ url, strength: 0.7 })),
      aspect_ratio: normalizedAspectRatio,
      resolution: "1K",
      creativity: normalizeChoice(creativity, ["raw", "low", "medium", "high"], "raw")
    });
  }

  if (modelName === "Z-Image") {
    return compact({
      ...input,
      aspect_ratio: normalizedAspectRatio,
      resolution: "1K",
      image_url: refs[0] || undefined
    });
  }

  return compact({
    ...input,
    image_urls: refs,
    aspect_ratio: normalizedAspectRatio,
    resolution: normalizedResolution
  });
}

export function normalizeKreaImageResolution(modelName, value) {
  if (modelName === "Ideogram 4.5") return "2K";
  const requested = String(value || "2K").toUpperCase();
  if (modelName === "Z-Image" || modelName === "Krea 2 Large") return "1K";
  if (modelName === "Seedream 5.0 Pro") return requested === "1K" ? "1.5K" : "2K";
  if (modelName === imageModelNames.seedream55) return normalizeChoice(requested, ["1K", "2K"], "2K");
  return normalizeChoice(requested, ["1K", "2K", "4K"], "2K");
}

export function normalizeKreaImageAspectRatio(modelName, value) {
  const ratio = String(value || "16:9").match(/\d+(?:\.\d+)?:\d+(?:\.\d+)?/)?.[0] || "16:9";
  const options =
    modelName === "Ideogram 4.5"
      ? ["1:1", "4:3", "3:2", "16:9", "2.4:1", "4:5", "2:3", "9:16"]
      : modelName === "Z-Image"
      ? ["1:1", "4:3", "2:3", "16:9", "9:16"]
      : modelName === "Krea 2 Large"
        ? ["1:1", "4:3", "3:2", "16:9", "2.35:1", "4:5", "2:3", "9:16"]
        : (modelName === "OpenAI Image 2" || isOpenAiImage26Model(modelName))
          ? ["16:9", "2:1", "3:2", "4:3", "1:1", "3:4", "2:3", "1:2", "9:16"]
          : ["21:9", "16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "4:5", "5:4"];
  return closestRatio(ratio, options);
}

export function estimateKreaImageCost({ modelName, resolution, referenceCount = 0 } = {}) {
  const normalizedResolution = normalizeKreaImageResolution(modelName, resolution);
  let amountUsd = kreaImagePrices[modelName]?.[normalizedResolution] ?? null;

  if (modelName === "Seedream 5.0 Pro") {
    const base = normalizedResolution === "2K" ? 0.0945 : 0.0473;
    amountUsd = base + Math.max(0, Number(referenceCount) - 1) * 0.00315;
  } else if (modelName === "Krea 2 Large" && referenceCount > 0) {
    amountUsd = 0.065;
  }

  const cost = {
    amountUsd: amountUsd == null ? null : roundCurrency(amountUsd),
    currency: "USD",
    unit: "image",
    units: 1,
    mediaType: "image",
    resolution: normalizedResolution,
    pricingBasis: amountUsd == null
      ? `${modelName} generation through Krea; current public API documentation does not list a fixed local estimate`
      : `${modelName} Krea API fixed-price estimate`,
    pricingSource: "krea-api-docs-2026-07-30"
  };
  const dimensions = modelName === "Seedream 5.0 Pro"
    ? { resolutionTier: normalizedResolution.toLowerCase(), referenceImageCount: Math.min(referenceCount, 10) }
    : { resolution: normalizedResolution };
  return applyPricingQuote(cost, "krea", kreaEndpointForModel("image", modelName), dimensions);
}

export function estimateKreaKlingCost({ durationSeconds, generateAudio, mode }) {
  const normalizedMode = mode === "4k" ? "4k" : mode === "pro" ? "pro" : "std";
  const rate =
    normalizedMode === "4k"
      ? 0.441
      : normalizedMode === "pro"
        ? generateAudio ? 0.3528 : 0.2352
        : generateAudio ? 0.2646 : 0.1764;
  const seconds = Math.max(3, Math.min(15, Number(durationSeconds) || 5));
  const cost = {
    amountUsd: roundCurrency(rate * seconds),
    currency: "USD",
    unitRateUsd: rate,
    units: seconds,
    unit: "second",
    mediaType: "video",
    durationSeconds: seconds,
    pricingBasis: `Krea Kling 3.0 ${normalizedMode} per-second estimate${generateAudio ? " with audio" : ""}`,
    pricingSource: "krea-api-docs-2026-07-30"
  };
  return applyPricingQuote(cost, "krea", "/generate/video/kling/kling-3.0", {mode:normalizedMode,generateAudio:Boolean(generateAudio),duration:seconds});
}

export function buildKreaMiniMaxH3Input({
  prompt,
  startImage,
  endImage,
  referenceImages = [],
  referenceVideos = [],
  referenceAudios = [],
  aspectRatio = "16:9",
  duration = 5
} = {}) {
  const seconds = Math.min(15, Math.max(5, Math.round(Number(String(duration || "").match(/\d+/)?.[0]) || 5)));
  return compact({
    prompt: String(prompt || "").trim(),
    start_image: startImage || undefined,
    end_image: endImage || undefined,
    aspect_ratio: normalizeKreaMiniMaxH3AspectRatio(aspectRatio),
    reference_images: referenceImages.filter(Boolean),
    reference_videos: referenceVideos.filter(Boolean),
    reference_audios: referenceAudios.filter(Boolean),
    duration: seconds
  });
}

export function normalizeKreaMiniMaxH3AspectRatio(value) {
  const normalized = String(value || "16:9").trim().toLowerCase();
  return ["adaptive", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"].includes(normalized)
    ? normalized
    : "16:9";
}

export function estimateKreaMiniMaxH3Cost({ durationSeconds, referenceImageCount = 0 } = {}) {
  const seconds = Math.min(15, Math.max(5, Math.round(Number(String(durationSeconds || "").match(/\d+/)?.[0]) || 5)));
  const additionalReferenceImages = Math.max(0, Math.min(9, Number(referenceImageCount) || 0) - 5);
  const unitRateUsd = 0.1365;
  const referenceImageCostUsd = additionalReferenceImages * 0.042;
  const cost = {
    amountUsd: roundCurrency(seconds * unitRateUsd + referenceImageCostUsd),
    currency: "USD",
    unitRateUsd,
    units: seconds,
    unit: "second",
    mediaType: "video",
    durationSeconds: seconds,
    additionalReferenceImages,
    referenceImageCostUsd: roundCurrency(referenceImageCostUsd),
    pricingBasis: "Krea MiniMax H3 output seconds plus reference images beyond the first five",
    pricingSource: "krea-openapi-2026-08-30"
  };
  return applyPricingQuote(cost, "krea", "/generate/video/minimax/hailuo-3", {billableSeconds:seconds,referenceImageCount:Math.max(0,Math.min(9,Number(referenceImageCount)||0))});
}

export function extractKreaJobResultUrls(job) {
  const urls = job?.result?.urls;
  if (typeof urls === "string" && urls.trim()) return [urls.trim()];
  if (Array.isArray(urls)) {
    return urls
      .map((item) => typeof item === "string" ? item : item?.url)
      .map((url) => String(url || "").trim())
      .filter(Boolean);
  }
  if (urls && typeof urls === "object") {
    return Object.values(urls)
      .map((item) => typeof item === "string" ? item : item?.url)
      .map((url) => String(url || "").trim())
      .filter(Boolean);
  }
  return [];
}

export function extractKreaJobResultUrl(job) {
  const urls = job?.result?.urls;
  if (Array.isArray(urls)) {
    const model = urls.find((item) => item?.type === "model" && item?.url);
    if (model?.url) return model.url;
  }
  return extractKreaJobResultUrls(job)[0] || "";
}

function compact(value) {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined && (!Array.isArray(item) || item.length)));
}

function normalizeChoice(value, options, fallback) {
  const normalized = String(value || "").toLowerCase();
  return options.find((option) => option.toLowerCase() === normalized) || fallback;
}

function dimensionsForAspectRatio(value, longEdge, minimumEdge = 512) {
  const [left, right] = String(value || "1:1").split(":").map(Number);
  const ratio = left > 0 && right > 0 ? left / right : 1;
  const width = ratio >= 1 ? longEdge : longEdge * ratio;
  const height = ratio >= 1 ? longEdge / ratio : longEdge;
  return {
    width: Math.max(minimumEdge, Math.round(width / 8) * 8),
    height: Math.max(minimumEdge, Math.round(height / 8) * 8)
  };
}

function ratioNumber(value) {
  const [left, right] = String(value || "1:1").split(":").map(Number);
  return left > 0 && right > 0 ? left / right : 1;
}

function closestRatio(value, options) {
  const target = ratioNumber(value);
  return options.reduce((best, option) => {
    return Math.abs(ratioNumber(option) - target) < Math.abs(ratioNumber(best) - target) ? option : best;
  }, options[0]);
}

function roundCurrency(value) {
  return Math.round((Number(value) + Number.EPSILON) * 1000000) / 1000000;
}
