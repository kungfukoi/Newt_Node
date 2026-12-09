import { useAssemblyViewport } from "../assembly/useAssemblyViewport.js";
import { fitAssemblyZoom } from "../assembly/assemblyZoom.js";
import React from "react";
import {
  BetweenHorizontalEnd,
  BetweenHorizontalStart,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  Eye,
  EyeOff,
  FlagOff,
  Lock,
  MonitorPlay,
  MousePointer2,
  Minus,
  Pause,
  PanelLeftDashed,
  Play,
  Plus,
  Redo2,
  Repeat2,
  Scissors,
  SquareDashed,
  Trash2,
  Undo2,
  Unlock,
  Volume2,
  VolumeX
} from "lucide-react";
import { displayMediaUrl } from "../mediaAssets.js";
import {
  addAssemblyTrack,
  assemblyActiveClips,
  assemblyClipPlaybackRate,
  assemblyClipSourceTime,
  assemblyClipReplacementError,
  assemblyDuration,
  assemblyFrameDuration,
  clearAssemblyInOut,
  createAssemblyClipClipboard,
  createAssemblyClipGroupMove,
  createAssemblyHistory,
  ensureAssemblyEmbeddedAudioClips,
  importAssemblyOutputItem,
  insertAssemblyMediaWithLinkedAudio,
  moveAssemblyClip,
  moveAssemblyVideoTrack,
  normalizeAssemblyState,
  pasteAssemblyClip,
  removeAssemblyClip,
  removeAssemblyMedia,
  replaceAssemblyClipMedia,
  retimeAssemblyClip,
  setAssemblyInPoint,
  setAssemblyInOutToSelectedClip,
  setAssemblyLoopInOut,
  setAssemblyOutPoint,
  setAssemblyPlayhead,
  setAssemblyView,
  slipAssemblyClip,
  snapAssemblyClipMoveStart,
  splitAssemblyClip,
  syncAssemblyInputs,
  trimAssemblyClip,
  updateAssemblyClip,
  updateAssemblyMedia,
  updateAssemblyTrack
} from "../assembly/assemblyState.js";
import { AssemblyPlaybackClock } from "../assembly/assemblyPlayback.js";
import { clearAssemblyLiveFrame, observeAssemblyLiveFrameDemand, publishAssemblyLiveFrame } from "../assembly/assemblyLiveFrameBus.js";
import { assemblyMediaTechnicalReadout, assemblyPlaybackPreviewLayers, assemblyPreviewElementState, assemblyPreviewMediaInstances, assemblyPreviewMediaUrl, assemblyPreviewSeekTarget, nextAssemblyPreviewEmission, requestAssemblyVideoFrame } from "../assembly/assemblyLivePreview.js";
import { createAssemblyPreviewCache, drawAssemblyLayer } from "../assembly/assemblyPreviewCache.js";
import { canvasIsNavigating, canvasNavigationEvent } from "../canvasNavigation.js";
import { startAssemblyClipDrag } from "../assembly/assemblyClipDrag.js";
import { assemblyLocalX, assemblySplitGuide, assemblyTimeAtClientX } from "../assembly/assemblyPointer.js";
import { assemblyRulerSpacing, assemblyZoomLabel, stepAssemblyZoom } from "../assembly/assemblyZoom.js";
import { assemblyOutputPortState } from "../assembly/assemblyPreview.js";
import { AssemblyDetailsPanel } from "./AssemblyDetailsPanel.jsx";
import { AssemblyFrameSizeControls } from "./AssemblyFrameSizeControls.jsx";
import { AssemblyMediaBin, assemblyMediaDragType } from "./AssemblyMediaBin.jsx";
import "../assembly/assembly.css";
import "../assembly/assemblyMediaBin.css";
import { NodeRow, OutputPortRow } from "./NodePorts.jsx";

const timelineGutterWidth = 106;
const graphPreviewCheckpointIntervalMs = 250;

