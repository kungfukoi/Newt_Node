export const nanoBanana3ModelName = "Nano Banana 3";
export const nanoBanana3Providers = Object.freeze(["fal", "google", "krea"]);
export const nanoBanana3Resolutions = Object.freeze(["2K", "1K", "4K", "8K"]);
export const nanoBanana3EditorResolutions = Object.freeze(["2K", "1K", "4K"]);
export const nanoBanana3LayerCounts = Object.freeze([3, 4, 5, 6]);
export const nanoBanana3AspectRatios = Object.freeze(["auto", "21:9", "16:9", "3:2", "4:3", "5:4", "1:1", "4:5", "3:4", "2:3", "9:16", "4:1", "1:4", "8:1", "1:8"]);
export const nanoBanana3FalEndpoint = "google/nano-banana-3";
export const nanoBanana3KreaEndpoint = "/generate/image/google/nano-banana-3";
export const nanoBanana3GoogleModel = "gemini-nano-banana-3";
export const nanoBanana3FalPerceptionEndpoint = "google/nano-banana-3/dense-perception";
export const nanoBanana3FalLayersEndpoint = "google/nano-banana-3/layer-decomposition";
export const nanoBanana3KreaLayersEndpoint = "/generate/image/google/nano-banana-3/layers";
export const nanoBanana3MaxReferences = 14;

export const isNanoBanana3Model = value => /^(?:nano banana 3|nbp\s*3)$/i.test(String(value || "").trim());
export const nanoBanana3Ratios = provider => provider === "krea"
  ? nanoBanana3AspectRatios.filter(ratio => ratio !== "8:1") : nanoBanana3AspectRatios;

export function validateNanoBanana3({ provider, prompt, resolution = "2K", aspectRatio = "auto", background = "auto", images = [], mask } = {}) {
  const fail = message => { throw Object.assign(new Error(message), { status: 400 }); };
  if (!nanoBanana3Providers.includes(provider)) fail("Choose Fal, Google, or Krea for Nano Banana 3 in Settings > Model Providers > Image Model.");
  const brief = String(prompt || "").trim();
  const size = String(resolution || "2K").toUpperCase();
  const ratio = String(aspectRatio || "auto").toLowerCase();
  if (brief.length < 3 || brief.length > 50000) fail("Nano Banana 3 needs a prompt between 3 and 50,000 characters.");
  if (!nanoBanana3Resolutions.includes(size)) fail("Choose 1K, 2K, 4K, or 8K for Nano Banana 3.");
  if (!nanoBanana3Ratios(provider).includes(ratio)) fail("Choose a Nano Banana 3 aspect ratio supported by the selected provider.");
  if (!["auto", "transparent", "opaque"].includes(background)) fail("Choose Auto, Transparent, or Opaque for the Nano Banana 3 background.");
  if (images.length > nanoBanana3MaxReferences) fail("Nano Banana 3 accepts up to 14 image references.");
  if (mask && !images.length) fail("A Nano Banana 3 mask requires a source image.");
  return { prompt: brief, resolution: size, aspectRatio: ratio, background };
}

export function buildNanoBanana3UrlRequest({ provider, imageUrls = [], maskUrl = "", ...options }) {
  const { prompt, resolution, aspectRatio, background } = validateNanoBanana3({ ...options, provider, images: imageUrls, mask: maskUrl });
  const fal = provider === "fal";
  return {
    endpoint: fal ? nanoBanana3FalEndpoint + (imageUrls.length ? "/edit" : "") : nanoBanana3KreaEndpoint,
    input: {
      prompt, resolution, background, output_format: "png", thinking_level: "medium",
      ...((fal || aspectRatio !== "auto") && { aspect_ratio: aspectRatio }),
      ...(imageUrls.length && { image_urls: imageUrls }), ...(maskUrl && { mask_url: maskUrl }),
      ...(fal && { num_images: 1, limit_generations: true, enable_web_search: false, enable_image_search: false })
    }
  };
}

export function nanoBanana3LayerOptions({ resolution = "2K", numLayers = 4 } = {}) {
  const count = Number(numLayers);
  if (!nanoBanana3EditorResolutions.includes(resolution) || !nanoBanana3LayerCounts.includes(count)) {
    throw Object.assign(new Error("Choose 1K, 2K, or 4K and 3 to 6 layers for Nano Banana 3."), { status: 400 });
  }
  return { resolution, num_layers: count, thinking_level: "high", output_format: "png" };
}

export function estimateNanoBanana3Cost({ provider, resolution = "2K", endpoint = "" }) {
  const googleRates = { "1K": 0.0336, "2K": 0.0504, "4K": 0.1134, "8K": 0.3402 };
  const output = googleRates[resolution];
  const amountUsd = provider === "google" && output ? output
    : provider === "fal" && output ? Math.round(output * (35.294 / 30) * 10000) / 10000 : null;
  return { amountUsd, endpoint, currency: "USD", estimated: true, unit: "image", units: 1, unitRateUsd: amountUsd, resolution,
    pricingStatus: amountUsd === null ? "unavailable" : "bundled",
    pricingSource: amountUsd === null ? undefined : `${provider}-nano-banana-3-2026-12-09`,
    pricingBasis: amountUsd === null ? "Nano Banana 3 provider charge unavailable." : "Estimated Nano Banana 3 output image tokens. Input and reasoning tokens are additional." };
}
