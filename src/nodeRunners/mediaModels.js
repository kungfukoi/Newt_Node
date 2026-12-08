import { isTripoH35Model, tripoH35InputError, tripoH35Settings } from "../model3D.js";
import { nodeApi } from "../api/newtApi.js";
import { characterSheetGenerationSettings } from "../characterSheetModels.js";
import { workflowContextPayload } from "../workflowContext.js";
import { runTrackedGeneration } from "../generationProgressStore.js";
import { remoteVideoScope } from "../remoteVideoJobs.js";

export function buildImageGenerationRequest({
  node,
  prompt,
  aspectRatio,
  imagePromptItems = [],
  workflowContext,
  index = 0,
  progress = {}
}) {
  return {
    prompt,
    ...(node.type === "explore" ? { exploreGeneration: true } : {}),
    ...(node.data.storyboardRevision ? { storyboardRevision: true } : {}),
    ...(node.data.directorStyleFrame === true ? {
      directorStyleFrame: true,
      directorStyleFrameSceneSlots: imagePromptItems.flatMap((item, index) => item.role === "scene" ? [index] : []),
      directorStyleFrameLightingSlots: imagePromptItems.flatMap((item, index) => item.lightingGuide ? [index] : []),
      directorStyleFramePaletteUrls: node.data.paletteReferenceUrls || []
    } : {}),
    model: node.data.model,
    aspectRatio: aspectRatio || node.data.aspectRatio,
    requestedAspectRatio: node.data.aspectRatio,
    resolution: node.data.resolution,
    quality: node.data.quality,
    flux3Options: node.data.model === "Flux 3" ? node.data.flux3Options : undefined,
    ideogram45Options: node.data.model === "Ideogram 4.5" ? {
      ...node.data.ideogram45Options,
      quality: !imagePromptItems.length && node.data.ideogram45Options?.quality === "very_low" ? "high" : node.data.ideogram45Options?.quality
    } : undefined,
    imageBackground: node.data.imageBackground,
    openAiImageVariant: node.data.openAiImageVariant,
    kreaCreativity: node.data.kreaCreativity,
    seedreamLayers: Boolean(node.data.seedreamLayers),
    imagePromptUrls: imagePromptItems.map((item) => item.url),
    imagePromptLabels: imagePromptItems.map((item) => item.label),
    ...workflowContextPayload(workflowContext),
    outputTargetIndex: workflowContext?.outputTargetPath ? String((Number(index) || 0) + 1) : "",
    nodeId: node.id,
    nodeTitle: node.data.title,
    ...progress
  };
}

export async function runImageModelGeneration({ node, prompt, aspectRatio, imagePromptItems, workflowContext, index, generationGroupId, batchTotal = 1 }) {
  const { response, data } = await runTrackedGeneration({
    scope: remoteVideoScope(workflowContext),
    nodeId: node.id,
    nodeTitle: node.data.title,
    kind: "image",
    label: node.data.model || "Image generation",
    groupId: generationGroupId,
    batchIndex: index + 1,
    batchTotal
  }, (progress) => nodeApi.generateImage(buildImageGenerationRequest({
    node,
    prompt,
    aspectRatio,
    imagePromptItems,
    workflowContext,
    index,
    progress
  })));
  if (!response.ok) {
    throw new Error(`Run ${index + 1}: ${data.error || "Image generation failed."}`);
  }

  const images = Array.isArray(data.images) && data.images.length ? data.images : [data.image].filter(Boolean);
  return images.map((image, imageIndex) => ({
    prompt,
    url: image.localUrl,
    thumbnailUrl: image.thumbnailUrl || "",
    type: "image",
    label: image.label || (data.layerSeparation ? `Layer ${imageIndex + 1}` : `Image ${index + 1}`),
    fileName: image.fileName || "",
    filePath: image.filePath || "",
    mimeType: image.mimeType || "",
    text: data.text || "",
    cost: imageIndex === 0 ? data.cost : null,
    layerIndex: image.layerIndex || null
  }));
}

