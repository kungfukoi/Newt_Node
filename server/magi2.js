import { buildMagi2AtlasRequest, magi2ModelName, validateMagi2Durations } from "../src/magi2.js";
import { missingModelProviderApiKeyMessage } from "../src/modelProviderRouting.js";
import { mergeSeedanceDirectorReferences } from "../src/seedanceDirectorReferences.js";
import { buildMinimaxH3ReferencePrompt } from "../src/minimaxH3.js";

const invalid = message => Object.assign(new Error(message), { status: 400, statusCode: 400 });

export function requireMagi2Provider(provider, key) {
  if (provider !== "atlas") throw invalid("MAGI-2 requires Atlas Cloud. Choose it in Settings > Model Providers > Video Model.");
  if (!key) throw invalid(missingModelProviderApiKeyMessage(magi2ModelName, "atlas"));
}

export async function generateMagi2(body, { key, prompt, isManagedUrl, probeDurations, generate }) {
  const refs = field => {
    const value = body[field] ?? [];
    if (!Array.isArray(value) || value.some(item => typeof item !== "string" || !isManagedUrl(item))) {
      throw invalid("MAGI-2 requires valid managed media. Import the reference into Newt first.");
    }
    return value;
  };
  const start = refs("startFrameUrls");
  const end = refs("endFrameUrls");
  if (start.length > 1 || end.length > 1) throw invalid("MAGI-2 accepts one Start Frame and one End Frame.");
  const imageUrls = refs("referenceImageUrls");
  const characterUrls = refs("characterReferenceUrls");
  const directorReferences = Array.isArray(body.filmDirector?.references) ? body.filmDirector.references : [];
  if (directorReferences.some(item => item?.url && !isManagedUrl(item.url))) throw invalid("MAGI-2 requires managed Director images.");
  const { urls: images, labels: imageNames } = mergeSeedanceDirectorReferences({
    directUrls: [...imageUrls, ...characterUrls],
    directLabels: [...imageUrls.map((_, i) => body.referenceImageLabels?.[i]), ...characterUrls.map((_, i) => body.characterReferenceLabels?.[i])],
    directorReferences,
    // The MAGI-2 contract below rejects overflow, rather than dropping any reference.
    limit: Number.MAX_SAFE_INTEGER
  });
  const videos = refs("referenceVideoUrls");
  const audios = refs("referenceAudioUrls");
  const videoNames = videos.map((_, i) => body.referenceVideoLabels?.[i] || "");
  const audioNames = audios.map((_, i) => body.referenceAudioLabels?.[i] || "");
  // Resolve graph labels to the file order, without claiming an undocumented provider token syntax.
  const submittedPrompt = buildMinimaxH3ReferencePrompt(prompt, { imageNames, videoNames, audioNames });
  const startImage = start[0] || "";
  const endImage = end[0] || "";
  const duration = body.duration;
  const aspectRatio = body.aspectRatio;
  const placeholder = "https://reference.invalid/media";
  buildMagi2AtlasRequest({ prompt: submittedPrompt, duration, aspectRatio, startImage: startImage && placeholder, endImage: endImage && placeholder,
    images: images.map(() => placeholder), videos: videos.map(() => placeholder), audios: audios.map(() => placeholder) });
  const [videoDurations, audioDurations] = await Promise.all([probeDurations(videos), probeDurations(audios)]);
  for (const [kind, durations, expected] of [["video", videoDurations, videos.length], ["audio", audioDurations, audios.length]]) {
    if (durations.length !== expected) throw invalid(`MAGI-2 could not read the duration of a ${kind} reference.`);
    validateMagi2Durations(kind, durations);
  }
  const result = await generate({ model: magi2ModelName, prompt: submittedPrompt, duration, aspectRatio, startImage, endImage, images, videos, audios }, key);
  const route = result.endpoint.split("/").at(-1);
  return {
    result, submittedPrompt, route,
    settings: {
      provider: "atlas", route, duration: `${result.input.duration} seconds`, resolution: "1080p",
      aspectRatio: result.input.aspect_ratio || "source image", nativeAudio: true, generateAudio: body.generateAudio !== false,
      startFrameCount: start.length, endFrameCount: end.length,
      referenceImageCount: images.length, referenceImageNames: imageNames,
      referenceVideoCount: videos.length, referenceVideoNames: videoNames, referenceVideoDurations: videoDurations,
      referenceAudioCount: audios.length, referenceAudioNames: audioNames, referenceAudioDurations: audioDurations,
      referenceVideoDurationSeconds: videoDurations.reduce((sum, n) => sum + n, 0),
      referenceAudioDurationSeconds: audioDurations.reduce((sum, n) => sum + n, 0)
    }
  };
}
