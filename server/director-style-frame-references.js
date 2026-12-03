import path from "node:path";
import sharp from "sharp";
import { buildDirectorStyleFrameLightingGuide } from "./director-style-frame-palette-guide.js";

export async function prepareDirectorStyleFrameReferences(urls, sceneSlots, readLocalAsset, { lightingSlots = [], paletteUrls = [] } = {}) {
  if (!Array.isArray(sceneSlots) || sceneSlots.length >= urls.length || new Set(sceneSlots).size !== sceneSlots.length
    || sceneSlots.some(slot => !Number.isInteger(slot) || slot < 0 || slot >= urls.length)) {
    throw Object.assign(new Error("Style Frame requires at least one full-color Mood Board reference and valid scene reference slots."), { status: 400 });
  }
  const neutral = new Set(sceneSlots);
  if (!Array.isArray(lightingSlots) || new Set(lightingSlots).size !== lightingSlots.length
    || lightingSlots.some(slot => !neutral.has(slot)) || !Array.isArray(paletteUrls) || paletteUrls.length > 60
    || (lightingSlots.length && !paletteUrls.length)) {
    throw Object.assign(new Error("Style Frame lighting guides require valid location slots and Mood Board images."), { status: 400 });
  }
  const lighting = new Set(lightingSlots);
  const assets = new Map(await Promise.all([...new Set([...urls, ...paletteUrls])].map(async url => [url, await readLocalAsset(url)])));
  const palette = [...new Set(paletteUrls)].map(url => assets.get(url).buffer);
  return Promise.all(urls.map(async (url, index) => {
    const asset = assets.get(url);
    if (!neutral.has(index)) return asset;
    const isLighting = lighting.has(index);
    return {
      fileName: `${path.parse(asset.fileName).name}-${isLighting ? "moodboard-lighting" : "neutral"}.png`,
      mimeType: "image/png",
      buffer: isLighting ? await buildDirectorStyleFrameLightingGuide(asset.buffer, palette)
        : await sharp(asset.buffer, { limitInputPixels: 64_000_000 }).rotate().grayscale().toColourspace("srgb").png().toBuffer()
    };
  }));
}
