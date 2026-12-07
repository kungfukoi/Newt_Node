import sharp from "sharp";

const atlasAnalysisTotalImageBytes = 1_500_000;
const atlasAnalysisMinimumImageBytes = 24_000;
const atlasAnalysisProfiles = Object.freeze([
  { maximumDimension: 1024, quality: 72 },
  { maximumDimension: 896, quality: 68 },
  { maximumDimension: 768, quality: 64 },
  { maximumDimension: 640, quality: 58 },
  { maximumDimension: 512, quality: 50 },
  { maximumDimension: 384, quality: 42 },
  { maximumDimension: 256, quality: 35 }
]);

export function textVideoAnalysisError(error, model, queuedRequestId) {
  const details = error?.body?.detail;
  if (!Array.isArray(details)) return error;
  const violations = details.filter(detail => detail?.type === "content_policy_violation");
  if (!violations.length) return error;

  const messages = [...new Set(violations.map(detail => detail.msg).filter(message => typeof message === "string" && message.trim()))];
  const categories = [...new Set(violations.flatMap(detail => Array.isArray(detail.categories) ? detail.categories : [])
    .filter(category => typeof category === "string" && category.trim()))];
  const requestId = error.requestId || error.body.request_id || queuedRequestId;
  const message = [
    `Video analysis (${model} via Fal) stopped at the provider’s content check.`,
    ...messages,
    categories.length ? `Reported categories: ${categories.join(", ")}.` : "The provider supplied no moderation category.",
    requestId ? `Fal request ID: ${requestId}` : ""
  ].filter(Boolean).join(" ");
  return Object.assign(new Error(message, { cause: error }), { status: error.status || 422, requestId });
}

export async function buildMediaAnalysisContent({
  inputs = [],
  mediaType = "image",
  prompt = "",
  readLocalAsset,
  optimizeImages = false
} = {}) {
  const content = [{ type: "input_text", text: prompt }];
  const imageCount = mediaType === "image" ? Math.max(1, inputs.length) : 1;
  const maximumImageBytes = Math.max(
    atlasAnalysisMinimumImageBytes,
    Math.floor(atlasAnalysisTotalImageBytes / imageCount)
  );

  for (const item of inputs) {
    if (mediaType !== "image") {
      content.push({ type: "input_text", text: `${item.label || "Video reference"}: ${item.url}` });
      continue;
    }

    const asset = item.asset || await readLocalAsset(item.url);
    if (item.label) content.push({ type: "input_text", text: item.label });
    const prepared = optimizeImages ? await compactAnalysisImage(asset, maximumImageBytes) : asset;
    content.push({
      type: "input_image",
      ...(["low", "high", "auto"].includes(item.detail) ? { detail: item.detail } : {}),
      image_url: `data:${prepared.mimeType || "image/png"};base64,${prepared.buffer.toString("base64")}`
    });
  }

  return content;
}

async function compactAnalysisImage(asset, maximumBytes) {
  const source = sharp(asset.buffer, {
    animated: false,
    failOn: "none",
    limitInputPixels: 100_000_000
  })
    .rotate()
    .flatten({ background: "#ffffff" });

  let buffer = asset.buffer;
  for (const profile of atlasAnalysisProfiles) {
    buffer = await source
      .clone()
      .resize({
        width: profile.maximumDimension,
        height: profile.maximumDimension,
        fit: "inside",
        withoutEnlargement: true
      })
      .jpeg({ quality: profile.quality, mozjpeg: true })
      .toBuffer();
    if (buffer.length <= maximumBytes) break;
  }

  return { ...asset, buffer, mimeType: "image/jpeg" };
}
