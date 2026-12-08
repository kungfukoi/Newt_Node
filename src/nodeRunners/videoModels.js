import { isHappyWanModel, happyWanDurationOptions, happyWanResolutions, happyWanAspectRatios, normalizeHappyWanAction } from "../happyWan.js";
import { isMagi2Model, magi2DurationOptions, magi2AspectRatios } from "../magi2.js";
import { isKling4Model } from "../kling4.js";
import { findLtxVfxModel, normalizeLtxVfxSettings } from "../ltxVfx.js";
import { lastOutpaintPreparation } from "../outpaintPreparation.js";
import { normalizeUtilityOutpaintSettings } from "../videoOutpaint.js";
import { workflowContextPayload } from "../workflowContext.js";
import { videoCharacterDialogue } from "../characterDialogue.js";
import { normalizeFilmDirectorVideoModel } from "../filmDirectorVideoModels.js";
import { applyFilmDirectorAudioPolicyToPrompt, filmDirectorGenerateAudio } from "../filmDirectorAudio.js";
import { isFlux3MaxModel } from "../flux3Max.js";
import { isGeminiOmniModel } from "../geminiOmni.js";
import {
  geminiOmniDurationOptions,
  geminiOmniAspectRatioOptions,
  geminiOmniResolutionOptions,
  klingO3ProAspectRatioOptions,
  klingO3ProDurationOptions,
  klingO34kResolutionOptions,
  klingO3ProResolutionOptions,
  seedance25DurationOptions,
  seedance25AspectRatioOptions,
  seedance25ResolutionOptions,
  seedanceVideoAspectRatioOptions,
  seedanceVideoDurationOptions,
  seedanceVideoResolutionOptions
} from "../modelOptions.js";
import { isSeedance25Model, validateSeedance25Task } from "../seedance25.js";
import { composeFilmDirectorPrompt } from "../filmDirectorModelRouting.js";
import {
  isMinimaxH3Model,
  minimaxH3DurationOptions,
  minimaxH3ResolutionOptions,
  minimaxH3TextAspectRatioOptions
} from "../minimaxH3.js";

export function videoModelSupportsFilmDirector(model) {
  const normalized = String(model || "").toLowerCase();
  const isSeedance = normalized.includes("seedance");
  const isKlingO3 = normalized.includes("kling") && (normalized.includes("o3") || normalized.includes("03"));
  return isSeedance || isKlingO3 || isGeminiOmniModel(model) || isMinimaxH3Model(model) || isMagi2Model(model) || isHappyWanModel(model);
}

export function filmDirectorVideoDuration(model, durationSeconds, fallback = "") {
  const normalizedModel = String(model || "").toLowerCase();
  const options = isHappyWanModel(model) ? happyWanDurationOptions.slice(1) : isMagi2Model(model) ? magi2DurationOptions : isGeminiOmniModel(model)
    ? geminiOmniDurationOptions
    : isSeedance25Model(model)
      ? seedance25DurationOptions.filter((option) => option !== "Auto")
      : isMinimaxH3Model(model)
        ? minimaxH3DurationOptions
        : normalizedModel.includes("kling") && (normalizedModel.includes("o3") || normalizedModel.includes("03"))
          ? klingO3ProDurationOptions
          : normalizedModel.includes("seedance")
            ? seedanceVideoDurationOptions
            : [];
  if (!options.length) return fallback;

  const requestedSeconds = Number.parseInt(String(durationSeconds || "").match(/\d+/)?.[0] || "", 10);
  if (!Number.isFinite(requestedSeconds)) return options.includes(fallback) ? fallback : options[0];

  const requestedLabel = String(requestedSeconds) + " seconds";
  if (options.includes(requestedLabel)) return requestedLabel;

  return options.reduce((closest, option) => {
    const optionSeconds = Number.parseInt(option, 10);
    const closestSeconds = Number.parseInt(closest, 10);
    const optionDistance = Math.abs(optionSeconds - requestedSeconds);
    const closestDistance = Math.abs(closestSeconds - requestedSeconds);
    return optionDistance < closestDistance || (optionDistance === closestDistance && optionSeconds < closestSeconds)
      ? option
      : closest;
  }, options[0]);
}

