import sharp from "sharp";
import {
  buildNanoBanana3UrlRequest, estimateNanoBanana3Cost, nanoBanana3GoogleModel, validateNanoBanana3,
  nanoBanana3FalLayersEndpoint, nanoBanana3KreaLayersEndpoint, nanoBanana3FalPerceptionEndpoint, nanoBanana3ModelName, nanoBanana3Ratios
} from "../src/nanoBanana3.js";

const providerNames = { fal: "fal.ai", krea: "Krea", google: "Google" };
const pngAsset = (buffer, fileName) => ({ buffer, mimeType: "image/png", fileName });

async function maskPair(source, mask) {
  const { width, height } = await sharp(source.buffer).metadata();
  const ratio = width / height;
  if (!(ratio >= 1 / 8 && ratio <= 8)) {
    throw Object.assign(new Error("Nano Banana 3 masked editing requires a source aspect ratio from 1:8 to 8:1."), { status: 400 });
  }
  // Resize provider copies together to the upstream patch budget. The editor
  // still composites against the full-size original.
  const area = width * height;
  const scale = Math.sqrt(Math.max(512 * 512, Math.min(2048 * 2048, area)) / area);
  const dimensions = [Math.round(width * scale), Math.round(height * scale)];
  const base = await sharp(source.buffer).resize(...dimensions).png().toBuffer();
  const binary = sharp(mask).resize(...dimensions, { kernel: "nearest" }).greyscale().threshold(128);
  const { data } = await binary.clone().raw().toBuffer({ resolveWithObject: true });
  if (!data.includes(255)) throw Object.assign(new Error("The selected region is too small for a Nano Banana 3 mask. Enlarge the selection and try again."), { status: 400 });
  return [pngAsset(base, "base.png"), pngAsset(await binary.png().toBuffer(), "mask.png")];
}

export function buildNanoBanana3GoogleRequest({ images, mask, prompt, resolution, aspectRatio, background }) {
  const imagePart = (asset, role) => ({
    type: "image", mime_type: asset.mimeType, data: asset.buffer.toString("base64"),
    ...(role && { annotations: [{ type: "image_metadata", reference_type: role }] })
  });
  const references = images.map((image, index) => imagePart(image, mask && index === 0 ? "base_image" : ""));
  if (mask) references.splice(1, 0, imagePart(mask, "mask"));
  return {
    model: nanoBanana3GoogleModel, store: false, input: [...references, { type: "text", text: prompt }],
    response_format: { type: "image", mime_type: "image/png", image_size: resolution, background,
      ...(aspectRatio !== "auto" && { aspect_ratio: aspectRatio }) },
    generation_config: { thinking_level: "medium" }
  };
}

async function googleInteraction(input, key, fetchImpl) {
  const response = await fetchImpl("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key, "Api-Revision": "2026-05-20" },
    body: JSON.stringify(input), signal: AbortSignal.timeout(900000)
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error?.message || "Google rejected the Nano Banana 3 request."), { status: response.status });
  const parts = (data.steps || []).filter(step => step.type === "model_output").flatMap(step => step.content || []);
  return { id: data.id, parts };
}

function closestLayerRatio(ratio, provider) {
  return nanoBanana3Ratios(provider).filter(value => value !== "auto")
    .map(name => {
      const [width, height] = name.split(":").map(Number);
      return { name, gap: Math.abs(Math.log(ratio / (width / height))) };
    }).reduce((best, candidate) => candidate.gap < best.gap ? candidate : best).name;
}

export async function decomposeNanoBanana3({ provider, image, width, height, prompt, options }, { key, upload, submitLayers, fetchImpl = fetch }) {
  const ratio = width / height;
  const maxRatio = provider === "krea" ? 4 : 8;
  if (!(ratio >= 1 / 8 && ratio <= maxRatio)) {
    throw Object.assign(new Error(`Nano Banana 3 on ${providerNames[provider]} needs a source aspect ratio from 1:8 to ${maxRatio}:1.`), { status: 400 });
  }
  const { resolution, num_layers, thinking_level } = options;
  const directions = String(prompt || "").trim();
  const instruction = [
    `Separate this image into ${num_layers} full-canvas, aligned PNG layers. Return the clean, inpainted background first, then the transparent foreground layers in back-to-front order. Preserve the original position, scale, and framing of every element.`,
    directions
  ].filter(Boolean).join("\n\n");
  const aspectRatio = closestLayerRatio(ratio, provider);
  let endpoint, result;
  if (provider === "google") {
    endpoint = nanoBanana3GoogleModel;
    const payload = buildNanoBanana3GoogleRequest({
      images: [pngAsset(image, "layer-source.png")], prompt: instruction, resolution, aspectRatio, background: "auto"
    });
    payload.generation_config.thinking_level = thinking_level;
    const response = await googleInteraction(payload, key, fetchImpl);
    result = { id: response.id, layers: response.parts.filter(part => part.type === "image").map(part => ({
      buffer: part.data ? Buffer.from(part.data, "base64") : null
    })) };
  } else {
    endpoint = provider === "fal" ? nanoBanana3FalLayersEndpoint : nanoBanana3KreaLayersEndpoint;
    const imageUrl = await upload(pngAsset(image, "layer-source.png"), 0);
    result = await submitLayers(endpoint, {
      image_url: imageUrl, resolution, thinking_level, prompt: provider === "fal" ? directions : instruction,
      ...(provider === "fal" && { num_layers, aspect_ratio: aspectRatio })
    });
  }
  const assets = (Array.isArray(result.layers) ? result.layers : []).map((layer, index) => ({
    url: typeof layer === "string" ? layer : layer?.url, buffer: layer?.buffer,
    label: index === 0 ? "Background" : `Layer ${index}`, layer: { index }
  }));
  const unit = estimateNanoBanana3Cost({ provider, endpoint, resolution });
  const cost = {
    ...unit, units: assets.length,
    amountUsd: unit.amountUsd !== null && assets.length ? Math.round(unit.amountUsd * assets.length * 10000) / 10000 : null
  };
  return { id: result.id, endpoint, assets, cost, provider: providerNames[provider], modelName: nanoBanana3ModelName };
}

