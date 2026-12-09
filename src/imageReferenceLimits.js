import { isNanoBanana3Model, nanoBanana3MaxReferences, nanoBanana3Providers } from "./nanoBanana3.js";

const imageReferenceLimits = Object.freeze({
  fal: Object.freeze({
    "z-image": 1,
    "seedream-5-pro": 10,
    "nano-banana-2": 14,
    "nano-banana-pro": 14,
    "openai-image-2-6": 16,
    "openai-image-2": 16,
    "ideogram-4-5": 5,
    "flux-3": 10,
    "reve-2-1": 8,
    "krea-2-large": 10
  }),
  atlas: Object.freeze({
    "openai-image-2-6": 16,
    "openai-image-2": 10,
    "nano-banana-2": 14,
    "nano-banana-pro": 10,
    "reve-2-1": 6
  }),
  krea: Object.freeze({
    "ideogram-4-5": 5,
    "nano-banana-2-1": 14,
    "openai-image-2-6": 10,
    "z-image": 1,
    "seedream-5-pro": 10,
    "seedream-5-5": 10,
    "nano-banana-2": 14,
    "nano-banana-pro": 14,
    "openai-image-2": 10,
    "krea-2-large": 10
  })
});

function imageReferenceModelKey(model = "") {
  const normalized = String(model || "").trim().toLowerCase();
  if (/(?:openai|gpt)[ -]image[ -]2\.[56]/.test(normalized)) return "openai-image-2-6";
  if (normalized.includes("openai image 2") || normalized.includes("gpt image 2")) return "openai-image-2";
  // Fal's 2.1 schema declares no maximum reference count; do not inherit 2.0's limit.
  if (normalized === "nano banana 2.1") return "nano-banana-2-1";
  if (normalized.includes("nano banana 2")) return "nano-banana-2";
  if (normalized.includes("nano banana pro")) return "nano-banana-pro";
  if (normalized === "seedream 5.5") return "seedream-5-5";
  if (normalized.includes("seedream 5")) return "seedream-5-pro";
  if (normalized.includes("z-image") || normalized.includes("z image")) return "z-image";
  if (normalized.includes("reve 2.1") || normalized.includes("reve-2.1")) return "reve-2-1";
  if (normalized === "flux 3") return "flux-3";
  if (normalized === "ideogram 4.5") return "ideogram-4-5";
  if (normalized.includes("krea 2 large")) return "krea-2-large";
  return "";
}

export function imageModelReferenceLimit(model, provider = "fal") {
  const modelKey = imageReferenceModelKey(model);
  const normalizedProvider = String(provider || "fal").trim().toLowerCase();
  if (isNanoBanana3Model(model) && nanoBanana3Providers.includes(normalizedProvider)) return nanoBanana3MaxReferences;
  return imageReferenceLimits[normalizedProvider]?.[modelKey] || null;
}

export function imageReferenceProviderLabel(provider = "fal") {
  if (provider === "atlas") return "Atlas Cloud";
  if (provider === "krea") return "Krea";
  if (provider === "google") return "Google";
  return "Fal";
}

export function imageReferenceLimitError({ model, provider = "fal", count = 0 } = {}) {
  const limit = imageModelReferenceLimit(model, provider);
  const normalizedCount = Math.max(0, Number(count) || 0);
  if (!limit || normalizedCount <= limit) return "";
  const excess = normalizedCount - limit;
  return `${model} accepts up to ${limit} reference images through ${imageReferenceProviderLabel(provider)}; ${normalizedCount} were supplied. Disconnect ${excess} reference${excess === 1 ? "" : "s"} and retry. Newt did not submit a truncated generation.`;
}