export function filmDirectorVideoResolution(model, resolution, fallback = "") {
  const normalizedModel = String(model || "").toLowerCase();
  const options = isHappyWanModel(model) ? happyWanResolutions : isMagi2Model(model) ? ["1080p"] : isGeminiOmniModel(model)
    ? geminiOmniResolutionOptions
    : isSeedance25Model(model)
      ? seedance25ResolutionOptions
      : isMinimaxH3Model(model)
        ? minimaxH3ResolutionOptions
        : normalizedModel.includes("kling") && (normalizedModel.includes("o3") || normalizedModel.includes("03"))
          ? normalizedModel.includes("4k") ? klingO34kResolutionOptions : klingO3ProResolutionOptions
          : normalizedModel.includes("seedance")
            ? seedanceVideoResolutionOptions
            : [];
  if (!options.length) return fallback;

  const requested = String(resolution || "").trim().toLowerCase();
  const exact = options.find((option) => option.toLowerCase() === requested);
  if (exact) return exact;

  const normalizedFallback = String(fallback || "").trim().toLowerCase();
  return options.find((option) => option.toLowerCase() === normalizedFallback) || options[0];
}

export function filmDirectorVideoAspectRatio(model, aspectRatio, fallback = "") {
  const normalizedModel = String(model || "").toLowerCase();
  const options = isHappyWanModel(model) ? happyWanAspectRatios : isMagi2Model(model) ? magi2AspectRatios : isGeminiOmniModel(model)
    ? geminiOmniAspectRatioOptions
    : isSeedance25Model(model)
      ? seedance25AspectRatioOptions.filter((option) => option !== "Auto")
      : isMinimaxH3Model(model)
        ? minimaxH3TextAspectRatioOptions
        : normalizedModel.includes("kling") && (normalizedModel.includes("o3") || normalizedModel.includes("03"))
          ? klingO3ProAspectRatioOptions
          : normalizedModel.includes("seedance")
            ? seedanceVideoAspectRatioOptions
            : [];
  if (!options.length) return fallback;

  const ratioFor = (value) => String(value || "").match(/\d+(?:\.\d+)?:\d+(?:\.\d+)?/)?.[0] || "";
  const requested = ratioFor(aspectRatio);
  const exact = options.find((option) => ratioFor(option) === requested);
  if (exact) return exact;

  const normalizedFallback = ratioFor(fallback);
  return options.find((option) => ratioFor(option) === normalizedFallback) || options[0];
}

export function composeVideoPrompt({ directorPrompt, connectedPrompt, fallbackPrompt } = {}) {
  return composeFilmDirectorPrompt({ directorPrompt, connectedPrompt, fallbackPrompt });
}

function defaultedField(value, fallback) {
  return value === "" || value === undefined || value === null ? fallback : value;
}

export function filmDirectorVideoSettings(data, director) {
  if (!director) return data;
  const model = normalizeFilmDirectorVideoModel(director.videoModel) || data.model;
  if (!videoModelSupportsFilmDirector(model)) return data;
  return {
    ...data,
    model,
    seedanceDraft: director.seedanceDraft === true,
    duration: filmDirectorVideoDuration(model, director.durationSeconds, data.duration),
    resolution: filmDirectorVideoResolution(model, director.resolution, data.resolution),
    aspectRatio: filmDirectorVideoAspectRatio(model, director.aspectRatio, data.aspectRatio),
    generateAudio: data.generateAudio === false
      ? false
      : director.audioMode
        ? filmDirectorGenerateAudio(director.audioMode)
        : data.generateAudio
  };
}

function filmDirectorForVideoRequest(director, generateAudio) {
  if (!director || generateAudio) return director;
  return {
    ...director,
    audioMode: "silent",
    finalPrompt: applyFilmDirectorAudioPolicyToPrompt(
      director.finalPrompt || "",
      "silent",
      director.approach,
      false
    ),
    musicReference: null
  };
}