export async function runCoverageGeneration({
  node,
  sourceImageUrl,
  imagePromptItems = [],
  shot,
  aspectRatio,
  workflowContext,
  index
}) {
  const { response, data } = await nodeApi.generateImage({
    prompt: shot.prompt,
    model: node.data.model,
    aspectRatio,
    requestedAspectRatio: aspectRatio,
    resolution: node.data.resolution,
    quality: node.data.quality,
    seedreamLayers: false,
    imagePromptUrls: [sourceImageUrl, ...imagePromptItems.map(item => item.url)],
    imagePromptLabels: ["Coverage base image", ...imagePromptItems.map(item => item.label)],
    ...workflowContextPayload(workflowContext),
    outputTargetIndex: workflowContext?.outputTargetPath ? String((Number(index) || 0) + 1) : "",
    nodeId: node.id,
    nodeTitle: `${node.data.title || "Coverage"} ${String(index + 1).padStart(2, "0")}`,
    outputFileNameBase: coverageOutputFileNameBase(node.data.title, index, shot.label)
  });
  if (!response.ok) throw new Error(`Run ${index + 1}: ${data.error || "Coverage generation failed."}`);

  const image = Array.isArray(data.images) && data.images.length ? data.images[0] : data.image;
  if (!image?.localUrl) throw new Error(`Run ${index + 1}: Coverage generation returned no image.`);

  return {
    url: image.localUrl,
    thumbnailUrl: image.thumbnailUrl || "",
    type: "image",
    label: `${String(index + 1).padStart(2, "0")} ${shot.label}`,
    fileName: image.fileName || "",
    filePath: image.filePath || "",
    mimeType: image.mimeType || "",
    text: data.text || "",
    cost: data.cost,
    sourceUrl: image.localUrl,
    shotId: shot.id
  };
}

export async function runAutoAspectGeneration({
  node,
  sourceImageUrl,
  aspectRatio,
  workflowContext,
  index
}) {
  const prompt = [
    `Transform the provided image into a ${aspectRatio} aspect ratio.`,
    node.data.removeTextGraphics
      ? "Remove all readable text, title lettering, logos, award laurels, credits, subtitles, CTAs, legal copy, product labels, graphic marks, and typography. Fill removed areas naturally as if those graphics were never present."
      : "Preserve the original visual identity, subject matter, typography, readable text, logo placement, graphic hierarchy, color palette, lighting, and overall style.",
    "Extend, crop, reframe, and reposition elements only as needed so the result feels intentionally designed for the new frame.",
    node.data.removeTextGraphics
      ? "Do not invent unrelated subjects, replace the design, or add new text, logos, or graphic marks."
      : "Do not invent unrelated subjects, replace the design, or remove important text or brand elements."
  ].join(" ");
  const outputLabel = `${aspectRatio}${node.data.removeTextGraphics ? " Clean" : ""} Auto Aspect`;
  const outputFileNameBase = autoAspectOutputFileNameBase(node.data.title, aspectRatio);

  const { response, data } = await nodeApi.generateImage({
    prompt,
    model: node.data.model || "OpenAI Image 2.6 Flare",
    aspectRatio,
    requestedAspectRatio: aspectRatio,
    resolution: node.data.resolution || "2K",
    imagePromptUrls: [sourceImageUrl],
    imagePromptLabels: ["Original image to reformat"],
    ...workflowContextPayload(workflowContext),
    outputTargetIndex: workflowContext?.outputTargetPath ? String((Number(index) || 0) + 1) : "",
    nodeId: node.id,
    nodeTitle: `${node.data.title || "Auto Aspect"} ${aspectRatio}`,
    outputFileNameBase
  });
  if (!response.ok) throw new Error(`Run ${index + 1}: ${data.error || "Auto Aspect generation failed."}`);

  return {
    url: data.image.localUrl,
    thumbnailUrl: data.image.thumbnailUrl || "",
    type: "image",
    label: outputLabel,
    fileName: data.image.fileName || "",
    filePath: data.image.filePath || "",
    mimeType: data.image.mimeType || "",
    text: data.text || "",
    cost: data.cost,
    aspectRatio,
    key: aspectRatio
  };
}

