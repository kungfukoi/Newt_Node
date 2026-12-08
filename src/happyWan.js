export const happyWanModelName = "HappyWan";
export const happyWanDurationOptions = Object.freeze(["Auto", ...Array.from({ length: 44 }, (_, i) => `${i + 2} seconds`)]);
export const happyWanResolutions = Object.freeze(["480p", "720p", "1080p"]);
export const happyWanAspectRatios = Object.freeze(["adaptive", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"]);
export const happyWanLimits = Object.freeze({ images: 50, videos: 10, audios: 10 });
export const happyWanActions = Object.freeze({ reference: "Reference", edit: "Edit", extend: "Extend" });
export const happyWanRoutes = Object.freeze({
  "text-to-video": "Text to video",
  "image-to-video": "Image to video",
  "reference-to-video": "Reference to video",
  "edit-video": "Edit video",
  "extend-video": "Extend video"
});

const atlasSuffixes = { "edit-video": "video-edit", "extend-video": "video-extend" };
const rates = { "480p": 0.05, "720p": 0.10, "1080p": 0.20 };

export function isHappyWanModel(model) {
  return /^happy\s*wan$/i.test(String(model || "").trim());
}

export function normalizeHappyWanAction(value) {
  return Object.hasOwn(happyWanActions, value) ? value : "reference";
}

export function normalizeHappyWanDuration(value, invalidValue = 5) {
  const text = String(value ?? "").trim().toLowerCase();
  if (!text) return 5;
  if (text === "auto" || text === "-1") return null;
  const seconds = Number(text.match(/^(\d+)(?: seconds?)?$/)?.[1]);
  return seconds >= 2 && seconds <= 45 ? seconds : invalidValue;
}

export function normalizeHappyWanResolution(value) {
  const resolution = String(value || "").trim().toLowerCase();
  return happyWanResolutions.includes(resolution) ? resolution : "720p";
}

export function normalizeHappyWanAspectRatio(value) {
  const ratio = String(value || "").trim().toLowerCase();
  return happyWanAspectRatios.includes(ratio) ? ratio : "adaptive";
}

export function happyWanEndpoint(provider, route) {
  return provider === "atlas" ? `alibaba/happywan/${atlasSuffixes[route] || route}` : `alibaba/happy-wan/${route}`;
}

export function happyWanRoute({ action = "reference", start = 0, end = 0, images = 0, videos = 0, audios = 0 } = {}) {
  if (action === "edit") return "edit-video";
  if (action === "extend") return "extend-video";
  if (start || end) return "image-to-video";
  return images || videos || audios ? "reference-to-video" : "text-to-video";
}

export function happyWanMediaError({ provider, action = "reference", start = 0, end = 0, images = 0, videos = 0, audios = 0 }) {
  if (start > 1 || end > 1) return "HappyWan accepts one image per frame input.";
  if (action !== "reference" && !videos) return "Connect a video to use HappyWan Edit or Extend.";
  if ((start || end) && (images || videos || audios || action !== "reference")) {
    return "HappyWan uses Start and End Frames in image-to-video. Move the frames to Reference Images to use them with other media.";
  }
  if (images > happyWanLimits.images || videos > happyWanLimits.videos || audios > happyWanLimits.audios) {
    return "HappyWan supports up to 50 images, 10 videos, and 10 audio clips.";
  }
  if (provider === "fal" && action === "extend" && (images || audios)) {
    return "HappyWan Extend on Fal accepts video inputs only. Disconnect the image and audio references.";
  }
  if (provider === "atlas" && action !== "reference" && videos > 1) {
    return "HappyWan Edit and Extend on Atlas Cloud accept one video with optional image and audio references.";
  }
  return "";
}

export function buildHappyWanInput({ provider, route, prompt, duration, resolution, aspectRatio, generateAudio, startImage, endImage, images, videos, audios }) {
  const endpoint = happyWanEndpoint(provider, route);
  const edits = route === "edit-video";
  const extendsVideo = route === "extend-video";
  const usesSource = edits || extendsVideo;
  const [sourceVideo, ...extraVideos] = videos;
  const references = usesSource ? extraVideos : videos;
  const size = normalizeHappyWanResolution(resolution);
  const ratio = normalizeHappyWanAspectRatio(aspectRatio);
  const seconds = normalizeHappyWanDuration(duration);
  if (provider === "atlas") {
    return {
      model: endpoint, prompt, resolution: size, generate_audio: generateAudio !== false,
      duration: edits ? -1 : seconds ?? -1,
      aspect_ratio: usesSource || ratio === "adaptive" ? "auto" : ratio,
      ...(startImage && { image: startImage }), ...(endImage && { last_image: endImage }),
      ...(usesSource && { video: sourceVideo }),
      ...(images.length && { reference_images: images }),
      ...(references.length && { reference_videos: references }),
      ...(audios.length && { reference_audios: audios })
    };
  }
  return {
    prompt, resolution: size, audio: generateAudio !== false,
    ...(!edits && { duration: seconds }),
    ...(!usesSource && { aspect_ratio: ratio }),
    ...(startImage && { start_image_url: startImage }), ...(endImage && { end_image_url: endImage }),
    ...(usesSource && { video_url: sourceVideo }),
    ...(images.length && { reference_image_urls: images }),
    ...(references.length && { reference_video_urls: references }),
    ...(audios.length && { reference_audio_urls: audios })
  };
}

export function estimateHappyWanCost({ provider, endpoint = "", resolution, outputSeconds, inputVideoSeconds = [] }) {
  const output = Number(outputSeconds);
  const known = output > 0 && inputVideoSeconds.every(seconds => Number.isFinite(seconds) && seconds > 0);
  const seconds = known ? output + inputVideoSeconds.reduce((total, seconds) => total + seconds, 0) : null;
  const unitRateUsd = rates[normalizeHappyWanResolution(resolution)];
  return {
    amountUsd: seconds === null ? null : Math.round(seconds * unitRateUsd * 10000) / 10000,
    currency: "USD", estimated: true, endpoint,
    pricingStatus: known ? "bundled" : "unavailable",
    unit: "second", units: seconds, unitRateUsd,
    pricingBasis: known ? `${provider === "atlas" ? "Atlas Cloud" : "Fal"} published HappyWan base rates before discounts; includes billable input video` : "Billable video duration is unavailable."
  };
}