export function buildVideoGenerationRequest({
  node,
  prompt,
  workflowContext,
  projectId,
  projectName,
  startFrameUrls = [],
  endFrameUrls = [],
  referenceImageUrls = [],
  referenceImageLabels = [],
  characterReferenceUrls = [],
  characterReferenceLabels = [],
  referenceVideoUrls = [],
  referenceVideoLabels = [],
  referenceAudioUrls = [],
  referenceAudioLabels = [],
  filmDirector = null,
  characterDialogue = null,
  exactDialogueAudioUrl = "",
  exactDialogueAudio = false,
  outputTargetIndex = ""
}) {
  node = { ...node, data: filmDirectorVideoSettings(node.data, filmDirector) };
  const activeFilmDirector = videoModelSupportsFilmDirector(node.data.model) ? filmDirector : null;
  const generateAudio = !isKling4Model(node.data.model) && node.data.generateAudio !== false;
  const effectiveFilmDirector = filmDirectorForVideoRequest(activeFilmDirector, generateAudio);
  const seedanceTask = isSeedance25Model(node.data.model) ? node.data.seedanceTask || "reference" : "reference";
  const editing = validateSeedance25Task({ model: node.data.model, seedanceTask, videos: referenceVideoUrls, startFrames: startFrameUrls, endFrames: endFrameUrls, filmDirector: effectiveFilmDirector });
  const draft = isSeedance25Model(node.data.model) && node.data.seedanceDraft === true;
  return {
    prompt: effectiveFilmDirector?.audioMode
      ? applyFilmDirectorAudioPolicyToPrompt(
          prompt,
          effectiveFilmDirector.audioMode,
          effectiveFilmDirector.approach,
          Boolean(effectiveFilmDirector.musicReference)
        )
      : prompt,
    model: node.data.model,
    ...(isHappyWanModel(node.data.model) ? { happyWanAction: normalizeHappyWanAction(node.data.happyWanAction) } : {}),
    ...(isSeedance25Model(node.data.model) ? { seedanceTask, seedanceDraft: draft, ...(node.data.seedanceExtend === true ? { seedanceExtend: true } : {}) } : {}),
    duration: editing ? "auto" : activeFilmDirector
      ? filmDirectorVideoDuration(node.data.model, activeFilmDirector.durationSeconds, node.data.duration)
      : node.data.duration,
    resolution: draft ? "480p" : activeFilmDirector
      ? filmDirectorVideoResolution(node.data.model, activeFilmDirector.resolution, node.data.resolution)
      : node.data.resolution,
    aspectRatio: editing ? "auto" : activeFilmDirector
      ? filmDirectorVideoAspectRatio(node.data.model, activeFilmDirector.aspectRatio, node.data.aspectRatio)
      : node.data.aspectRatio,
    generateAudio,
    ...(isFlux3MaxModel(node.data.model) ? { flux3MaxReasoningLevel: node.data.flux3MaxReasoningLevel || "high" } : {}),
    klingCfgScale: node.data.klingCfgScale ?? 0.5,
    negativePrompt: node.data.negativePrompt || "",
    seed: node.data.seed ?? "",
    enableSafetyChecker: node.data.enableSafetyChecker !== false,
    startFrameUrls,
    endFrameUrls,
    referenceImageUrls,
    referenceImageLabels,
    characterReferenceUrls,
    characterReferenceLabels,
    referenceVideoUrls,
    referenceVideoLabels,
    referenceAudioUrls: (generateAudio || isMagi2Model(node.data.model) || isHappyWanModel(node.data.model)) ? referenceAudioUrls : [],
    referenceAudioLabels: (generateAudio || isMagi2Model(node.data.model) || isHappyWanModel(node.data.model)) ? referenceAudioLabels : [],
    filmDirector: effectiveFilmDirector,
    ...(exactDialogueAudio ? { exactDialogueAudio: true, exactDialogueAudioUrl } : {}),
    ...(characterDialogue || filmDirector?.dialogue?.lines?.length ? { characterDialogue: videoCharacterDialogue(characterDialogue || {}, filmDirector?.dialogue) } : {}),
    minimaxH3: {
      enablePromptExpansion: node.data.minimaxH3EnablePromptExpansion !== false
    },
    wan27Reference: {
      negativePrompt: node.data.negativePrompt || "",
      multiShots: Boolean(node.data.multiShots)
    },
    wanFunControl: {
      preprocessVideo: node.data.preprocessVideo !== false,
      preprocessType: node.data.preprocessType || "depth",
      matchInputNumFrames: node.data.matchInputNumFrames !== false,
      numFrames: node.data.numFrames || 81,
      matchInputFps: node.data.matchInputFps !== false,
      fps: node.data.fps || 16,
      numInferenceSteps: node.data.numInferenceSteps || 27,
      guidanceScale: node.data.guidanceScale || 6,
      shift: node.data.shift || 5,
      seed: node.data.seed || ""
    },
    ...workflowContextPayload(workflowContext, projectId, projectName),
    outputTargetIndex: workflowContext?.outputTargetPath ? String(outputTargetIndex || "") : "",
    nodeId: node.id,
    nodeTitle: node.data.title
  };
}