export function AssemblyNodeBody({
  node,
  inputItems = [],
  inputPorts = [],
  outputPorts = [],
  onUpdate,
  onRun,
  onExtractFrame,
  onAddPreview,
  onProbeMedia,
  onRemoveMediaConnection,
  running,
  onConnectStart,
  onDisconnectInput,
  connectedPortKeys
}) {
  const initialState = React.useMemo(() => normalizeAssemblyState(node.data.assembly), [node.id]);
  const [timeline, setTimeline] = React.useState(initialState);
  const [playing, setPlaying] = React.useState(false);
  const [cachedFrames, setCachedFrames] = React.useState(0);
  const [probeStatus, setProbeStatus] = React.useState("");
  const [extractingFrame, setExtractingFrame] = React.useState(false);
  const [extractionError, setExtractionError] = React.useState("");
  const extractionPendingRef = React.useRef(false);
  const [dragTargetTrackId, setDragTargetTrackId] = React.useState("");
  const [replacementClipId, setReplacementClipId] = React.useState("");
  const [replacementError, setReplacementError] = React.useState("");
  const [draggingClipId, setDraggingClipId] = React.useState("");
  const [clipClipboard, setClipClipboard] = React.useState(null);
  const [splitGuide, setSplitGuide] = React.useState(null);
  const [clipSelection, setClipSelection] = React.useState(null);
  const [marquee, setMarquee] = React.useState(null);
  const historyRef = React.useRef(createAssemblyHistory(initialState));
  const timelineRef = React.useRef(initialState);
  const clockRef = React.useRef(null);
  const rootRef = React.useRef(null);
  const scrollRef = React.useRef(null);
  const trackAreaRef = React.useRef(null);
  const marqueeRef = React.useRef(null);
  const rulerRef = React.useRef(null);
  const canvasRef = React.useRef(null);
  const previewCacheRef = React.useRef(null);
  const canvasNavigatingRef = React.useRef(false);
  const pausedFrameDeferredRef = React.useRef(false);
  const mediaElementsRef = React.useRef(new Map());
  const mediaInstanceKeysRef = React.useRef(new Map());
  const mediaElementCallbacksRef = React.useRef(new Map());
  const onProbeMediaRef = React.useRef(onProbeMedia);
  const playingRef = React.useRef(false);
  const probedMediaRef = React.useRef(new Set());
  const lastPreviewEmitRef = React.useRef(null);
  const lastGraphPreviewCheckpointRef = React.useRef(0);
  const lastExternalStateRef = React.useRef(JSON.stringify(initialState));
  const clipDragCleanupRef = React.useRef(null);
  const scrubCleanupRef = React.useRef(null);
  const previewFailureRef = React.useRef("");
  const videoFrameCancelRef = React.useRef(new Map());
  const timelineScrubbingRef = React.useRef(false);

  const duration = assemblyDuration(timeline);
  const pixelsPerSecond = timeline.zoom;
  const viewportWidth = useAssemblyViewport(scrollRef);
  const timelineWidth = Math.max(760, duration * pixelsPerSecond + Math.max(80, viewportWidth - timelineGutterWidth));
  const timelineGridWidth = Math.max(8, assemblyRulerSpacing(duration, pixelsPerSecond, timeline.frameRate).minorStep * pixelsPerSecond);
  const selectedClipIds = new Set(marquee?.ids ?? getSelectedClipIds(timeline));
  const selected = selectedClipIds.size === 1 ? findClip(timeline, selectedClipIds.values().next().value) : null;
  const selectedMedia = selected ? timeline.media.find((item) => item.id === selected.clip.mediaId) : null;
  const selectedLinkGroupId = selected?.clip.linkGroupId || "";
  const binMedia = timeline.media.filter((media) => !media.derivedFromMediaId);
  const mediaProbeKey = timeline.media.map((media) => `${media.id}:${media.url}`).join("|");
  const previewMediaInstances = React.useMemo(() => assemblyPreviewMediaInstances(timeline), [timeline.media, timeline.tracks]);
  React.useLayoutEffect(() => {
    mediaInstanceKeysRef.current = new Map(previewMediaInstances.flatMap(({ key, clipIds }) => clipIds.map(id => [id, key])));
  }, [previewMediaInstances]);

  React.useEffect(() => {
    timelineRef.current = timeline;
  }, [timeline]);

  React.useEffect(() => {
    onProbeMediaRef.current = onProbeMedia;
  }, [onProbeMedia]);

  React.useEffect(() => () => {
    clipDragCleanupRef.current?.();
    scrubCleanupRef.current?.();
  }, []);
  React.useEffect(() => () => {
    videoFrameCancelRef.current.forEach((cancel) => cancel?.());
    videoFrameCancelRef.current.clear();
  }, []);
  React.useEffect(() => () => clearAssemblyLiveFrame(node.id), [node.id]);

  React.useEffect(() => {
    const cache = createAssemblyPreviewCache(setCachedFrames);
    previewCacheRef.current = cache;
    const canvas = rootRef.current?.closest(".node-canvas");
    let resumeFrame;
    const onNavigation = (event) => {
      const navigating = event.detail;
      canvasNavigatingRef.current = navigating;
      cache.setNavigating(navigating);
      cancelAnimationFrame(resumeFrame);
      if (!navigating && pausedFrameDeferredRef.current) {
        resumeFrame = requestAnimationFrame(() => {
          const current = timelineRef.current;
          renderCompositionFrame(current, current.playhead, true);
        });
      }
    };
    canvasNavigatingRef.current = canvasIsNavigating(canvas);
    cache.setNavigating(canvasNavigatingRef.current);
    canvas?.addEventListener(canvasNavigationEvent, onNavigation);
    cache.update(timelineRef.current, timelineRef.current.playhead, {});
    const unsubscribe = observeAssemblyLiveFrameDemand(node.id, cache.setEnabled);
    return () => {
      canvas?.removeEventListener(canvasNavigationEvent, onNavigation);
      cancelAnimationFrame(resumeFrame);
      unsubscribe();
      cache.dispose();
      previewCacheRef.current = null;
    };
  }, [node.id]);

  React.useEffect(() => {
    const external = normalizeAssemblyState(node.data.assembly);
    const serialized = JSON.stringify(external);
    if (serialized === lastExternalStateRef.current) return;
    lastExternalStateRef.current = serialized;
    historyRef.current.replace(external);
    timelineRef.current = external;
    setTimeline(external);
  }, [node.data.assembly]);

  React.useEffect(() => {
    const synced = syncAssemblyInputs(timelineRef.current, inputItems);
    if (JSON.stringify(synced) === JSON.stringify(timelineRef.current)) return;
    replaceTimeline(synced, true);
  }, [inputItems]);

  React.useEffect(() => {
    let canceled = false;
    let settled = false;
    const currentKeys = new Set(timeline.media.map((media) => [media.id, media.url].join(":")));
    for (const key of probedMediaRef.current) {
      if (!currentKeys.has(key)) probedMediaRef.current.delete(key);
    }
    const pending = timeline.media.filter((media) => {
      const probeKey = [media.id, media.url].join(":");
      return media.url && !media.derivedFromMediaId && !probedMediaRef.current.has(probeKey);
    });
    const probeMedia = onProbeMediaRef.current;
    if (!pending.length || typeof probeMedia !== "function") return undefined;
    pending.forEach((media) => probedMediaRef.current.add([media.id, media.url].join(":")));
    setProbeStatus(`Reading ${pending.length} source${pending.length === 1 ? "" : "s"}...`);

    Promise.allSettled(pending.map(async (media) => ({ media, result: await probeMedia(node, media) })))
      .then((results) => {
        if (canceled) return;
        settled = true;
        let next = timelineRef.current;
        let completed = 0;
        results.forEach((entry, index) => {
          if (entry.status !== "fulfilled" || !entry.value.result) {
            const failedMedia = pending[index];
            if (failedMedia) probedMediaRef.current.delete([failedMedia.id, failedMedia.url].join(":"));
            return;
          }
          const { media, result } = entry.value;
          if (!next.media.some((item) => item.id === media.id && item.url === media.url)) return;
          next = updateAssemblyMedia(next, media.id, { ...result, hasAudioKnown: true });
          next = ensureAssemblyEmbeddedAudioClips(next, media.id);
          completed += 1;
        });
        if (completed) replaceTimeline(next, true);
        setProbeStatus(results.some((entry) => entry.status === "rejected") ? "Some source details could not be read." : "");
      });

    return () => {
      canceled = true;
      if (!settled) pending.forEach((media) => probedMediaRef.current.delete([media.id, media.url].join(":")));
    };
  }, [node.id, mediaProbeKey]);

  React.useEffect(() => {
    const clock = new AssemblyPlaybackClock({
      duration,
      onTime: (time, playbackState) => {
        const current = timelineRef.current;
        const next = { ...current, playhead: time };
        timelineRef.current = next;
        setTimeline(next);
        syncMediaElements(next, time, playbackState === "playing");
        renderCompositionFrame(next, time);
      },
      onState: (state) => {
        const nextPlaying = state === "playing";
        playingRef.current = nextPlaying;
        setPlaying(nextPlaying);
        if (nextPlaying) {
          syncMediaElements(timelineRef.current, timelineRef.current.playhead, true);
        } else {
          pauseAllMedia();
          renderCompositionFrame(timelineRef.current, timelineRef.current.playhead, true);
          persistTimeline(timelineRef.current);
        }
      }
    });
    clock.seek(timelineRef.current.playhead);
    clockRef.current = clock;
    return () => {
      clock.dispose();
      playingRef.current = false;
      pauseAllMedia();
      clockRef.current = null;
    };
  }, [node.id]);

  React.useEffect(() => {
    clockRef.current?.setDuration(duration);
  }, [duration]);

  React.useEffect(() => {
    clockRef.current?.setLoopRange(timeline.inPoint, timeline.outPoint, timeline.loopInOut);
  }, [timeline.inPoint, timeline.outPoint, timeline.loopInOut]);

  React.useEffect(() => {
    const current = timelineRef.current;
    previewCacheRef.current?.update(current, current.playhead, {
      active: playingRef.current,
      reverse: clockRef.current?.rate < 0,
      scrubbing: timelineScrubbingRef.current
    });
  }, [timeline.tracks, timeline.media, timeline.frameRate, timeline.outputWidth, timeline.outputHeight]);

  React.useEffect(() => {
    syncMediaElements(timeline, timeline.playhead, playingRef.current);
    renderCompositionFrame(timeline, timeline.playhead, true);
  }, [timeline.media.length, timeline.tracks.length, timeline.outputWidth, timeline.outputHeight]);

  function persistTimeline(next) {
    const normalized = normalizeAssemblyState(next);
    lastExternalStateRef.current = JSON.stringify(normalized);
    onUpdate(node.id, { assembly: normalized });
  }

  function replaceTimeline(next, persist = false) {
    const normalized = normalizeAssemblyState(next);
    historyRef.current.replace(normalized);
    timelineRef.current = normalized;
    setTimeline(normalized);
    if (persist) persistTimeline(normalized);
  }

  function commitTimeline(next) {
    const normalized = historyRef.current.commit(next);
    timelineRef.current = normalized;
    setTimeline(normalized);
    persistTimeline(normalized);
    syncMediaElements(normalized, normalized.playhead, playingRef.current);
    renderCompositionFrame(normalized, normalized.playhead, true);
  }

  function undo() {
    setClipSelection(null);
    const next = historyRef.current.undo();
    timelineRef.current = next;
    setTimeline(next);
    persistTimeline(next);
    renderCompositionFrame(next, next.playhead, true);
  }

  function redo() {
    setClipSelection(null);
    const next = historyRef.current.redo();
    timelineRef.current = next;
    setTimeline(next);
    persistTimeline(next);
    renderCompositionFrame(next, next.playhead, true);
  }

  function seek(time, persist = false) {
    const fps = timelineRef.current.frameRate;
    time = Math.round(time * fps) / fps;
    if (clockRef.current) {
      clockRef.current.seek(time);
      if (persist) persistTimeline(timelineRef.current);
      return;
    }
    const nextTime = Math.max(0, Number(time) || 0);
    const next = setAssemblyPlayhead(timelineRef.current, nextTime);
    timelineRef.current = next;
    setTimeline(next);
    syncMediaElements(next, nextTime, playingRef.current);
    renderCompositionFrame(next, nextTime, true);
    if (persist) persistTimeline(next);
  }

  function togglePlayback() {
    rootRef.current?.focus({ preventScroll: true });
    if (playingRef.current) clockRef.current?.pause();
    else clockRef.current?.play();
  }

  async function extractPlayheadFrame() {
    if (extractionPendingRef.current || !onExtractFrame) return;
    extractionPendingRef.current = true;
    clockRef.current?.pause();
    const snapshot = normalizeAssemblyState(timelineRef.current);
    setExtractingFrame(true);
    setExtractionError("");
    try {
      const item = await onExtractFrame(node, snapshot, snapshot.playhead);
      if (item) commitTimeline(importAssemblyOutputItem(timelineRef.current, item, { prepend: true }));
    } catch (error) {
      setExtractionError(error.message || "Timeline frame extraction failed.");
    } finally {
      extractionPendingRef.current = false;
      setExtractingFrame(false);
    }
  }

  function toggleLoopInOut() {
    const current = timelineRef.current;
    const next = setAssemblyLoopInOut(current, !current.loopInOut);
    clockRef.current?.setLoopRange(next.inPoint, next.outPoint, next.loopInOut);
    commitTimeline(next);
    if (next.playhead !== current.playhead) clockRef.current?.seek(next.playhead);
  }

  function pauseAllMedia() {
    mediaElementsRef.current.forEach((element) => element?.pause?.());
  }

  function syncMediaElements(state, time, shouldPlay) {
    try {
      syncMediaElementsUnsafe(state, time, shouldPlay);
    } catch (error) {
      reportPreviewFailure("media sync", error);
    }
  }

  function syncMediaElementsUnsafe(state, time, shouldPlay) {
    const scrubbing = timelineScrubbingRef.current;
    const visualItems = assemblyActiveClips(state, time, "visual");
    const audioItems = scrubbing ? [] : assemblyActiveClips(state, time, "audio");
    const keys = mediaInstanceKeysRef.current;
    const activeByInstance = new Map(visualItems.map(item => [keys.get(item.id), { item, audible: false }]));
    audioItems.forEach(item => activeByInstance.set(keys.get(item.id), { item, audible: true }));
    mediaElementsRef.current.forEach((element, key) => {
      const active = activeByInstance.get(key);
      if (!active) {
        element.pause?.();
        return;
      }
      const { item, audible } = active;
      if ("muted" in element) element.muted = !audible;
      const sourceTime = assemblyClipSourceTime(item, time);
      const transportRate = shouldPlay ? clockRef.current?.rate ?? 1 : 1;
      const mediaRate = transportRate * assemblyClipPlaybackRate(item);
      const canPlayForward = shouldPlay && !item.reverse && mediaRate > 0 && mediaRate <= 16;
      if (canPlayForward && "playbackRate" in element && element.playbackRate !== mediaRate) element.playbackRate = mediaRate;
      // Reverse shuttle uses decoded seeks; let each seek finish before issuing another.
      const seekTarget = element.seeking && (scrubbing || (shouldPlay && transportRate !== 1 && !canPlayForward))
        ? null
        : assemblyPreviewSeekTarget(element, sourceTime, state.frameRate, canPlayForward);
      if (seekTarget !== null) {
        try {
          element.currentTime = seekTarget;
        } catch {
          // The media element may still be loading metadata.
        }
      }
      if (canPlayForward && element.paused) {
        const playback = element.play?.();
        playback?.catch?.(() => {});
      }
      if (!canPlayForward && !element.paused) element.pause?.();
    });
  }

  function renderCompositionFrame(state, time, force = false) {
    try {
      renderCompositionFrameUnsafe(state, time, force);
    } catch (error) {
      reportPreviewFailure("frame render", error);
    }
  }

  function renderCompositionFrameUnsafe(state, time, force = false) {
    const canvas = canvasRef.current;
    const context = canvas?.getContext?.("2d");
    if (!canvas || !context) return;
    const playing = playingRef.current;
    if (!playing && canvasNavigatingRef.current && lastPreviewEmitRef.current !== null) {
      pausedFrameDeferredRef.current = true;
      return;
    }
    const cached = previewCacheRef.current?.update(state, time, {
      active: playing,
      reverse: clockRef.current?.rate < 0,
      scrubbing: timelineScrubbingRef.current
    });
    const now = globalThis.performance?.now?.() || Date.now();
    const emission = nextAssemblyPreviewEmission(lastPreviewEmitRef.current, now, state.frameRate, force && !playing);
    if (!emission.emit) return;
    if (cached) {
      const height = Math.max(1, Math.round(640 * state.outputHeight / state.outputWidth));
      if (canvas.width !== 640) canvas.width = 640;
      if (canvas.height !== height) canvas.height = height;
      context.drawImage(cached, 0, 0, canvas.width, canvas.height);
      lastPreviewEmitRef.current = emission.scheduledAt;
      publishPreviewFrame(canvas, state, time, now, cached);
      return;
    }
    const layers = [...assemblyActiveClips(state, time, "visual")].reverse();
    const drawableLayers = layers.map((item) => {
      const element = mediaElementsRef.current.get(mediaInstanceKeysRef.current.get(item.id));
      const sourceTime = assemblyClipSourceTime(item, time);
      return {
        element,
        clip: item,
        ...assemblyPreviewElementState(item.media, element, sourceTime, state.frameRate,
          playingRef.current && (!item.reverse || clockRef.current?.rate !== 1))
      };
    });
    const renderableLayers = assemblyPlaybackPreviewLayers(drawableLayers);
    if (renderableLayers === null) return;

    const aspect = state.outputWidth / state.outputHeight;
    if (canvas.width !== 640) canvas.width = 640;
    const frameHeight = Math.max(1, Math.round(canvas.width / aspect));
    if (canvas.height !== frameHeight) canvas.height = frameHeight;
    context.fillStyle = "#000";
    context.fillRect(0, 0, canvas.width, canvas.height);

    renderableLayers.forEach(({ element, clip, width, height }) => {
      drawAssemblyLayer(context, element, clip, canvas.width, canvas.height, width, height, state.outputWidth, state.outputHeight);
    });

    lastPreviewEmitRef.current = emission.scheduledAt;
    publishPreviewFrame(canvas, state, time, now);
  }

  function publishPreviewFrame(canvas, state, time, now, cached) {
    const playing = playingRef.current;
    // Live playback sends the canvas directly. The first JPEG initializes viewers;
    // later checkpoints can wait while the user moves around the graph.
    const checkpoint = lastGraphPreviewCheckpointRef.current === 0 || (!canvasNavigatingRef.current &&
      (pausedFrameDeferredRef.current || now - lastGraphPreviewCheckpointRef.current >= graphPreviewCheckpointIntervalMs));
    let url = "";
    if (checkpoint || !playing) {
      try {
        url = cached?.src || canvas.toDataURL("image/jpeg", 0.72);
      } catch (error) {
        reportPreviewFailure("frame snapshot", error);
      }
    }
    publishAssemblyLiveFrame({ nodeId: node.id, url, canvas: playing ? canvas : null,
      frameTime: time, targetFrameRate: state.frameRate, emittedAt: now, decoded: Boolean(cached) });
    if (checkpoint && url) {
      pausedFrameDeferredRef.current = false;
      lastGraphPreviewCheckpointRef.current = now;
      onUpdate(node.id, { assemblyFrameUrl: url, assemblyFrameTime: time });
    }
  }

  function reportPreviewFailure(stage, error) {
    const message = String(error?.message || error || "Unknown preview error");
    const signature = `${stage}:${message}`;
    if (previewFailureRef.current === signature) return;
    previewFailureRef.current = signature;
    console.warn(`Timeline ${stage} failed without interrupting editing.`, error);
  }

  function handleMediaReady() {
    const current = timelineRef.current;
    syncMediaElements(current, current.playhead, playingRef.current);
    renderCompositionFrame(current, current.playhead, true);
  }

  function handleVideoMediaReady(clipId, element) {
    if (playingRef.current && clockRef.current?.rate < 0) {
      const current = timelineRef.current;
      renderCompositionFrame(current, current.playhead, true);
    } else handleMediaReady();
    videoFrameCancelRef.current.get(clipId)?.();
    const cancel = requestAssemblyVideoFrame(element, () => {
      videoFrameCancelRef.current.delete(clipId);
      renderCompositionFrame(timelineRef.current, timelineRef.current.playhead, true);
    });
    videoFrameCancelRef.current.set(clipId, cancel);
  }

  function beginTimelineScrub(event, preserveGrabOffset = false) {
    if (event.button !== 0) return;
    rootRef.current?.focus({ preventScroll: true });
    const ruler = rulerRef.current;
    if (!ruler) return;
    event.preventDefault();
    event.stopPropagation();
    if (playingRef.current) clockRef.current?.pause();
    scrubCleanupRef.current?.();
    timelineScrubbingRef.current = true;
    const captureTarget = event.currentTarget;
    const pointerId = event.pointerId;
    const pointerTime = (pointerEvent) => assemblyTimeAtClientX(ruler, pointerEvent.clientX, pixelsPerSecond);
    const grabOffset = preserveGrabOffset ? pointerTime(event) - timelineRef.current.playhead : 0;
    let frameId = null;
    let pendingTime = null;
    const flush = () => {
      frameId = null;
      if (pendingTime === null) return;
      const nextTime = pendingTime;
      pendingTime = null;
      seek(nextTime, false);
    };
    const update = (pointerEvent, immediate = false) => {
      pendingTime = pointerTime(pointerEvent) - grabOffset;
      if (immediate) {
        if (frameId !== null) window.cancelAnimationFrame(frameId);
        flush();
        return;
      }
      if (frameId === null) frameId = window.requestAnimationFrame(flush);
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", update);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel);
      if (frameId !== null) window.cancelAnimationFrame(frameId);
      frameId = null;
      pendingTime = null;
      try {
        captureTarget.releasePointerCapture?.(pointerId);
      } catch {
        // Pointer capture may already have ended outside the timeline.
      }
      timelineScrubbingRef.current = false;
      scrubCleanupRef.current = null;
      renderCompositionFrame(timelineRef.current, timelineRef.current.playhead, true);
    };
    const finish = (pointerEvent) => {
      update(pointerEvent, true);
      persistTimeline(timelineRef.current);
      cleanup();
    };
    const cancel = () => {
      flush();
      persistTimeline(timelineRef.current);
      cleanup();
    };
    scrubCleanupRef.current = cleanup;
    captureTarget.setPointerCapture?.(pointerId);
    update(event, true);
    window.addEventListener("pointermove", update);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", cancel);
  }

  function beginRulerScrub(event) {
    beginTimelineScrub(event);
  }

  function beginPlayheadScrub(event) {
    beginTimelineScrub(event, true);
  }

  function beginTrim(event, clipId, edge) {
    if (event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    rootRef.current?.focus({ preventScroll: true });
    const base = timelineRef.current;
    const found = findClip(base, clipId);
    const lane = event.currentTarget.closest(".assembly-track-lane");
    if (!found || found.track.locked || !lane) return;
    clipDragCleanupRef.current?.();
    selectClips([clipId]);
    const startState = timelineRef.current;
    const handle = event.currentTarget;
    const pointerId = event.pointerId;
    const startX = assemblyLocalX(lane, event.clientX);
    const boundary = edge === "left" ? found.clip.start : found.clip.start + found.clip.duration;
    let latest = startState;
    const move = (pointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return;
      const delta = (assemblyLocalX(lane, pointerEvent.clientX) - startX) / pixelsPerSecond;
      latest = trimAssemblyClip(startState, clipId, edge, boundary + delta, startState.ripple);
      timelineRef.current = latest;
      setTimeline(latest);
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel);
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
      clipDragCleanupRef.current = null;
    };
    const finish = (pointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return;
      cleanup();
      if (latest !== startState) commitTimeline(latest);
    };
    const cancel = (pointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return;
      cleanup();
      timelineRef.current = startState;
      setTimeline(startState);
    };
    handle.setPointerCapture(pointerId);
    clipDragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", cancel);
  }

  function beginSlip(event, clipId) {
    if (timeline.tool !== "slip" || event.button !== 0) return false;
    event.preventDefault();
    event.stopPropagation();
    const base = timelineRef.current;
    const startX = event.clientX;
    let latest = base;
    const move = (pointerEvent) => {
      latest = slipAssemblyClip(base, clipId, (pointerEvent.clientX - startX) / pixelsPerSecond);
      timelineRef.current = latest;
      setTimeline(latest);
    };
    const finish = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      commitTimeline(latest);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    return true;
  }

  function beginClipMove(event, clip, track) {
    const current = timelineRef.current;
    const ids = getSelectedClipIds(current);
    const movingSelection = ids.length > 1 && ids.includes(clip.id);
    if (event.button !== 0 || track.locked) return movingSelection;
    const groupMove = movingSelection ? createAssemblyClipGroupMove(current, ids, clip.id) : null;
    if (movingSelection && !groupMove) return true;

    clipDragCleanupRef.current?.();
    const startState = movingSelection ? current : setAssemblyView(current, { selectedClipId: clip.id });
    const media = startState.media.find((item) => item.id === clip.mediaId);
    const cleanup = startAssemblyClipDrag({
      event,
      clip,
      track,
      state: startState,
      media,
      pixelsPerSecond,
      scrollElement: scrollRef.current,
      snapStart: snapAssemblyClipMoveStart,
      moveClip: moveAssemblyClip,
      groupMove,
      onMove: (next, trackId) => {
        timelineRef.current = next;
        setTimeline(next);
        setDragTargetTrackId(trackId);
      },
      onFinish: (next, moved) => {
        clipDragCleanupRef.current = null;
        setDraggingClipId("");
        setDragTargetTrackId("");
        if (moved) commitTimeline(next);
        else if (!movingSelection) selectClips([clip.id]);
      },
      onCancel: (next) => {
        clipDragCleanupRef.current = null;
        setDraggingClipId("");
        setDragTargetTrackId("");
        replaceTimeline(next, false);
      }
    });
    if (!cleanup) return movingSelection;
    if (!movingSelection) setClipSelection(null);
    timelineRef.current = startState;
    setTimeline(startState);
    setDraggingClipId(clip.id);
    setDragTargetTrackId(track.id);
    clipDragCleanupRef.current = cleanup;
    return true;
  }

  function handleClipPointerDown(event, clip, track) {
    if (event.button !== 0) return;
    rootRef.current?.focus({ preventScroll: true });
    if (event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      const ids = getSelectedClipIds(timelineRef.current);
      selectClips(ids.includes(clip.id) ? ids.filter(id => id !== clip.id) : [...ids, clip.id]);
      return;
    }
    if (timeline.tool === "select" && beginClipMove(event, clip, track)) return;
    setClipSelection(null);
    if (timeline.tool === "slip" && beginSlip(event, clip.id)) return;
    const next = setAssemblyView(timelineRef.current, { selectedClipId: clip.id });
    timelineRef.current = next;
    setTimeline(next);
  }

  function handleClipClick(event, clip) {
    event.stopPropagation();
    if (event.shiftKey || timeline.tool !== "blade") return;
    const guide = assemblySplitGuide(event.currentTarget.parentElement, event.clientX, pixelsPerSecond, clip, timeline.frameRate);
    if (!guide) return;
    setSplitGuide(null);
    commitTimeline(splitAssemblyClip(timelineRef.current, clip.id, guide.time));
  }

  function getSelectedClipIds(state) {
    const primary = state.selectedClipId;
    if (clipSelection?.primary === primary) {
      const existing = new Set(state.tracks.flatMap(track => track.clips.map(clip => clip.id)));
      return clipSelection.ids.filter(id => existing.has(id));
    }
    return primary && findClip(state, primary) ? [primary] : [];
  }

  function selectClips(ids) {
    const primary = ids.at(-1) || "";
    const next = { ...timelineRef.current, selectedClipId: primary };
    setClipSelection(ids.length > 1 ? { primary, ids } : null);
    timelineRef.current = next;
    setTimeline(next);
  }

  function beginMarquee(event) {
    if (event.target !== event.currentTarget || event.button !== 0 || marqueeRef.current) return;
    rootRef.current?.focus({ preventScroll: true });
    if (timeline.tool !== "select") {
      seek(assemblyTimeAtClientX(event.currentTarget, event.clientX, pixelsPerSecond), true);
      return;
    }
    const area = trackAreaRef.current;
    if (!area) return;
    event.preventDefault();
    const bounds = area.getBoundingClientRect();
    const scaleX = bounds.width / area.offsetWidth || 1;
    const scaleY = bounds.height / area.offsetHeight || 1;
    const x = (event.clientX - bounds.left) / scaleX;
    const y = (event.clientY - bounds.top) / scaleY;
    marqueeRef.current = {
      pointerId: event.pointerId, x, y, scaleX, scaleY,
      clientX: event.clientX, clientY: event.clientY,
      time: assemblyTimeAtClientX(event.currentTarget, event.clientX, pixelsPerSecond),
      additive: event.shiftKey,
      base: event.shiftKey ? getSelectedClipIds(timelineRef.current) : []
    };
    area.setPointerCapture(event.pointerId);
  }

  function updateMarquee(event) {
    const drag = marqueeRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.box && Math.hypot(event.clientX - drag.clientX, event.clientY - drag.clientY) < 4) return;
    const area = trackAreaRef.current;
    const bounds = area.getBoundingClientRect();
    drag.clips ??= Array.from(area.querySelectorAll("[data-clip-id]"), element => {
      const rect = element.getBoundingClientRect();
      return {
        id: element.dataset.clipId,
        left: (rect.left - bounds.left) / drag.scaleX,
        right: (rect.right - bounds.left) / drag.scaleX,
        top: (rect.top - bounds.top) / drag.scaleY,
        bottom: (rect.bottom - bounds.top) / drag.scaleY
      };
    });
    const x = (event.clientX - bounds.left) / drag.scaleX;
    const y = (event.clientY - bounds.top) / drag.scaleY;
    const left = Math.min(x, drag.x), right = Math.max(x, drag.x);
    const top = Math.min(y, drag.y), bottom = Math.max(y, drag.y);
    const hits = drag.clips.filter(clip => clip.right >= left && clip.left <= right && clip.bottom >= top && clip.top <= bottom);
    drag.box = { left, top, width: right - left, height: bottom - top, ids: [...new Set([...drag.base, ...hits.map(clip => clip.id)])] };
    setMarquee(drag.box);
  }

  function finishMarquee(event, cancel = false) {
    const drag = marqueeRef.current;
    if (!drag || (event.pointerId !== undefined && drag.pointerId !== event.pointerId)) return;
    if (!cancel) updateMarquee(event);
    marqueeRef.current = null;
    setMarquee(null);
    const area = trackAreaRef.current;
    if (area?.hasPointerCapture(drag.pointerId)) area.releasePointerCapture(drag.pointerId);
    if (cancel) return;
    if (drag.box) selectClips(drag.box.ids);
    else {
      if (!drag.additive) selectClips([]);
      seek(drag.time, true);
    }
  }

  function handleClipPointerMove(event, clip) {
    if (timeline.tool !== "blade") return;
    const guide = assemblySplitGuide(event.currentTarget.parentElement, event.clientX, pixelsPerSecond, clip, timeline.frameRate);
    setSplitGuide((current) => {
      const next = guide ? { clipId: clip.id, ...guide } : null;
      if (current?.clipId === next?.clipId && current?.time === next?.time) return current;
      return next;
    });
  }

  function handleLaneDrop(event, trackId) {
    const mediaId = event.dataTransfer.getData(assemblyMediaDragType());
    if (!mediaId) return;
    event.preventDefault();
    event.stopPropagation();
    setDragTargetTrackId("");
    setReplacementClipId("");
    setReplacementError("");
    const targetClipId = event.target.closest?.(".assembly-clip[data-clip-id]")?.dataset.clipId;
    if ((event.ctrlKey || event.metaKey) && targetClipId) {
      const error = assemblyClipReplacementError(timelineRef.current, targetClipId, mediaId);
      if (error) { setReplacementError(error); return; }
      const next = replaceAssemblyClipMedia(timelineRef.current, targetClipId, mediaId);
      if (JSON.stringify(next) !== JSON.stringify(timelineRef.current)) commitTimeline(next);
      return;
    }
    const time = assemblyTimeAtClientX(event.currentTarget, event.clientX, pixelsPerSecond);
    commitTimeline(insertAssemblyMediaWithLinkedAudio(timelineRef.current, mediaId, trackId, time));
  }

  function handleMediaBinOutputDrop(item) {
    const current = timelineRef.current;
    const next = importAssemblyOutputItem(current, item);
    if (JSON.stringify(next) === JSON.stringify(current)) return false;
    commitTimeline(next);
    return true;
  }

  function handleMediaBinRemove(media) {
    const next = removeAssemblyMedia(timelineRef.current, media.id);
    if (next === timelineRef.current) return;
    if (clipClipboard?.clip?.mediaId === media.id) setClipClipboard(null);
    commitTimeline(next);
    if (media.linkedSource) onRemoveMediaConnection?.(node.id, media);
  }

  function selectTool(tool) {
    setSplitGuide(null);
    const next = setAssemblyView(timelineRef.current, { tool });
    replaceTimeline(next, true);
  }

  function zoomTimeline(direction) {
    const current = timelineRef.current;
    const nextZoom = stepAssemblyZoom(current.zoom, direction);
    if (nextZoom === current.zoom) return;

    const scroll = scrollRef.current;
    let anchorTime = current.playhead;
    let anchorViewportX = timelineGutterWidth;
    if (scroll) {
      const playheadX = timelineGutterWidth + current.playhead * current.zoom;
      const viewportLeft = scroll.scrollLeft;
      const viewportRight = viewportLeft + scroll.clientWidth;
      const anchorX = playheadX >= viewportLeft && playheadX <= viewportRight
        ? playheadX
        : viewportLeft + scroll.clientWidth / 2;
      anchorTime = Math.max(0, (anchorX - timelineGutterWidth) / current.zoom);
      anchorViewportX = anchorX - viewportLeft;
    }

    replaceTimeline(setAssemblyView(current, { zoom: nextZoom }), true);
    if (scroll) {
      window.requestAnimationFrame(() => {
        scroll.scrollLeft = Math.max(0, timelineGutterWidth + anchorTime * nextZoom - anchorViewportX);
      });
    }
  }

  function jumpToMarker(time) {
    if (time === null || time === undefined) return;
    rootRef.current?.focus({ preventScroll: true });
    seek(time, true);
  }

  function copySelectedClip() {
    if (getSelectedClipIds(timelineRef.current).length !== 1) return false;
    const clipboard = createAssemblyClipClipboard(timelineRef.current);
    if (!clipboard) return false;
    setClipClipboard(clipboard);
    return true;
  }

  function pasteCopiedClip() {
    if (!clipClipboard) return false;
    const current = timelineRef.current;
    const next = pasteAssemblyClip(current, clipClipboard, current.playhead);
    if (next === current) return false;
    setClipSelection(null);
    commitTimeline(next);
    return true;
  }

  function deleteSelectedClips() {
    const current = timelineRef.current;
    const ids = getSelectedClipIds(current).sort((a, b) => findClip(current, b).clip.start - findClip(current, a).clip.start);
    const next = ids.reduce((state, id) => findClip(state, id) ? removeAssemblyClip(state, id, current.ripple) : state, current);
    if (ids.every(id => findClip(next, id))) return;
    const remaining = ids.filter(id => findClip(next, id));
    const primary = remaining.at(-1) || "";
    setClipSelection(remaining.length > 1 ? { primary, ids: remaining } : null);
    commitTimeline({ ...next, selectedClipId: primary });
  }

  function previewSelectedClip(patch) {
    const clipId = timelineRef.current.selectedClipId;
    if (!clipId) return;
    const next = updateAssemblyClip(timelineRef.current, clipId, patch);
    timelineRef.current = next;
    setTimeline(next);
    syncMediaElements(next, next.playhead, playingRef.current);
    renderCompositionFrame(next, next.playhead, true);
  }

  function updateSelectedClip(patch) {
    const clipId = timelineRef.current.selectedClipId;
    if (!clipId) return;
    commitTimeline(updateAssemblyClip(timelineRef.current, clipId, patch));
  }

  function previewRetimeSelectedClip(speed) {
    const clipId = timelineRef.current.selectedClipId;
    if (!clipId) return;
    const next = retimeAssemblyClip(timelineRef.current, clipId, speed, timelineRef.current.ripple);
    timelineRef.current = next;
    setTimeline(next);
    syncMediaElements(next, next.playhead, playingRef.current);
    renderCompositionFrame(next, next.playhead, true);
  }

  function retimeSelectedClip(speed) {
    const clipId = timelineRef.current.selectedClipId;
    if (!clipId) return;
    commitTimeline(retimeAssemblyClip(timelineRef.current, clipId, speed, timelineRef.current.ripple));
  }

  function handleKeyDown(event) {
    if (event.target.closest("input, textarea, select")) return;
    if (marqueeRef.current) {
      if (event.key === "Escape") finishMarquee(event, true);
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const modifier = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (!modifier && !event.altKey && !event.shiftKey && (key === "j" || key === "k" || key === "l")) {
      if (event.isComposing || event.target.isContentEditable) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) {
        if (key === "k") clockRef.current?.pause();
        else clockRef.current?.shuttle(key === "j" ? -1 : 1);
      }
      return;
    }
    if (modifier && key === "c") {
      event.preventDefault();
      event.stopPropagation();
      copySelectedClip();
      return;
    }
    if (modifier && key === "v") {
      event.preventDefault();
      event.stopPropagation();
      pasteCopiedClip();
      return;
    }
    if (modifier && key === "z") {
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey) redo();
      else undo();
      return;
    }
    if (!modifier && !event.altKey && event.key.toLowerCase() === "i") {
      event.preventDefault();
      commitTimeline(setAssemblyInPoint(timelineRef.current));
      return;
    }
    if (!modifier && !event.altKey && event.key.toLowerCase() === "o") {
      event.preventDefault();
      commitTimeline(setAssemblyOutPoint(timelineRef.current));
      return;
    }
    if (!modifier && !event.altKey && event.key === "{" && timelineRef.current.inPoint !== null) {
      event.preventDefault();
      jumpToMarker(timelineRef.current.inPoint);
      return;
    }
    if (!modifier && !event.altKey && event.key === "}" && timelineRef.current.outPoint !== null) {
      event.preventDefault();
      jumpToMarker(timelineRef.current.outPoint);
      return;
    }
    if (event.code === "Space" && !event.target.closest("button")) {
      event.preventDefault();
      togglePlayback();
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      event.stopPropagation();
      deleteSelectedClips();
      return;
    }
    if (event.key.toLowerCase() === "s" && selected) {
      event.preventDefault();
      commitTimeline(splitAssemblyClip(timelineRef.current, timeline.selectedClipId, timeline.playhead));
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      seek(timeline.playhead + (event.key === "ArrowLeft" ? -1 : 1) * assemblyFrameDuration(timeline), true);
    }
  }

  return (
    <div
      ref={rootRef}
      onDragEndCapture={() => { setDragTargetTrackId(""); setReplacementClipId(""); }}
      className="node-body assembly-node-body nowheel"
      style={{ "--assembly-bin-width": `${timeline.mediaBinWidth}px` }}
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      <div className="assembly-port-strip assembly-node-drag-surface">
        <div className="assembly-output-ports">
          {outputPorts.map((port) => (
            <OutputPortRow
              key={port.id}
              node={node}
              port={{
                ...port,
                ...assemblyOutputPortState(port.id, node.data.resultUrl)
              }}
              onConnectStart={onConnectStart}
              onDisconnectInput={onDisconnectInput}
              align="right"
              connectedPortKeys={connectedPortKeys}
            />
          ))}
        </div>
      </div>

      <AssemblyMediaBin
        media={binMedia}
        width={timeline.mediaBinWidth}
        onWidthChange={(width, persist) => replaceTimeline(setAssemblyView(timelineRef.current, { mediaBinWidth: width }), persist)}
        onOutputDrop={handleMediaBinOutputDrop}
        onRemove={handleMediaBinRemove}
        connectionControls={(
          <div className="assembly-input-ports">
            {inputPorts.map((port) => (
              <NodeRow key={port.id} label={port.label} inputPort={port} node={node} onConnectStart={onConnectStart} onDisconnectInput={onDisconnectInput} connectedPortKeys={connectedPortKeys}>
                <button type="button" className={inputItems.some((item) => item.sourcePortTarget === port.id) ? "connected-field" : ""}>
                  {inputItems.filter((item) => item.sourcePortTarget === port.id).length || "Add"}
                </button>
              </NodeRow>
            ))}
          </div>
        )}
      />

      <AssemblyDetailsPanel
        selection={selected}
        selectionCount={selectedClipIds.size}
        media={selectedMedia}
        frameRate={timeline.frameRate}
        onPreviewUpdate={previewSelectedClip}
        onUpdate={updateSelectedClip}
        onPreviewRetime={previewRetimeSelectedClip}
        onRetime={retimeSelectedClip}
      />

      <div className="assembly-toolbar nodrag" onPointerDown={(event) => event.stopPropagation()}>
        <div className="assembly-tool-group" role="toolbar" aria-label="Timeline edit tools">
          <IconButton active={timeline.tool === "select"} title="Select and move clips" onClick={() => selectTool("select")}><MousePointer2 size={14} /></IconButton>
          <IconButton active={timeline.tool === "blade"} title="Split clips" onClick={() => selectTool("blade")}><Scissors size={14} /></IconButton>
          <IconButton title="Split selected clip at playhead" disabled={!selected} onClick={() => commitTimeline(splitAssemblyClip(timelineRef.current, timeline.selectedClipId, timeline.playhead))}><PanelLeftDashed size={14} /></IconButton>
          <IconButton active={timeline.tool === "slip"} title="Slip clip source timing" onClick={() => selectTool("slip")}><span className="assembly-slip-icon">Slip</span></IconButton>
          <IconButton active={timeline.ripple} title="Ripple trim and delete" onClick={() => replaceTimeline(setAssemblyView(timelineRef.current, { ripple: !timeline.ripple }), true)}><span className="assembly-ripple-icon">Ripple</span></IconButton>
        </div>
        <div className="assembly-tool-group">
          <IconButton title="Undo" disabled={!historyRef.current.canUndo()} onClick={undo}><Undo2 size={14} /></IconButton>
          <IconButton title="Redo" disabled={!historyRef.current.canRedo()} onClick={redo}><Redo2 size={14} /></IconButton>
          <IconButton title="Copy selected clip (Ctrl/Cmd+C)" disabled={!selected} onClick={copySelectedClip}><Copy size={14} /></IconButton>
          <IconButton title="Paste clip at playhead (Ctrl/Cmd+V)" disabled={!clipClipboard} onClick={pasteCopiedClip}><ClipboardPaste size={14} /></IconButton>
          <IconButton title={selectedClipIds.size > 1 ? "Delete selected clips (Delete/Backspace)" : "Delete selected clip (Delete/Backspace)"} disabled={!selectedClipIds.size} onClick={deleteSelectedClips}><Trash2 size={14} /></IconButton>
        </div>
        <div className="assembly-marker-tools" role="toolbar" aria-label="Timeline range markers">
          <IconButton active={timeline.inPoint !== null} title="Set In point" onClick={() => commitTimeline(setAssemblyInPoint(timelineRef.current))}><BetweenHorizontalStart size={14} /></IconButton>
          <IconButton active={timeline.outPoint !== null} title="Set Out point" onClick={() => commitTimeline(setAssemblyOutPoint(timelineRef.current))}><BetweenHorizontalEnd size={14} /></IconButton>
          <IconButton title="Set In/Out to selected clip" disabled={!selected} onClick={() => commitTimeline(setAssemblyInOutToSelectedClip(timelineRef.current))}><SquareDashed size={14} /></IconButton>
          <IconButton title="Go to In point" disabled={timeline.inPoint === null} onClick={() => jumpToMarker(timeline.inPoint)}><span className="assembly-marker-jump">{"{"}</span></IconButton>
          <IconButton title="Go to Out point" disabled={timeline.outPoint === null} onClick={() => jumpToMarker(timeline.outPoint)}><span className="assembly-marker-jump">{"}"}</span></IconButton>
          <IconButton title="Clear In and Out points" disabled={timeline.inPoint === null && timeline.outPoint === null} onClick={() => commitTimeline(clearAssemblyInOut(timelineRef.current))}><FlagOff size={14} /></IconButton>
        </div>
          <div className="assembly-transport" title="Timeline shortcuts: J reverse, K pause, L forward. Tap J or L again to shuttle faster.">
          <IconButton active={timeline.loopInOut} title="Loop playback between In and Out" disabled={timeline.inPoint === null || timeline.outPoint === null || timeline.outPoint <= timeline.inPoint} onClick={toggleLoopInOut}><Repeat2 size={15} /></IconButton>
          <IconButton title={playing ? "Pause" : "Play"} onClick={togglePlayback}>{playing ? <Pause size={15} /> : <Play size={15} />}</IconButton>
          <IconButton title="Add connected Preview" onClick={() => onAddPreview(node)}><MonitorPlay size={15} /></IconButton>
          <time>{formatTimecode(timeline.playhead, timeline.frameRate)}</time>
          <span className="assembly-frame-number" aria-label="Timeline frame number" title="Frame index from the start of the timeline (first frame is 0)">Frame {Math.round(timeline.playhead * Math.max(1, Math.round(timeline.frameRate)))}</span>
          <span>/ {formatTimecode(duration, timeline.frameRate)}</span>
          {cachedFrames > 0 && <small className="assembly-cache-count" title="Decoded frames ready for Live Preview">{cachedFrames} cached</small>}
        </div>
        <div className="assembly-track-actions">
          <button type="button" onClick={() => commitTimeline(addAssemblyTrack(timelineRef.current, "video"))}><Plus size={13} /> Video</button>
          <button type="button" onClick={() => commitTimeline(addAssemblyTrack(timelineRef.current, "audio"))}><Plus size={13} /> Audio</button>
        </div>
      </div>

      <div ref={scrollRef} className="assembly-timeline-scroll nodrag nowheel nokey" onPointerDown={(event) => event.stopPropagation()} onWheel={(event) => event.stopPropagation()}>
        <div ref={trackAreaRef} className="assembly-timeline" style={{ width: timelineGutterWidth + timelineWidth }}
          onPointerMove={updateMarquee} onPointerUp={event => finishMarquee(event)}
          onPointerCancel={event => finishMarquee(event, true)} onLostPointerCapture={event => finishMarquee(event, true)}>
          <div className="assembly-ruler-row">
            <div className="assembly-ruler-gutter">Tracks</div>
            <div ref={rulerRef} className="assembly-ruler" style={{ width: timelineWidth }} onPointerDown={beginRulerScrub}>
              {rulerTicks(duration, pixelsPerSecond, timeline.frameRate).map((tick) => (
                <span key={tick.time} className={tick.major ? "major" : ""} style={{ left: tick.time * pixelsPerSecond }}>
                  {tick.major ? <i>{formatRulerTime(tick.time)}</i> : null}
                </span>
              ))}
            </div>
          </div>
          {timeline.tracks.map((track, trackIndex) => (
            <div key={track.id} className={`assembly-track-row ${track.type}`}>
              <div className="assembly-track-header">
                <strong title={track.name}>{track.name}</strong>
                <div className="assembly-track-actions-row">
                  {track.type !== "audio" && (
                    <IconButton title={track.hidden ? "Show track" : "Hide track"} onClick={() => commitTimeline(updateAssemblyTrack(timelineRef.current, track.id, { hidden: !track.hidden }))}>
                      {track.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
                    </IconButton>
                  )}
                  <IconButton title={`Solo ${track.name}`} pressed={timeline.soloTrackId === track.id}
                    active={timeline.soloTrackId === track.id} onClick={() => {
                      const current = timelineRef.current;
                      commitTimeline(setAssemblyView(current, { soloTrackId: current.soloTrackId === track.id ? "" : track.id }));
                    }}>S</IconButton>
                  <IconButton title={track.muted ? "Unmute track" : "Mute track"} onClick={() => commitTimeline(updateAssemblyTrack(timelineRef.current, track.id, { muted: !track.muted }))}>
                    {track.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
                  </IconButton>
                  <IconButton title={track.locked ? "Unlock track" : "Lock track"} onClick={() => commitTimeline(updateAssemblyTrack(timelineRef.current, track.id, { locked: !track.locked }))}>
                    {track.locked ? <Lock size={12} /> : <Unlock size={12} />}
                  </IconButton>
                  {track.type === "video" && <>
                    <IconButton title={`Move ${track.name} up`} disabled={timeline.tracks[trackIndex - 1]?.type !== "video"} onClick={() => commitTimeline(moveAssemblyVideoTrack(timelineRef.current, track.id, -1))}><ChevronUp size={13} /></IconButton>
                    <IconButton title={`Move ${track.name} down`} disabled={timeline.tracks[trackIndex + 1]?.type !== "video"} onClick={() => commitTimeline(moveAssemblyVideoTrack(timelineRef.current, track.id, 1))}><ChevronDown size={13} /></IconButton>
                  </>}
                </div>
              </div>
              <div
                className={`assembly-track-lane ${dragTargetTrackId === track.id ? "is-drop-target" : ""}`}
                data-track-id={track.id}
                style={{ width: timelineWidth, "--assembly-second-width": `${timelineGridWidth}px` }}
                onDragOver={(event) => {
                  if (!Array.from(event.dataTransfer.types || []).includes(assemblyMediaDragType())) return;
                  event.preventDefault();
                  event.stopPropagation();
                  event.dataTransfer.dropEffect = "copy";
                  const targetClipId = (event.ctrlKey || event.metaKey) ? event.target.closest?.(".assembly-clip[data-clip-id]")?.dataset.clipId || "" : "";
                  setReplacementClipId(targetClipId);
                  setDragTargetTrackId(targetClipId ? "" : track.id);
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) { setDragTargetTrackId(""); setReplacementClipId(""); }
                }}
                onDragEnd={() => { setDragTargetTrackId(""); setReplacementClipId(""); }}
                onDrop={(event) => handleLaneDrop(event, track.id)}
                onPointerDown={beginMarquee}
              >
                {track.clips.map((clip) => {
                  const media = timeline.media.find((item) => item.id === clip.mediaId);
                  if (!media) return null;
                  return (
                    <div
                      key={clip.id}
                      data-clip-id={clip.id}
                      className={`assembly-clip ${media.type} ${selectedClipIds.has(clip.id) ? "selected" : ""} ${selectedLinkGroupId && selectedLinkGroupId === clip.linkGroupId ? "linked-selected" : ""} ${timeline.tool === "blade" ? "blade-ready" : ""} ${timeline.tool === "slip" ? "slip-ready" : ""} ${draggingClipId && selectedClipIds.has(clip.id) ? "dragging" : ""} ${replacementClipId === clip.id ? "is-replace-target" : ""}`}
                      style={{ left: clip.start * pixelsPerSecond, width: Math.max(10, clip.duration * pixelsPerSecond), "--assembly-waveform": media.waveformUrl ? `url("${displayMediaUrl(media.waveformUrl)}")` : "none" }}
                      onPointerDown={(event) => handleClipPointerDown(event, clip, track)}
                      onPointerMove={(event) => handleClipPointerMove(event, clip)}
                      onPointerLeave={() => setSplitGuide((current) => current?.clipId === clip.id ? null : current)}
                      onClick={(event) => handleClipClick(event, clip)}
                      title={`${media.label}\n${formatTimecode(clip.duration, timeline.frameRate)}`}
                    >
                      <button type="button" className="assembly-trim-handle left" aria-label="Trim clip start" title="Drag to trim the head" disabled={track.locked || timeline.tool === "blade"} onPointerDown={(event) => beginTrim(event, clip.id, "left")} />
                      <span>{media.label}</span>
                      <small>{formatClipDuration(clip.duration)}{clip.speed !== 100 ? ` | ${clip.speed}%` : ""}{clip.reverse ? " | R" : ""}</small>
                      {timeline.tool === "blade" && splitGuide?.clipId === clip.id ? (
                        <div className="assembly-split-guide" style={{ left: splitGuide.left }} aria-hidden="true">
                          <i>{formatTimecode(splitGuide.time, timeline.frameRate)}</i>
                        </div>
                      ) : null}
                      <button type="button" className="assembly-trim-handle right" aria-label="Trim clip end" title="Drag to trim the tail" disabled={track.locked || timeline.tool === "blade"} onPointerDown={(event) => beginTrim(event, clip.id, "right")} />
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          {marquee && <div className="assembly-selection-marquee" aria-hidden="true" style={{ left: marquee.left, top: marquee.top, width: marquee.width, height: marquee.height }} />}
          {timeline.inPoint !== null && timeline.outPoint !== null && timeline.outPoint >= timeline.inPoint ? (
            <div
              className="assembly-marked-range"
              style={{
                left: timelineGutterWidth + timeline.inPoint * pixelsPerSecond,
                width: Math.max(1, (timeline.outPoint - timeline.inPoint) * pixelsPerSecond)
              }}
              aria-hidden="true"
            />
          ) : null}
          {timeline.inPoint !== null ? (
            <div className="assembly-range-marker in" style={{ left: timelineGutterWidth + timeline.inPoint * pixelsPerSecond }} aria-hidden="true"><span>I</span></div>
          ) : null}
          {timeline.outPoint !== null ? (
            <div className="assembly-range-marker out" style={{ left: timelineGutterWidth + timeline.outPoint * pixelsPerSecond }} aria-hidden="true"><span>O</span></div>
          ) : null}
          <div
            className="assembly-playhead"
            style={{ left: timelineGutterWidth + timeline.playhead * pixelsPerSecond }}
            role="slider"
            tabIndex={0}
            aria-label="Timeline playhead"
            aria-valuemin={0}
            aria-valuemax={duration}
            aria-valuenow={timeline.playhead}
            aria-valuetext={formatTimecode(timeline.playhead, timeline.frameRate)}
            title="Drag to scrub"
            onPointerDown={beginPlayheadScrub}
          >
            <i />
          </div>
        </div>
      </div>

      <div className="assembly-footer nodrag" onPointerDown={(event) => event.stopPropagation()}>
        <div className="assembly-footer-controls">
          <div className="assembly-selection-status">
            {selected && selectedMedia ? (
              <><strong>{selectedMedia.label}</strong><span>In {formatClipDuration(selected.clip.sourceIn)} / {formatClipDuration(selected.clip.duration)} | {assemblyMediaTechnicalReadout(selectedMedia)}</span></>
            ) : <span>{selectedClipIds.size > 1 ? `${selectedClipIds.size} clips selected` : timeline.media.length ? "Select a clip to edit" : "Connect video, audio, or still nodes to begin"}</span>}
            {probeStatus && <small>{probeStatus}</small>}
            {extractionError && <small role="alert">{extractionError}</small>}
            {replacementError && <small role="alert">{replacementError}</small>}
          </div>
          <div className="assembly-zoom-control" role="toolbar" aria-label="Timeline zoom">
            <IconButton title="Zoom out" onClick={() => zoomTimeline(-1)}><Minus size={14} /></IconButton>
            <IconButton title="Fit Timeline" onClick={() => { replaceTimeline(setAssemblyView(timelineRef.current, { zoom: fitAssemblyZoom(duration, scrollRef.current?.clientWidth || 900, timelineGutterWidth) }), true); requestAnimationFrame(() => { if (scrollRef.current) scrollRef.current.scrollLeft = 0; }); }}><BetweenHorizontalStart size={14} /></IconButton>
            <span className="assembly-zoom-readout">{assemblyZoomLabel(timeline.zoom)}</span>
            <IconButton title="Zoom in" onClick={() => zoomTimeline(1)}><Plus size={14} /></IconButton>
          </div>
          <AssemblyFrameSizeControls width={timeline.outputWidth} height={timeline.outputHeight}
            onChange={patch => commitTimeline(setAssemblyView(timelineRef.current, patch))} />
          <label><span>FPS</span><input type="number" min="1" max="120" value={timeline.frameRate} onChange={(event) => replaceTimeline(setAssemblyView(timelineRef.current, { frameRate: Number(event.target.value) }), true)} /></label>
          <label title="Include unmuted timeline audio in rendered outputs">
            <input type="checkbox" style={{ width: "auto" }} checked={timeline.renderAudio} disabled={running}
              onChange={(event) => commitTimeline(setAssemblyView(timelineRef.current, { renderAudio: event.target.checked }))} />
            <span>Include audio</span>
          </label>
        </div>
        <div className="assembly-footer-actions">
          <button type="button" className="run-node-button assembly-render-button" disabled={running || extractingFrame || !onExtractFrame || !timeline.media.length} onClick={extractPlayheadFrame}>
            {extractingFrame ? "Extracting..." : "Extract Frame"}
          </button>
          <button type="button" className="run-node-button assembly-render-button" disabled={running || extractingFrame || !timeline.media.length} onClick={() => onRun({ ...node, data: { ...node.data, assembly: timelineRef.current } })}>
            {running ? "Rendering..." : timeline.inPoint !== null && timeline.outPoint !== null && timeline.outPoint > timeline.inPoint ? "Render In to Out" : "Render Timeline"}
          </button>
        </div>
      </div>

      <canvas ref={canvasRef} className="assembly-frame-canvas" aria-hidden="true" />
      <div className="assembly-media-pool" aria-hidden="true">
        {previewMediaInstances.map(({ key, media }) => media.type === "image" ? (
          <img key={key} ref={mediaElementCallback(key)} crossOrigin="anonymous" src={displayMediaUrl(media.url)} alt="" onLoad={handleMediaReady} />
        ) : media.type === "video" ? (
          <video key={key} ref={mediaElementCallback(key)} crossOrigin="anonymous" src={assemblyPreviewMediaUrl(media)} preload="metadata" playsInline
            onLoadedMetadata={handleMediaReady}
            onLoadedData={event => handleVideoMediaReady(key, event.currentTarget)}
            onSeeked={event => handleVideoMediaReady(key, event.currentTarget)}
            onError={event => {
              const original = displayMediaUrl(media.url);
              if (event.currentTarget.getAttribute("src") !== original) event.currentTarget.src = original;
            }}
          />
        ) : (
          <audio key={key} ref={mediaElementCallback(key)} crossOrigin="anonymous" src={displayMediaUrl(media.url)} preload="metadata" onLoadedMetadata={handleMediaReady} />
        ))}
      </div>
    </div>
  );

  function mediaElementCallback(clipId) {
    // Ref churn must not cancel a pending decoded-frame notification on each
    // playhead/graph update. Only a real media unmount should do that.
    if (!mediaElementCallbacksRef.current.has(clipId)) {
      mediaElementCallbacksRef.current.set(clipId, (element) => rememberMediaElement(clipId, element));
    }
    return mediaElementCallbacksRef.current.get(clipId);
  }

  function rememberMediaElement(clipId, element) {
    if (element) mediaElementsRef.current.set(clipId, element);
    else {
      mediaElementsRef.current.delete(clipId);
      mediaElementCallbacksRef.current.delete(clipId);
      videoFrameCancelRef.current.get(clipId)?.();
      videoFrameCancelRef.current.delete(clipId);
    }
  }
}

function IconButton({ active = false, disabled = false, title, pressed, onClick, children }) {
  return <button type="button" className={`assembly-icon-button ${active ? "active" : ""}`} disabled={disabled} title={title} aria-label={title} aria-pressed={pressed} onClick={onClick}>{children}</button>;
}

function findClip(state, clipId) {
  for (const track of state.tracks) {
    const clip = track.clips.find((item) => item.id === clipId);
    if (clip) return { track, clip };
  }
  return null;
}

function rulerTicks(duration, pixelsPerSecond, frameRate) {
  const { majorStep, minorStep } = assemblyRulerSpacing(duration, pixelsPerSecond, frameRate);
  const count = Math.ceil(duration / minorStep);
  return Array.from({ length: count + 1 }, (_, index) => {
    const time = index * minorStep;
    return { time, major: Math.abs(time / majorStep - Math.round(time / majorStep)) < 0.001 };
  });
}

function formatRulerTime(seconds) {
  const value = Math.max(0, Number(seconds) || 0);
  if (value < 1) return `${value.toFixed(2)}s`;
  const totalSeconds = Math.floor(value);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const remainder = totalSeconds % 60;
  if (hours) return `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
  return minutes ? `${minutes}:${String(remainder).padStart(2, "0")}` : `${remainder}s`;
}

function formatTimecode(seconds, frameRate) {
  const fps = Math.max(1, Math.round(Number(frameRate) || 24));
  const totalFrames = Math.max(0, Math.round((Number(seconds) || 0) * fps));
  const frames = totalFrames % fps;
  const totalSeconds = Math.floor(totalFrames / fps);
  const secs = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const mins = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);
  return [hours, mins, secs, frames].map((value) => String(value).padStart(2, "0")).join(":");
}

function formatClipDuration(seconds) {
  const value = Math.max(0, Number(seconds) || 0);
  return value < 10 ? `${value.toFixed(2)}s` : `${value.toFixed(1)}s`;
}