export async function segmentNanoBanana3({ provider, image, prompt, target }, { key, upload, submit, fetchImpl = fetch }) {
  const asset = pngAsset(image, "object-selection.png");
  const options = { resolution: "1K", aspectRatio: "1:1", background: "opaque", prompt };
  let endpoint, result;
  if (provider === "google") {
    endpoint = nanoBanana3GoogleModel;
    const payload = buildNanoBanana3GoogleRequest({ ...options, images: [asset] });
    payload.generation_config.thinking_level = "high";
    const response = await googleInteraction(payload, key, fetchImpl);
    const part = response.parts.findLast(part => part.type === "image" && part.data);
    result = { requestId: response.id, imageBuffer: part && Buffer.from(part.data, "base64") };
  } else {
    const imageUrl = await upload(asset, 0);
    if (provider === "fal") {
      endpoint = nanoBanana3FalPerceptionEndpoint;
      result = await submit(endpoint, { image_url: imageUrl, task: "instance_segmentation", target, prompt,
        aspect_ratio: "1:1", resolution: "1K", thinking_level: "high" });
    } else {
      const request = buildNanoBanana3UrlRequest({ ...options, provider, imageUrls: [imageUrl] });
      endpoint = request.endpoint;
      result = await submit(endpoint, { ...request.input, thinking_level: "high" });
    }
  }
  return { ...result, endpoint, provider: providerNames[provider], submittedPrompt: prompt,
    cost: estimateNanoBanana3Cost({ provider, endpoint, resolution: "1K" }) };
}

export async function generateNanoBanana3({ provider, images = [], mask, ...options }, { key, upload, submitFal, submitKrea, fetchImpl = fetch }) {
  const settings = validateNanoBanana3({ ...options, provider, images, mask });
  images = images.map((asset, index) => Buffer.isBuffer(asset) ? pngAsset(asset, `reference-${index + 1}.png`) : asset);
  if (images.some(asset => !asset?.buffer?.length || !asset?.mimeType?.startsWith("image/"))) {
    throw Object.assign(new Error("Nano Banana 3 requires valid image references."), { status: 400 });
  }
  let maskAsset;
  if (mask) {
    const [base, binary] = await maskPair(images[0], mask);
    images[0] = base;
    maskAsset = binary;
  }

  let endpoint, result;
  if (provider === "google") {
    endpoint = nanoBanana3GoogleModel;
    const { id, parts } = await googleInteraction(buildNanoBanana3GoogleRequest({ ...settings, images, mask: maskAsset }), key, fetchImpl);
    const image = parts.find(part => part.type === "image" && part.data);
    result = { requestId: id, imageBuffer: image && Buffer.from(image.data, "base64"), remoteImage: image && { content_type: image.mime_type || "image/png" },
      resultText: parts.filter(part => part.type === "text").map(part => part.text).join("\n") };
  } else {
    const imageUrls = [];
    for (const [index, image] of images.entries()) imageUrls.push(await upload(image, index));
    const maskUrl = maskAsset ? await upload(maskAsset, images.length) : "";
    const request = buildNanoBanana3UrlRequest({ provider, ...settings, imageUrls, maskUrl });
    endpoint = request.endpoint;
    result = await (provider === "fal" ? submitFal : submitKrea)(endpoint, request.input);
  }
  if (!result.imageBuffer?.length && !result.remoteImage?.url) {
    throw Object.assign(new Error("The selected provider returned no Nano Banana 3 image. Check its history before rerunning."), { status: 502 });
  }
  return { ...result, endpoint, provider: providerNames[provider], submittedPrompt: settings.prompt,
    settings: { resolution: settings.resolution, aspectRatio: settings.aspectRatio, background: settings.background, thinkingLevel: "medium",
      imagePromptCount: images.length, maskedEdit: Boolean(maskAsset) },
    cost: estimateNanoBanana3Cost({ provider, endpoint, resolution: settings.resolution }) };
}
