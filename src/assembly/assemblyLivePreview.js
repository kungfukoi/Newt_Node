import { displayMediaUrl, isLocalDraggableMediaUrl } from "../mediaAssets.js";
import { assemblyClipPlaybackRate, assemblyClipSourceTime } from "./assemblyState.js";

export function assemblyPreviewMediaUrl(media) {
  const url = media?.url || "";
  const isLargeLocalVideo = media?.type === "video" && media.width * media.height > 1920 * 1080 &&
    isLocalDraggableMediaUrl(url) && /\.(mp4|mov|qt|webm)$/i.test(url.split(/[?#]/)[0]);
  return displayMediaUrl(isLargeLocalVideo ? `/api/video-preview?profile=timeline&url=${encodeURIComponent(url)}` : url);
}

export function assemblyPreviewSeekTolerance(frameRate = 24) {
  const fps = Math.max(1, Number(frameRate) || 24);
  return Math.max(0.004, 0.55 / fps);
}

export function assemblyPreviewPlaybackCorrectionTolerance(frameRate = 24) {
  const fps = Math.max(1, Number(frameRate) || 24);
  return Math.max(0.75, 6 / fps);
}

export function assemblyPreviewSeekTarget(element, sourceTime = 0, frameRate = 24, playing = false) {
  const duration = Number(element?.duration);
  if (!Number.isFinite(duration) || duration <= 0) return null;
  const maximum = Math.max(0, duration - Math.min(0.01, duration / 2));
  const requested = Math.min(Math.max(0, Number(sourceTime) || 0), maximum);
  const current = Number(element?.currentTime);
  if (playing && element?.seeking) return null;
  const tolerance = playing ? assemblyPreviewPlaybackCorrectionTolerance(frameRate) : assemblyPreviewSeekTolerance(frameRate);
  const needsDecodedFrame = Number(element?.readyState) < 2;
  if (!needsDecodedFrame && Number.isFinite(current) && Math.abs(current - requested) <= tolerance) return null;
  if (needsDecodedFrame && requested === 0 && maximum > 0) return Math.min(0.001, maximum);
  return requested;
}

export function requestAssemblyVideoFrame(element, callback) {
  if (!element || typeof callback !== "function") return () => {};
  if (typeof element.requestVideoFrameCallback === "function") {
    const callbackId = element.requestVideoFrameCallback(() => callback());
    return () => element.cancelVideoFrameCallback?.(callbackId);
  }

  let active = true;
  const invoke = () => {
    if (active) callback();
  };
  if (typeof globalThis.requestAnimationFrame === "function") {
    const callbackId = globalThis.requestAnimationFrame(invoke);
    return () => {
      active = false;
      globalThis.cancelAnimationFrame?.(callbackId);
    };
  }
  const callbackId = globalThis.setTimeout?.(invoke, 0);
  return () => {
    active = false;
    globalThis.clearTimeout?.(callbackId);
  };
}

export function assemblyMediaTechnicalReadout(media = {}) {
  if (media.type === "audio") return "Audio only";
  const width = Math.max(0, Math.round(Number(media.width) || 0));
  const height = Math.max(0, Math.round(Number(media.height) || 0));
  const resolution = width && height ? `${width} x ${height}` : "pending";
  if (media.type === "image") return `Resolution ${resolution} | Still image`;
  const fpsValue = Math.max(0, Number(media.fps) || 0);
  const frameRate = fpsValue
    ? `${Math.abs(fpsValue - Math.round(fpsValue)) < 0.01 ? Math.round(fpsValue) : Number(fpsValue.toFixed(2))} fps`
    : "pending";
  return `Resolution ${resolution} | Frame rate ${frameRate}`;
}

export function assemblyPreviewMediaInstances(state = {}) {
  const mediaById = new Map((Array.isArray(state.media) ? state.media : []).map((media) => [media.id, media]));
  return (Array.isArray(state.tracks) ? state.tracks : []).flatMap(track => {
    const clips = Array.isArray(track.clips) ? [...track.clips].sort((a, b) => a.start - b.start) : [];
    const instances = [];
    let previous;
    for (const clip of clips) {
      const key = String(clip.id || "");
      const media = mediaById.get(clip.mediaId);
      if (!key || !media) {
        previous = undefined;
        continue;
      }
      if (media.type === "video" && previous?.mediaId === clip.mediaId && !previous.reverse && !clip.reverse &&
          assemblyClipPlaybackRate(previous) === assemblyClipPlaybackRate(clip) &&
          Math.abs(previous.start + previous.duration - clip.start) < 1e-6 &&
          Math.abs(assemblyClipSourceTime(previous, clip.start) - clip.sourceIn) < 1e-6) {
        instances.at(-1).clipIds.push(key);
      } else {
        instances.push({ key, clipIds: [key], media });
      }
      previous = clip;
    }
    return instances;
  });
}

export function assemblyPreviewTargetFrameRate(frameRate = 24) {
  return Math.min(30, Math.max(1, Number(frameRate) || 24));
}

export function assemblyPreviewFrameIntervalMs(frameRate = 24) {
  return 1000 / assemblyPreviewTargetFrameRate(frameRate);
}

export function nextAssemblyPreviewEmission(previousScheduledAt, now, frameRate = 24, force = false) {
  const currentTime = Math.max(0, Number(now) || 0);
  const previousTime = Number(previousScheduledAt);
  if (force || previousScheduledAt === null || previousScheduledAt === undefined || !Number.isFinite(previousTime) || currentTime < previousTime) {
    return { emit: true, scheduledAt: currentTime };
  }
  const interval = assemblyPreviewFrameIntervalMs(frameRate);
  const elapsed = currentTime - previousTime;
  if (elapsed + 0.001 < interval) return { emit: false, scheduledAt: previousTime };
  const elapsedIntervals = Math.max(1, Math.floor(elapsed / interval));
  return { emit: true, scheduledAt: previousTime + elapsedIntervals * interval };
}

export function assemblyPreviewElementState(media, element, sourceTime = 0, frameRate = 24, playing = false) {
  if (!media || !element) return { ready: false, decoded: false, width: 0, height: 0 };

  if (media.type === "image") {
    const width = Number(element.naturalWidth) || 0;
    const height = Number(element.naturalHeight) || 0;
    return {
      ready: Boolean(element.complete && width && height),
      decoded: Boolean(element.complete && width && height),
      width,
      height
    };
  }

  if (media.type !== "video") return { ready: false, decoded: false, width: 0, height: 0 };
  const width = Number(element.videoWidth) || Number(media.width) || 0;
  const height = Number(element.videoHeight) || Number(media.height) || 0;
  const currentTime = Number(element.currentTime);
  const expectedTime = Math.max(0, Number(sourceTime) || 0);
  const tolerance = playing ? assemblyPreviewPlaybackCorrectionTolerance(frameRate) : assemblyPreviewSeekTolerance(frameRate);
  const atRequestedFrame = Number.isFinite(currentTime) && Math.abs(currentTime - expectedTime) <= tolerance;
  const decoded = Boolean(element.readyState >= 2 && width && height);
  return {
    ready: Boolean(decoded && !element.seeking && (atRequestedFrame || playing)),
    decoded,
    width,
    height
  };
}

export function assemblyPlaybackPreviewLayers(layers = []) {
  // A temporarily seeking or loading layer must not expose a partial composition.
  if (layers.some(layer => !layer?.ready || !layer.element || !(layer.width > 0) || !(layer.height > 0))) return null;
  return layers;
}

export function assemblyPreviewLayerGeometry(clip, frameWidth, frameHeight, mediaWidth, mediaHeight, outputWidth = frameWidth, outputHeight = frameHeight) {
  const containScale = Math.min(frameWidth / mediaWidth, frameHeight / mediaHeight);
  const clipScale = Math.max(0.01, Number(clip?.scale || 100) / 100);
  return {
    width: mediaWidth * containScale * clipScale,
    height: mediaHeight * containScale * clipScale,
    centerX: frameWidth / 2 + (Number(clip?.translateX) || 0) * frameWidth / Math.max(1, outputWidth),
    centerY: frameHeight / 2 + (Number(clip?.translateY) || 0) * frameHeight / Math.max(1, outputHeight),
    rotation: (Number(clip?.rotation) || 0) * Math.PI / 180,
    opacity: Math.min(1, Math.max(0, Number(clip?.opacity ?? 100) / 100)),
    flipX: clip?.flipHorizontal ? -1 : 1,
    flipY: clip?.flipVertical ? -1 : 1
  };
}