export function normalizeVideoGenerationResult(data, index, completedAt = Date.now()) {
  return {
    url: data.video.localUrl,
    type: "video",
    ...(Number.isFinite(completedAt) ? { previewCompletedAt: completedAt } : {}),
    label: data.seedanceDraft ? `Draft ${index + 1} (480p)` : data.seedanceDraftSource ? (data.seedanceDraftResolution === "4k" ? "Finished (4K)" : "Finished (1080p)") : `Video ${index + 1}`,
    ...(data.seedanceDraft ? { seedanceDraft: data.seedanceDraft } : {}),
    ...(data.seedanceDraftSource ? { seedanceDraftSource: data.seedanceDraftSource, seedanceDraftResolution: data.seedanceDraftResolution || "1080p" } : {}),
    ...(data.seedanceDraftPreviewOnly ? { seedanceDraft: { resolution: "480p", completionSupported: false } } : {}),
    ...(data.seedanceDraftPreviewFileName ? { seedanceDraftPreviewFileName: data.seedanceDraftPreviewFileName } : {}),
    ...(data.seedanceDraftExportFileName ? { seedanceDraftExportFileName: data.seedanceDraftExportFileName } : {}),
    ...(data.seedanceDraftDeliveryFileName ? { seedanceDraftDeliveryFileName: data.seedanceDraftDeliveryFileName } : {}),
    ...(data.seedanceDraftOutputNodeId ? { seedanceDraftOutputNodeId: data.seedanceDraftOutputNodeId } : {}),
    ...(data.warning ? { warning: data.warning } : {}),
    ...(data.videoOutpaint ? { videoOutpaint: data.videoOutpaint } : {}),
    ...(data.storageFallback ? { storageFallback: true } : {}),
    fileName: data.video.fileName || "",
    filePath: data.video.filePath || "",
    mimeType: data.video.mimeType || "",
    seed: data.seed,
    cost: data.cost,
    ...(data.generationRunId ? { generationRunId: data.generationRunId } : {}),
    ...(data.directorDialogueAudio ? { directorDialogueAudio: data.directorDialogueAudio } : {}),
    ...(data.characterVoiceReferences ? { characterVoiceReferences: data.characterVoiceReferences } : {})
  };
}