function autoAspectOutputFileNameBase(title, aspectRatio) {
  const safeTitle = String(title || "auto_aspect")
    .trim()
    .replace(/\.[A-Za-z0-9]{1,8}$/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 72) || "auto_aspect";
  const safeRatio = String(aspectRatio || "")
    .trim()
    .replace(/:/g, "x")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return safeRatio ? `${safeTitle}_${safeRatio}` : safeTitle;
}

function coverageOutputFileNameBase(title, index, label) {
  const safeTitle = String(title || "coverage")
    .trim()
    .replace(/\.[A-Za-z0-9]{1,8}$/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 56) || "coverage";
  const safeLabel = String(label || `angle_${index + 1}`)
    .trim()
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48) || `angle_${index + 1}`;
  return `${safeTitle}_${String(index + 1).padStart(2, "0")}_${safeLabel}`;
}

export async function run3DModelGeneration({ node, imageViewUrls, workflowContext, model, generateType, faceCount, prompt = "" }) {
  const tripo = isTripoH35Model(model);
  const error = tripo ? tripoH35InputError(imageViewUrls, prompt) : !imageViewUrls.front ? "Connect a front image to the 3D node." : "";
  if (error) throw new Error(error);

  const payload = {
    ...(tripo && { prompt, ...tripoH35Settings(node.data) }),
    model,
    imageViewUrls,
    generateType,
    enablePbr: node.data.enablePbr !== false,
    faceCount,
    ...workflowContextPayload(workflowContext),
    nodeId: node.id,
    nodeTitle: node.data.title
  };
  const { response, data } = tripo ? await runTrackedGeneration({
    scope: remoteVideoScope(workflowContext), nodeId: node.id, nodeTitle: node.data.title, kind: "3D", label: model
  }, progress => nodeApi.generate3d({ ...payload, ...progress })) : await nodeApi.generate3d(payload);
  if (!response.ok) throw new Error(data.error || "3D generation failed.");

  return {
    url: data.model.localUrl,
    type: "model3d",
    label: data.model.label || data.model.fileName || "3D model",
    fileName: data.model.fileName || "",
    filePath: data.model.filePath || "",
    mimeType: data.model.mimeType || "",
    assets: data.model.assets || null,
    text: data.text || "",
    thumbnailUrl: data.thumbnail?.localUrl || "",
    seed: data.seed,
    cost: data.cost
  };
}

export async function runCharacterSheetGeneration({ node, prompt, portrait, wardrobe, additionalReferences = [], workflowContext, characterTag, sheetKind = "image" }) {
  const isVideoSheet = sheetKind === "video";
  const generationSettings = characterSheetGenerationSettings(node.type === "storyboard" ? node.data.model : node.data.characterSheetModel);
  const referenceNotes = node.type === "character" && typeof node.data.characterReferenceNotes === "string"
    ? node.data.characterReferenceNotes.trim()
    : "";
  const sheetPrompt = referenceNotes
    ? `${prompt}\n\nCharacter reference notes (preserve the required panel layout, portrait identity, and selected wardrobe):\n${referenceNotes}`
    : prompt;
  const references = [
    { url: portrait.localUrl || portrait.url, label: "Original Character Portrait" },
    ...(wardrobe?.localUrl || wardrobe?.url ? [{ url: wardrobe.localUrl || wardrobe.url, label: "Selected wardrobe sheet" }] : []),
    ...additionalReferences.map((reference) => ({ url: reference.localUrl || reference.url, label: reference.label || "Base Identity Character Sheet" })).filter((reference) => reference.url)
  ];
  const { response, data } = await nodeApi.generateImage({
    prompt: sheetPrompt,
    ...generationSettings,
    aspectRatio: "16:9",
    imagePromptUrls: references.map((item) => item.url),
    imagePromptLabels: references.map((item) => item.label),
    ...workflowContextPayload(workflowContext),
    nodeId: node.id,
    nodeTitle: `${node.data.title || "Character"}${isVideoSheet ? " CU Video" : ""} Character Sheet`
  }, "Character sheet generation");
  if (!response.ok) throw new Error(data.error || "Character sheet generation failed.");

  return {
    url: data.image.localUrl,
    thumbnailUrl: data.image.thumbnailUrl || "",
    type: "image",
    label: `@${characterTag}${isVideoSheet ? " CU Video" : ""} Character Sheet`,
    fileName: data.image.fileName,
    filePath: data.image.filePath || "",
    mimeType: data.image.mimeType || "",
    text: data.text || "",
    cost: data.cost
  };
}

