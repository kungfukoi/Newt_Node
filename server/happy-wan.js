import { buildHappyWanInput, happyWanEndpoint, happyWanMediaError, happyWanRoute, normalizeHappyWanAction, normalizeHappyWanDuration } from "../src/happyWan.js";
import { buildMinimaxH3ReferencePrompt } from "../src/minimaxH3.js";
import { mergeSeedanceDirectorReferences } from "../src/seedanceDirectorReferences.js";

const invalid = message => Object.assign(new Error(message), { status: 400, statusCode: 400 });
const atlasImages = /\.(?:jpe?g|png|bmp|webp|hei[cf]|tiff?|gif)$/i;

export async function generateHappyWan(body, { provider, prompt, isManagedUrl, inspectAsset, upload, submit }) {
  const refs = (field, value = body[field] ?? []) => {
    if (!Array.isArray(value) || value.some(url => typeof url !== "string" || !isManagedUrl(url))) {
      throw invalid("HappyWan requires managed media. Import the source into Newt first.");
    }
    return value;
  };
  const start = refs("startFrameUrls");
  const end = refs("endFrameUrls");
  const directImages = refs("referenceImageUrls");
  const characters = refs("characterReferenceUrls");
  const director = body.filmDirector;
  const directorImages = Array.isArray(director?.references) ? director.references : [];
  refs("", directorImages.map(item => item?.url));
  const { urls: images, labels: imageNames } = mergeSeedanceDirectorReferences({
    directUrls: [...directImages, ...characters],
    directLabels: [...directImages.map((_, i) => body.referenceImageLabels?.[i]), ...characters.map((_, i) => body.characterReferenceLabels?.[i])],
    directorReferences: directorImages,
    limit: Number.MAX_SAFE_INTEGER
  });
  const videos = refs("referenceVideoUrls");
  const audios = refs("referenceAudioUrls");
  const videoNames = videos.map((_, i) => body.referenceVideoLabels?.[i] || "");
  const audioNames = audios.map((_, i) => body.referenceAudioLabels?.[i] || "");
  const action = director?.referenceVideoMode === "extend" ? "extend" : normalizeHappyWanAction(body.happyWanAction);
  const context = { provider, action, start: start.length, end: end.length, images: images.length, videos: videos.length, audios: audios.length };
  const error = happyWanMediaError(context);
  if (error) throw invalid(error);
  const route = happyWanRoute(context);
  if (route !== "edit-video" && Number.isNaN(normalizeHappyWanDuration(body.duration, NaN))) {
    throw invalid("HappyWan duration must be Auto or a whole number from 2 to 45 seconds.");
  }
  const endpoint = happyWanEndpoint(provider, route);
  const taggedPrompt = buildMinimaxH3ReferencePrompt(prompt, { imageNames, videoNames, audioNames }).trim();
  const submittedPrompt = route === "extend-video" ? `Continue forward from the final frame of Video 1.\n\n${taggedPrompt}` : taggedPrompt;
  const promptLimit = provider === "atlas" ? 20000 : 25000;
  if (!taggedPrompt || [...submittedPrompt].length > promptLimit) {
    throw invalid(`HappyWan requires a prompt of 1 to ${promptLimit.toLocaleString("en-US")} characters.`);
  }

  async function checkAssets(urls, kind) {
    const durations = [];
    for (const [index, url] of urls.entries()) {
      const label = `HappyWan ${kind} ${index + 1}`;
      let media;
      try {
        media = await inspectAsset(url, kind);
      } catch {
        throw invalid(`${label} is unavailable. Reconnect the original asset.`);
      }
      if (kind === "image") {
        if (!media.mimeType?.startsWith("image/") && !(provider === "atlas" && atlasImages.test(media.fileName))) throw invalid(`${label} must be an image.`);
        if (provider === "atlas" && media.bytes > 30_000_000) throw invalid(`${label} exceeds the 30 MB limit.`);
        continue;
      }
      if (kind === "audio" && (!/\.(?:wav|mp3)$/i.test(media.fileName) || media.bytes > 15_000_000)) {
        throw invalid(`${label} must be a WAV or MP3 file of at most 15 MB.`);
      }
      if (kind === "video") {
        const maxMb = provider === "atlas" ? 200 : 100;
        if (provider === "atlas" && !/\.(?:mp4|mov)$/i.test(media.fileName)) throw invalid(`${label} must be MP4 or MOV on Atlas Cloud.`);
        if (media.bytes > maxMb * 1_000_000) throw invalid(`${label} exceeds the ${maxMb} MB limit.`);
        if (!(media.fps >= 23.976 && media.fps <= 60)) throw invalid(`${label} must be 24 to 60 fps.`);
        if (provider === "atlas" && (Math.min(media.width, media.height) < 240 || Math.max(media.width, media.height) > 4096 || Math.max(media.width / media.height, media.height / media.width) > 8)) {
          throw invalid(`${label} must have sides from 240 to 4096 pixels and an aspect ratio no wider or taller than 8:1.`);
        }
      }
      if (!(media.duration >= 2 && media.duration <= 45)) throw invalid(`${label} must be 2 to 45 seconds long.`);
      durations.push(media.duration);
    }
    if (durations.reduce((sum, seconds) => sum + seconds, 0) > 45.000001) throw invalid(`HappyWan ${kind} inputs must total 45 seconds or less.`);
    return durations;
  }

  await checkAssets([...start, ...end, ...images], "image");
  const videoDurations = await checkAssets(videos, "video");
  const audioDurations = await checkAssets(audios, "audio");
  const uploaded = new Map();
  for (const url of new Set([...start, ...end, ...images, ...videos, ...audios])) {
    const publicUrl = await upload(url);
    if (typeof publicUrl !== "string" || !/^https:\/\//i.test(publicUrl)) throw new Error("HappyWan upload returned no usable media URL.");
    uploaded.set(url, publicUrl);
  }
  const publicUrls = urls => urls.map(url => uploaded.get(url));
  const input = buildHappyWanInput({
    provider, route, prompt: submittedPrompt,
    duration: body.duration, resolution: body.resolution, aspectRatio: body.aspectRatio, generateAudio: body.generateAudio,
    startImage: uploaded.get(start[0]), endImage: uploaded.get(end[0]),
    images: publicUrls(images), videos: publicUrls(videos), audios: publicUrls(audios)
  });
  const result = await submit(endpoint, input);
  return {
    result, endpoint, route, submittedPrompt,
    settings: {
      provider, route, duration: route === "edit-video" ? "source" : input.duration === -1 || input.duration === null ? "auto" : input.duration,
      resolution: input.resolution, aspectRatio: input.aspect_ratio === "auto" ? "adaptive" : input.aspect_ratio || "source video",
      generateAudio: body.generateAudio !== false, startFrameCount: start.length, endFrameCount: end.length,
      referenceImageCount: images.length, referenceImageNames: imageNames,
      referenceVideoCount: videos.length, referenceVideoNames: videoNames, referenceVideoDurations: videoDurations,
      referenceAudioCount: audios.length, referenceAudioNames: audioNames, referenceAudioDurations: audioDurations,
      ...(action !== "reference" && { sourceVideoDurationSeconds: videoDurations[0] }),
      ...(route === "extend-video" && { extensionDirection: "forward" })
    }
  };
}
