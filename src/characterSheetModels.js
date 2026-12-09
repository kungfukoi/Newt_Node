import { imageModelNames, normalizeGptImage26Model, isGptImage26Model } from "./modelOptions.js";
import { openAiImage2Quality } from "./openAiImage2.js";
export const characterSheetDefaultModel = imageModelNames.nanoBananaPro;

export const characterSheetModelOptions = [
  imageModelNames.nanoBanana2,
  imageModelNames.nanoBananaPro,
  imageModelNames.seedream5Pro,
  imageModelNames.openAiImage2,
  imageModelNames.openAiImage26Sunburst,
  imageModelNames.ideogram45,
  imageModelNames.flux3,
  imageModelNames.nanoBanana21,
  imageModelNames.nanoBanana3
];

export function normalizeCharacterSheetModel(value) {
  const model = normalizeGptImage26Model(value);
  return characterSheetModelOptions.includes(model) ? model : characterSheetDefaultModel;
}

export function characterSheetGenerationSettings(value) {
  const model = normalizeCharacterSheetModel(value);
  return {
    model,
    resolution: model === imageModelNames.ideogram45 || model === imageModelNames.seedream5Pro ? "2K" : "4K",
    ...(isGptImage26Model(model) ? { quality: openAiImage2Quality } : {})
  };
}

export function mergeGeneratedCharacterSheetVariants(existingVariants = [], generatedVariants = [], wardrobeIds = []) {
  const existingByWardrobe = new Map(existingVariants.filter((variant) => variant?.wardrobeId).map((variant) => [variant.wardrobeId, variant]));
  const generatedByWardrobe = new Map(generatedVariants.filter((variant) => variant?.wardrobeId).map((variant) => [variant.wardrobeId, variant]));
  return [...new Set(wardrobeIds)]
    .map((wardrobeId) => generatedByWardrobe.get(wardrobeId) || existingByWardrobe.get(wardrobeId))
    .filter(Boolean);
}
