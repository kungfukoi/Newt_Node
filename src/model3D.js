import { model3DNames, model3DOptions } from "./modelOptions.js";

export const rodin25FalEndpoint = "fal-ai/hyper3d/rodin/v2.5";
export const rodin25MaxInputImages = 5;
export const tripoH35ViewOrder = Object.freeze(["front", "left", "back", "right"]);
export const tripoH35GeometryQualities = Object.freeze(["standard", "detailed"]);
export const tripoH35TextureQualities = Object.freeze(["standard", "detailed", "extreme"]);
export const tripoH35PromptLimit = 1024;
const tripoH35Modes = { "text-to-3d": "Text to 3D", "image-to-3d": "Image to 3D", "multiview-to-3d": "Multiview to 3D" };

export const model3DViewOrder = ["front", "back", "left", "right", "top", "bottom", "leftFront", "rightFront"];

export const rodin25MeshOptions = [
  { faceCount: 20000, value: "20K Triangle", label: "20K triangles" },
  { faceCount: 50000, value: "50K Triangle", label: "50K triangles" },
  { faceCount: 150000, value: "150K Triangle", label: "150K triangles" },
  { faceCount: 500000, value: "500K Triangle", label: "500K triangles" },
  { faceCount: 1000000, value: "1M Triangle", label: "1M triangles" },
  { faceCount: 2000000, value: "2M Triangle", label: "2M triangles" }
];

export function normalizeModel3DModel(value) {
  const normalized = String(value || "").trim();
  return model3DOptions.includes(normalized) ? normalized : model3DNames.hunyuanPro;
}

export function isRodin25Model(value) {
  return normalizeModel3DModel(value) === model3DNames.rodin25;
}

export function isTripoH35Model(value) {
  return normalizeModel3DModel(value) === model3DNames.tripoH35;
}

export function tripoH35Settings({ geometryQuality, textureQuality } = {}) {
  return {
    geometryQuality: tripoH35GeometryQualities.includes(geometryQuality) ? geometryQuality : "standard",
    textureQuality: tripoH35TextureQualities.includes(textureQuality) ? textureQuality : "standard"
  };
}

export function tripoH35MaxFaces(geometryQuality) {
  return geometryQuality === "detailed" ? 5000000 : 2000000;
}

export function tripoH35InputError(imageViews = {}, prompt = "") {
  const connected = Object.keys(imageViews).filter(view => imageViews[view]);
  if (!connected.length) {
    if (!String(prompt).trim()) return "Enter a Tripo prompt or connect a Front image.";
    if ([...String(prompt).trim()].length > tripoH35PromptLimit) return "Keep the Tripo prompt to 1,024 characters.";
    return "";
  }
  if (!imageViews.front) return "Connect a Front image for Tripo.";
  if (connected.some(view => !tripoH35ViewOrder.includes(view))) {
    return "Tripo accepts Front, Left, Back, and Right views. Disconnect the other views.";
  }
  if (tripoH35ViewOrder.slice(0, connected.length).some(view => !imageViews[view])) {
    return "Connect Tripo views in order: Front, Left, Back, then Right. Fill any missing view before running.";
  }
  return "";
}

export function buildTripoH35FalRequest({ imageViews = {}, prompt = "", generateType, enablePbr, faceCount, ...qualities } = {}) {
  const error = tripoH35InputError(imageViews, prompt);
  if (error) throw Object.assign(new Error(error), { status: 400, statusCode: 400 });
  const orderedImages = tripoH35ViewOrder.map(view => imageViews[view]).filter(Boolean);
  const suffix = orderedImages.length > 1 ? "multiview-to-3d" : orderedImages.length ? "image-to-3d" : "text-to-3d";
  const texture = normalizeModel3DGenerateType(generateType) !== "Geometry";
  const { geometryQuality, textureQuality } = tripoH35Settings(qualities);
  return {
    endpoint: `tripo3d/h3.5/${suffix}`,
    mode: tripoH35Modes[suffix],
    input: {
      ...(suffix === "text-to-3d" ? { prompt: String(prompt).trim() }
        : suffix === "image-to-3d" ? { image_url: orderedImages[0] } : { image_urls: orderedImages }),
      texture,
      pbr: texture && Boolean(enablePbr),
      geometry_quality: geometryQuality,
      ...(texture && { texture_quality: textureQuality }),
      face_limit: model3DFaceCount(faceCount, model3DNames.tripoH35, geometryQuality)
    }
  };
}

export function estimateTripoH35Cost({ endpoint, input }) {
  const textureRates = { standard: 0.4, detailed: 0.5, extreme: 0.6 };
  const textureRate = input.texture ? textureRates[input.texture_quality] : 0.3;
  const amountUsd = Math.round((textureRate + (input.geometry_quality === "detailed" ? 0.15 : 0)) * 100) / 100;
  return {
    amountUsd, currency: "USD", estimated: true, mediaType: "model3d", pricingStatus: "bundled",
    unitRateUsd: amountUsd, units: 1, unit: "3D generation", endpoint,
    pricingBasis: "Fal Tripo H3.5 published per-generation rate by geometry and texture quality",
    pricingSource: "fal-model-page-2026-12-08"
  };
}

export function normalizeModel3DGenerateType(value) {
  return value === "Geometry" ? "Geometry" : "Normal";
}

export function model3DFaceCount(value, model = model3DNames.hunyuanPro, geometryQuality) {
  const number = Math.round(Number(value));
  const fallback = 500000;
  if (isRodin25Model(model)) {
    return nearestRodin25MeshOption(Number.isFinite(number) ? number : fallback).faceCount;
  }
  if (!Number.isFinite(number)) return fallback;
  if (isTripoH35Model(model)) return Math.min(tripoH35MaxFaces(geometryQuality), Math.max(1000, number));
  return Math.min(1500000, Math.max(40000, number));
}

export function rodin25QualityMeshOption(value) {
  return nearestRodin25MeshOption(Number(value)).value;
}

export function buildRodin25FalInput({ imageUrls, generateType, enablePbr, faceCount }) {
  const normalizedGenerateType = normalizeModel3DGenerateType(generateType);
  return {
    image_urls: imageUrls,
    tier: "Gen-2.5-High",
    geometry_file_format: "glb",
    material: normalizedGenerateType === "Geometry" ? "None" : enablePbr ? "PBR" : "Shaded",
    quality_mesh_option: rodin25QualityMeshOption(faceCount),
    preview_render: true
  };
}

function nearestRodin25MeshOption(value) {
  const target = Number.isFinite(value) ? value : 500000;
  return rodin25MeshOptions.reduce((nearest, option) => (
    Math.abs(option.faceCount - target) < Math.abs(nearest.faceCount - target) ? option : nearest
  ), rodin25MeshOptions[0]);
}
