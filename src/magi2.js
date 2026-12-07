export const magi2ModelName = "MAGI-2";
export const magi2DurationOptions = Object.freeze(Array.from({ length: 26 }, (_, i) => `${i + 5} seconds`));
export const magi2AspectRatios = Object.freeze(["16:9", "9:16", "21:9", "4:3", "3:4", "1:1"]);
export const magi2Limits = Object.freeze({ images: 10, videos: 5, audios: 5 });
export const magi2Rate = 0.08;

export function isMagi2Model(model) {
  return /^magi-2$/i.test(String(model || "").trim());
}

export function normalizeMagi2Duration(value) {
  const match = String(value ?? "").trim().match(/^(\d+)(?: seconds?)?$/i);
  const seconds = match ? Number(match[1]) : 5;
  return seconds >= 5 && seconds <= 30 ? seconds : 5;
}

export function normalizeMagi2AspectRatio(value) {
  const ratio = String(value || "").trim().split(/\s+/)[0];
  return magi2AspectRatios.includes(ratio) ? ratio : "16:9";
}

export function magi2Route({ startImage, images = [], videos = [], audios = [] } = {}) {
  return startImage ? "image-to-video" : images.length + videos.length + audios.length ? "reference-to-video" : "text-to-video";
}

function invalid(message) {
  throw Object.assign(new Error(message), { status: 400, statusCode: 400 });
}

export function validateMagi2Durations(kind, durations) {
  if (durations.some(seconds => !Number.isFinite(seconds) || seconds < 2 || seconds > 30)) {
    invalid(`MAGI-2 ${kind} references must each be 2 to 30 seconds long.`);
  }
  if (durations.reduce((total, seconds) => total + seconds, 0) > 30 + 1e-6) {
    invalid(`MAGI-2 ${kind} references must total 30 seconds or less.`);
  }
}

export function buildMagi2AtlasRequest({ prompt, duration, aspectRatio, startImage = "", endImage = "", images = [], videos = [], audios = [] } = {}) {
  const text = String(prompt || "").trim();
  if (!text || text.length > 15000) invalid("MAGI-2 requires a prompt of 1 to 15,000 characters.");
  const rawDuration = String(duration ?? "").trim();
  const seconds = normalizeMagi2Duration(duration);
  if (rawDuration && !magi2DurationOptions.some(label => [label, label.split(" ")[0]].includes(rawDuration.toLowerCase()))) {
    invalid("MAGI-2 duration must be a whole number from 5 to 30 seconds.");
  }
  if (endImage && !startImage) invalid("MAGI-2 End Frame requires a Start Frame.");
  for (const [kind, urls] of Object.entries({ images, videos, audios })) {
    if (!Array.isArray(urls) || urls.length > magi2Limits[kind]) invalid(`MAGI-2 supports at most ${magi2Limits[kind]} reference ${kind}.`);
  }
  const hasRefs = images.length + videos.length + audios.length > 0;
  if (startImage && hasRefs) invalid("MAGI-2 cannot combine Start/End Frames with reference media. Choose one mode.");
  if ([startImage, endImage, ...images, ...videos, ...audios].some(url => url && !/^https:\/\/[^\s]+$/i.test(url))) {
    invalid("MAGI-2 media must be uploaded to Atlas Cloud before generation.");
  }
  const route = magi2Route({ startImage, images, videos, audios });
  return {
    model: `sand-ai/magi-2/${route}`,
    prompt: text,
    duration: seconds,
    ...(startImage ? { image: startImage, ...(endImage ? { last_image: endImage } : {}) } : { aspect_ratio: normalizeMagi2AspectRatio(aspectRatio) }),
    ...(images.length ? { reference_images: images } : {}),
    ...(videos.length ? { reference_videos: videos } : {}),
    ...(audios.length ? { reference_audios: audios } : {})
  };
}

export function estimateMagi2Cost(duration, endpoint = "") {
  const seconds = normalizeMagi2Duration(duration);
  return {
    amountUsd: Math.round(seconds * magi2Rate * 100) / 100,
    currency: "USD",
    units: seconds,
    unit: "second",
    mediaType: "video",
    pricingBasis: "Atlas Cloud published MAGI-2 output duration rate",
    pricingSource: "https://www.atlascloud.ai/collections/magi-2",
    endpoint
  };
}