export function buildUtilityVideoRequest({
  node,
  prompt,
  model,
  workflowContext,
  projectId,
  projectName,
  startFrameUrls = [],
  endFrameUrls = [],
  referenceImageUrls = [],
  wanBlendImageSlots = [],
  canvasVideoUrl = "",
  referenceVideoUrls = [],
  controlVideoUrls = [],
  startFrameVideoUrls = [],
  maskVideoUrls = [],
  wanWarpSegments = [],
  colorIdMatte,
  compositeVideo,
  videoStitch,
  voidNumFrames,
  outputTargetIndex = ""
}) {
  const ltxVfxModel = findLtxVfxModel(model);
  return {
    prompt,
    model,
    ...(ltxVfxModel ? { ltxVfx: normalizeLtxVfxSettings(ltxVfxModel, node.data.ltxVfx?.[ltxVfxModel.id]) } : {}),
    dwposeDrawMode: node.data.dwposeDrawMode || "body-pose",
    startFrameUrls,
    endFrameUrls,
    referenceImageUrls,
    referenceVideoUrls,
    controlVideoUrls,
    startFrameVideoUrls,
    maskVideoUrls,
    wanWarpSegments,
    canvasVideoUrl,
    ...(!ltxVfxModel && {
      videoOutpaint: normalizeUtilityOutpaintSettings(node.data.videoOutpaint),
      videoOutpaintPrepared: lastOutpaintPreparation(node.data)
    }),
    extractFrame: {
      frameTime: node.data.extractFrameTime ?? 0,
      format: node.data.extractFrameFormat || "png"
    },
    wanFunControl: {
      preprocessVideo: node.data.preprocessVideo !== false,
      preprocessType: node.data.preprocessType || "depth",
      matchInputNumFrames: node.data.matchInputNumFrames !== false,
      numFrames: node.data.numFrames || 81,
      matchInputFps: node.data.matchInputFps !== false,
      fps: node.data.fps || 16,
      numInferenceSteps: node.data.numInferenceSteps || 27,
      guidanceScale: node.data.guidanceScale || 6,
      shift: node.data.shift || 5,
      seed: node.data.seed || ""
    },
    sam3Video: {
      detectionThreshold: node.data.sam3VideoDetectionThreshold ?? 0.5
    },
    colorIdMatte,
    compositeVideo,
    wanBlend: {
      negativePrompt: node.data.wanBlendNegativePrompt || "nsfw, nude",
      width: node.data.wanBlendWidth || 512,
      height: node.data.wanBlendHeight || 512,
      fps: node.data.wanBlendFps || 24,
      steps: node.data.wanBlendSteps || 11,
      cfg: defaultedField(node.data.wanBlendCfg, 1.2),
      ipAdapterWeight: node.data.wanBlendIpAdapterWeight ?? 1,
      selectEveryNth: node.data.wanBlendSelectEveryNth || 2,
      frameLoadCap: node.data.wanBlendFrameLoadCap ?? 0,
      crf: node.data.wanBlendCrf ?? 19,
      imageSlots: wanBlendImageSlots,
      seed: node.data.seed || ""
    },
    videoStitch,
    transitionBuilder: {
      maskSoftness: node.data.transitionMaskSoftness || 6,
      width: node.data.transitionWidth || 512,
      height: node.data.transitionHeight || 512,
      length: node.data.transitionWanNumFrames || 57,
      conditioningStrength: node.data.transitionConditioningStrength ?? 0.6,
      strengthSchedule: node.data.transitionVaceStrengthSchedule || "0.90, 0.64#10, 0.80, 1.00, 0.64#2",
      vaceRefStrengthFirst: node.data.transitionVaceRefStrengthFirst ?? 1,
      vaceRefStrengthSecond: node.data.transitionVaceRefStrengthSecond ?? 0.6,
      handoffFrames: node.data.transitionHandoffFrames ?? 8,
      wanNegativePrompt: node.data.transitionWanNegativePrompt || node.data.wan22A14bNegativePrompt || "",
      wanNumFrames: node.data.transitionWanNumFrames || node.data.wan22A14bNumFrames || 57,
      wanFps: node.data.transitionWanFps || node.data.wan22A14bFps || 16,
      wanResolution: node.data.transitionWanResolution || node.data.wan22A14bResolution || "720p",
      wanAspectRatio: node.data.transitionWanAspectRatio || node.data.wan22A14bAspectRatio || "auto",
      wanNumInferenceSteps: node.data.transitionWanNumInferenceSteps || node.data.wan22A14bNumInferenceSteps || 27,
      wanGuidanceScale: node.data.transitionWanGuidanceScale || node.data.wan22A14bGuidanceScale || 3.5,
      wanGuidanceScale2: node.data.transitionWanGuidanceScale2 || node.data.wan22A14bGuidanceScale2 || 3.5,
      wanShift: node.data.transitionWanShift || node.data.wan22A14bShift || 5,
      wanAcceleration: node.data.transitionWanAcceleration || node.data.wan22A14bAcceleration || "regular",
      wanInterpolatorModel: node.data.transitionWanInterpolatorModel || node.data.wan22A14bInterpolatorModel || "film",
      wanNumInterpolatedFrames: node.data.transitionWanNumInterpolatedFrames ?? node.data.wan22A14bNumInterpolatedFrames ?? 1,
      wanAdjustFpsForInterpolation: node.data.transitionWanAdjustFpsForInterpolation ?? node.data.wan22A14bAdjustFpsForInterpolation ?? true,
      wanVideoQuality: node.data.transitionWanVideoQuality || node.data.wan22A14bVideoQuality || "high",
      wanVideoWriteMode: node.data.transitionWanVideoWriteMode || node.data.wan22A14bVideoWriteMode || "balanced",
      wanEnableSafetyChecker: node.data.transitionWanEnableSafetyChecker ?? node.data.wan22A14bEnableSafetyChecker ?? true,
      wanEnableOutputSafetyChecker: Boolean(node.data.transitionWanEnableOutputSafetyChecker ?? node.data.wan22A14bEnableOutputSafetyChecker),
      wanEnablePromptExpansion: Boolean(node.data.transitionWanEnablePromptExpansion ?? node.data.wan22A14bEnablePromptExpansion),
      wanLoras: Array.isArray(node.data.transitionWanLoras)
        ? node.data.transitionWanLoras.map((item) => ({
            path: item?.path || "",
            weightName: item?.weightName || "",
            scale: item?.scale === undefined || item?.scale === null || item?.scale === "" ? "1" : item.scale
          }))
        : [],
      vaceNegativePrompt: node.data.transitionVaceNegativePrompt || node.data.wanVaceNegativePrompt || "",
      vaceResolution: node.data.transitionVaceResolution || node.data.wanVaceResolution || "auto",
      vaceAspectRatio: node.data.transitionVaceAspectRatio || node.data.wanVaceAspectRatio || "auto",
      vaceNumInferenceSteps: node.data.transitionVaceNumInferenceSteps || node.data.wanVaceNumInferenceSteps || 30,
      vaceGuidanceScale: node.data.transitionVaceGuidanceScale || node.data.wanVaceGuidanceScale || 5,
      vaceSampler: node.data.transitionVaceSampler || node.data.wanVaceSampler || "unipc",
      vaceShift: node.data.transitionVaceShift || node.data.wanVaceShift || 5,
      vaceEnableSafetyChecker: node.data.transitionVaceEnableSafetyChecker ?? node.data.wanVaceEnableSafetyChecker ?? true,
      vaceEnablePromptExpansion: Boolean(node.data.transitionVaceEnablePromptExpansion ?? node.data.wanVaceEnablePromptExpansion),
      vacePreprocess: Boolean(node.data.transitionVacePreprocess ?? node.data.wanVacePreprocess),
      vaceAcceleration: node.data.transitionVaceAcceleration || node.data.wanVaceAcceleration || "regular",
      vaceVideoQuality: node.data.transitionVaceVideoQuality || node.data.wanVaceVideoQuality || "high",
      vaceVideoWriteMode: node.data.transitionVaceVideoWriteMode || node.data.wanVaceVideoWriteMode || "balanced",
      vaceNumInterpolatedFrames: node.data.transitionVaceNumInterpolatedFrames ?? node.data.wanVaceNumInterpolatedFrames ?? 0,
      vaceTemporalDownsampleFactor: node.data.transitionVaceTemporalDownsampleFactor || node.data.wanVaceTemporalDownsampleFactor || 0,
      vaceEnableAutoDownsample: Boolean(node.data.transitionVaceEnableAutoDownsample ?? node.data.wanVaceEnableAutoDownsample),
      vaceAutoDownsampleMinFps: node.data.transitionVaceAutoDownsampleMinFps || node.data.wanVaceAutoDownsampleMinFps || 15,
      vaceInterpolatorModel: node.data.transitionVaceInterpolatorModel || node.data.wanVaceInterpolatorModel || "film",
      vaceTransparencyMode: node.data.transitionVaceTransparencyMode || node.data.wanVaceTransparencyMode || "content_aware",
      seed: node.data.seed || ""
    },
    wan22A14b: {
      negativePrompt: node.data.wan22A14bNegativePrompt || "",
      numFrames: node.data.wan22A14bNumFrames || 81,
      fps: node.data.wan22A14bFps || 16,
      resolution: node.data.wan22A14bResolution || "720p",
      aspectRatio: node.data.wan22A14bAspectRatio || "16:9",
      numInferenceSteps: node.data.wan22A14bNumInferenceSteps || 27,
      guidanceScale: node.data.wan22A14bGuidanceScale || 3.5,
      guidanceScale2: node.data.wan22A14bGuidanceScale2 || 4,
      shift: node.data.wan22A14bShift || 5,
      enableSafetyChecker: node.data.wan22A14bEnableSafetyChecker !== false,
      enableOutputSafetyChecker: Boolean(node.data.wan22A14bEnableOutputSafetyChecker),
      enablePromptExpansion: Boolean(node.data.wan22A14bEnablePromptExpansion),
      acceleration: node.data.wan22A14bAcceleration || "regular",
      interpolatorModel: node.data.wan22A14bInterpolatorModel || "film",
      numInterpolatedFrames: node.data.wan22A14bNumInterpolatedFrames ?? 1,
      adjustFpsForInterpolation: node.data.wan22A14bAdjustFpsForInterpolation !== false,
      videoQuality: node.data.wan22A14bVideoQuality || "high",
      videoWriteMode: node.data.wan22A14bVideoWriteMode || "balanced",
      reverseVideo: Boolean(node.data.wan22A14bReverseVideo),
      loras: Array.isArray(node.data.wan22A14bLoras)
        ? node.data.wan22A14bLoras.map((item) => ({
            path: item?.path || "",
            weightName: item?.weightName || "",
            scale: item?.scale === undefined || item?.scale === null || item?.scale === "" ? "1" : item.scale
          }))
        : [],
      seed: node.data.seed || ""
    },
    wanVaceMaskToVideo: {
      negativePrompt: node.data.wanVaceNegativePrompt || "",
      matchInputNumFrames: node.data.wanVaceMatchInputNumFrames !== false,
      numFrames: node.data.wanVaceNumFrames || 81,
      matchInputFps: node.data.wanVaceMatchInputFps !== false,
      fps: node.data.wanVaceFps || 16,
      resolution: node.data.wanVaceResolution || "720p",
      aspectRatio: node.data.wanVaceAspectRatio || "auto",
      numInferenceSteps: node.data.wanVaceNumInferenceSteps || 30,
      guidanceScale: node.data.wanVaceGuidanceScale || 5,
      sampler: node.data.wanVaceSampler || "unipc",
      shift: node.data.wanVaceShift || 5,
      enableSafetyChecker: node.data.wanVaceEnableSafetyChecker !== false,
      enablePromptExpansion: Boolean(node.data.wanVaceEnablePromptExpansion),
      preprocess: Boolean(node.data.wanVacePreprocess),
      acceleration: node.data.wanVaceAcceleration || "regular",
      videoQuality: node.data.wanVaceVideoQuality || "high",
      videoWriteMode: node.data.wanVaceVideoWriteMode || "balanced",
      numInterpolatedFrames: node.data.wanVaceNumInterpolatedFrames || 0,
      seed: node.data.seed || ""
    },
    wanVaceControl: {
      negativePrompt: node.data.wanVaceNegativePrompt || "",
      matchInputNumFrames: node.data.wanVaceMatchInputNumFrames !== false,
      numFrames: node.data.wanVaceNumFrames || 81,
      matchInputFps: node.data.wanVaceMatchInputFps !== false,
      fps: node.data.wanVaceFps || 16,
      resolution: node.data.wanVaceResolution || "auto",
      aspectRatio: node.data.wanVaceAspectRatio || "auto",
      numInferenceSteps: node.data.wanVaceNumInferenceSteps || 30,
      guidanceScale: node.data.wanVaceGuidanceScale || 5,
      sampler: node.data.wanVaceSampler || "unipc",
      shift: node.data.wanVaceShift || 5,
      enableSafetyChecker: node.data.wanVaceEnableSafetyChecker !== false,
      enablePromptExpansion: Boolean(node.data.wanVaceEnablePromptExpansion),
      preprocess: node.data.wanVacePreprocess !== false,
      acceleration: node.data.wanVaceAcceleration || "regular",
      videoQuality: node.data.wanVaceVideoQuality || "high",
      videoWriteMode: node.data.wanVaceVideoWriteMode || "balanced",
      numInterpolatedFrames: node.data.wanVaceNumInterpolatedFrames || 0,
      useReferenceFrames: node.data.wanVaceUseReferenceFrames !== false,
      temporalDownsampleFactor: node.data.wanVaceTemporalDownsampleFactor || 0,
      enableAutoDownsample: Boolean(node.data.wanVaceEnableAutoDownsample),
      autoDownsampleMinFps: node.data.wanVaceAutoDownsampleMinFps || 15,
      interpolatorModel: node.data.wanVaceInterpolatorModel || "film",
      transparencyMode: node.data.wanVaceTransparencyMode || "content_aware",
      seed: node.data.seed || ""
    },
    wanVaceInpainting: {
      negativePrompt: node.data.wanVaceNegativePrompt || "",
      matchInputNumFrames: node.data.wanVaceMatchInputNumFrames !== false,
      numFrames: node.data.wanVaceNumFrames || 81,
      matchInputFps: node.data.wanVaceMatchInputFps !== false,
      fps: node.data.wanVaceFps || 16,
      resolution: node.data.wanVaceResolution || "720p",
      aspectRatio: node.data.wanVaceAspectRatio || "auto",
      numInferenceSteps: node.data.wanVaceNumInferenceSteps || 30,
      guidanceScale: node.data.wanVaceGuidanceScale || 5,
      sampler: node.data.wanVaceSampler || "unipc",
      shift: node.data.wanVaceShift || 5,
      enableSafetyChecker: node.data.wanVaceEnableSafetyChecker !== false,
      enablePromptExpansion: Boolean(node.data.wanVaceEnablePromptExpansion),
      preprocess: Boolean(node.data.wanVacePreprocess),
      acceleration: node.data.wanVaceAcceleration || "regular",
      videoQuality: node.data.wanVaceVideoQuality || "high",
      videoWriteMode: node.data.wanVaceVideoWriteMode || "balanced",
      numInterpolatedFrames: node.data.wanVaceNumInterpolatedFrames || 0,
      useReferenceFrames: node.data.wanVaceUseReferenceFrames !== false,
      temporalDownsampleFactor: node.data.wanVaceTemporalDownsampleFactor || 0,
      enableAutoDownsample: Boolean(node.data.wanVaceEnableAutoDownsample),
      autoDownsampleMinFps: node.data.wanVaceAutoDownsampleMinFps || 15,
      interpolatorModel: node.data.wanVaceInterpolatorModel || "film",
      transparencyMode: node.data.wanVaceTransparencyMode || "content_aware",
      seed: node.data.seed || ""
    },
    voidVideoInpainting: {
      maskPrompt: node.data.voidMaskPrompt || "",
      enablePass2Refinement: Boolean(node.data.voidPass2Refinement),
      negativePrompt: node.data.voidNegativePrompt || "",
      numInferenceSteps: node.data.voidNumInferenceSteps || 30,
      guidanceScale: node.data.voidGuidanceScale || 1,
      strength: node.data.voidStrength || 1,
      numFrames: voidNumFrames,
      enableSafetyChecker: node.data.voidEnableSafetyChecker !== false,
      seed: node.data.voidSeed || ""
    },
    rifeVideo: {
      numFrames: node.data.rifeNumFrames || 1,
      useSceneDetection: node.data.rifeUseSceneDetection !== false,
      useCalculatedFps: node.data.rifeUseCalculatedFps !== false,
      fps: node.data.rifeFps || 24,
      loop: Boolean(node.data.rifeLoop)
    },
    depthAnythingVideo: {
      model: node.data.depthAnythingVideoModel || "VDA-Large",
      colormap: node.data.depthAnythingVideoColormap || "grayscale",
      resolution: node.data.depthAnythingVideoResolution || "auto",
      maxFrames: node.data.depthAnythingVideoMaxFrames ?? "",
      outputFps: node.data.depthAnythingVideoOutputFps ?? "",
      sideBySide: Boolean(node.data.depthAnythingVideoSideBySide)
    },
    bytedanceVideoUpscaler: {
      targetResolution: node.data.bytedanceUpscalerTargetResolution || "1080p",
      targetFps: node.data.bytedanceUpscalerTargetFps || "30fps",
      enhancementPreset: node.data.bytedanceUpscalerPreset || "general",
      enhancementTier: node.data.bytedanceUpscalerTier || "standard",
      fidelity: node.data.bytedanceUpscalerFidelity || "high",
      scaleRatio: node.data.bytedanceUpscalerScaleRatio || ""
    },
    fluxVideoUpscale: {
      upscaleFactor: node.data.fluxVideoUpscaleFactor ?? 2,
      creativity: Number(node.data.fluxVideoUpscaleCreativity) === 0 ? 0 : 1,
      safetyTolerance: node.data.fluxVideoUpscaleSafetyTolerance ?? 2
    },
    topazVideoUpscaler: {
      model: node.data.topazUpscalerModel || "Proteus",
      upscaleFactor: node.data.topazUpscalerFactor || 2,
      targetFps: node.data.topazUpscalerTargetFps === "source" ? "" : node.data.topazUpscalerTargetFps || "",
      billingResolutionTier: node.data.topazUpscalerBillingTier || "auto",
      h264Output: Boolean(node.data.topazUpscalerH264Output),
      compression: node.data.topazUpscalerCompression ?? "",
      noise: node.data.topazUpscalerNoise ?? "",
      halo: node.data.topazUpscalerHalo ?? "",
      grain: node.data.topazUpscalerGrain ?? "",
      recoverDetail: node.data.topazUpscalerRecoverDetail ?? ""
    },
    topazSdrToHdr: {
      outputFormat: node.data.topazSdrToHdrOutputFormat || "mp4"
    },
    birefnet: {
      model: node.data.birefnetModel || "General Use (Light)",
      operatingResolution: node.data.birefnetOperatingResolution || "1024x1024",
      outputMask: Boolean(node.data.birefnetOutputMask),
      refineForeground: node.data.birefnetRefineForeground !== false,
      outputFormat: node.data.birefnetOutputFormat || "png",
      maskOnly: Boolean(node.data.birefnetMaskOnly),
      videoOutputType: node.data.birefnetVideoOutputType || "X264 (.mp4)",
      videoQuality: node.data.birefnetVideoQuality || "high",
      videoWriteMode: node.data.birefnetVideoWriteMode || "balanced"
    },
    ...workflowContextPayload(workflowContext, projectId, projectName),
    outputTargetIndex: workflowContext?.outputTargetPath ? String(outputTargetIndex || "") : "",
    nodeId: node.id,
    nodeTitle: node.data.title
  };
}