export async function runCharacterWardrobeEdit({
  node,
  prompt,
  baseSheet,
  wardrobe,
  identityReference = null,
  consistencySheet = null,
  workflowContext,
  characterTag,
  sheetKind = "image"
}) {
  const isVideoSheet = sheetKind === "video";
  const generationSettings = characterSheetGenerationSettings(node.data.characterSheetModel);
  const baseUrl = baseSheet?.localUrl || baseSheet?.url || "";
  const wardrobeUrl = wardrobe?.localUrl || wardrobe?.url || "";
  const identityUrl = identityReference?.localUrl || identityReference?.url || "";
  const consistencyUrl = consistencySheet?.localUrl || consistencySheet?.url || "";
  if (!baseUrl) throw new Error("Generate the Base Identity sheet before applying wardrobe.");
  if (isVideoSheet && !consistencyUrl) throw new Error("A completed Character Sheet is required before generating its matching CU sheet.");
  if (!isVideoSheet && !wardrobeUrl) throw new Error("A wardrobe reference is required for this edit.");

  const references = [
    { url: baseUrl, label: isVideoSheet ? "Locked Base Identity CU Video Sheet" : "Locked Base Identity Character Sheet" },
    ...(!isVideoSheet && identityUrl ? [{ url: identityUrl, label: "Original Character Portrait" }] : []),
    ...(!isVideoSheet ? [{ url: wardrobeUrl, label: "Selected wardrobe reference; complete clothing, footwear and wearable accessories" }] : []),
    ...(consistencyUrl ? [{
      url: consistencyUrl,
      label: "Matching Full Character Sheet; sole identity and finished wardrobe authority; copy its exact outfit, ignore its layout, crops, poses, and head visibility"
    }] : [])
  ];
  const { response, data } = await nodeApi.generateImage({
    prompt: [prompt, node.data.characterReferenceNotes || ""].filter(Boolean).join("\n\n"),
    ...generationSettings,
    aspectRatio: "16:9",
    imagePromptUrls: references.map((item) => item.url),
    imagePromptLabels: references.map((item) => item.label),
    characterWardrobeEdit: true,
    ...workflowContextPayload(workflowContext),
    nodeId: node.id,
    nodeTitle: `${node.data.title || "Character"}${isVideoSheet ? " CU Video" : ""} Wardrobe Edit`
  }, "Character wardrobe edit");
  if (!response.ok) throw new Error(data.error || "Character wardrobe edit failed.");
  if (!data.image?.localUrl) throw new Error("Character wardrobe edit returned no image.");

  return {
    url: data.image.localUrl,
    thumbnailUrl: data.image.thumbnailUrl || "",
    type: "image",
    label: `@${characterTag}${isVideoSheet ? " CU Video" : ""} Character Sheet`,
    fileName: data.image.fileName,
    filePath: data.image.filePath || "",
    mimeType: data.image.mimeType || "",
    text: data.text || "",
    cost: data.cost
  };
}