export function normalizeUtilityVideoGenerationResult(data, index) {
  if (Array.isArray(data.resultItems) && data.resultItems.length) {
    return data.resultItems
      .filter((item) => item?.localUrl || item?.url)
      .map((item, itemIndex) => ({
        ...item,
        url: item.localUrl || item.url,
        type: item.type || "video",
        label: item.label || `${data.modelName || "Result"} ${itemIndex + 1}`,
        fileName: item.fileName || "",
        filePath: item.filePath || "",
        mimeType: item.mimeType || "",
        seed: data.seed,
        text: itemIndex === 0 ? data.text || "" : "",
        cost: itemIndex === 0 ? data.cost : null
      }));
  }

  if (data.image?.localUrl) {
    return {
      url: data.image.localUrl,
      type: "image",
      label: data.image.label || data.modelName || `Frame ${index + 1}`,
      text: data.text || "",
      cost: data.cost,
    ...(data.videoOutpaint ? { videoOutpaint: data.videoOutpaint } : {}),
    ...(data.warning ? { warning: data.warning } : {})
    };
  }

  if (Array.isArray(data.videos) && data.videos.length) {
    return data.videos
      .filter((video) => video?.localUrl)
      .map((video, itemIndex) => ({
        url: video.localUrl,
        type: "video",
        label: video.label || `${data.modelName || "Video"} ${itemIndex + 1}`,
        fileName: video.fileName || "",
        filePath: video.filePath || "",
        mimeType: video.mimeType || "",
        seed: data.seed,
        cost: itemIndex === 0 ? data.cost : null
      }));
  }

  return {
    ...(data.videoOutpaint ? { videoOutpaint: data.videoOutpaint } : {}),
    ...(data.warning ? { warning: data.warning } : {}),
    ...(data.generationRunId ? { generationRunId: data.generationRunId } : {}),
    url: data.video.localUrl,
    type: "video",
    label: data.modelName || `Video ${index + 1}`,
    fileName: data.video.fileName || "",
    filePath: data.video.filePath || "",
    mimeType: data.video.mimeType || "",
    seed: data.seed,
    cost: data.cost
  };
}
