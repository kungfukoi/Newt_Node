// Hover-scrub: move the mouse across a paused clip on the canvas and it seeks to that point (left edge = start,
// right edge = end), with a vertical playhead line and a time label following the pointer. Disabled while the clip is
// playing, while a mouse button is held, and over the player's own control bar (so the normal seek bar still works).
// Applies to players with controls inside a node card.

import { canvasIsNavigating, canvasNavigationEvent } from "./canvasNavigation.js";
import { canvasPreference } from "./canvasPreferences.js";
export const controlsBarHeight = 44;
export const videoHoverReadyEvent = "newtnode:video-hover-ready";

// Pure helper: the time to show for a mouse position over a video's on-screen rectangle, or null when scrubbing is off.
export function scrubTime({ rect, x, y, duration, paused, buttons = 0, controlsHeight = controlsBarHeight }) {
  if (!paused || buttons || !(duration > 0) || !Number.isFinite(duration) || !rect.width) return null;
  if (y > rect.bottom - controlsHeight || y < rect.top) return null;
  const fraction = Math.min(1, Math.max(0, (x - rect.left) / rect.width));
  return fraction * duration;
}

export function formatClock(seconds) {
  const total = Math.max(0, seconds || 0);
  const whole = Math.floor(total);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}.${String(Math.floor((total - whole) * 10))}`;
}

// The player under the pointer. Looks through the node card rather than trusting event.target, so an invisible
// overlay on top of the video does not hide it.
export function videoUnderPointer(event) {
  const target = event.target;
  if (!target) return null;
  if (target.tagName === "VIDEO") return target.controls && target.closest?.(".node-card") ? target : null;
  const card = target.closest?.(".node-card");
  if (!card) return null;
  for (const video of card.querySelectorAll("video[controls]")) {
    const r = video.getBoundingClientRect();
    if (event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom) return video;
  }
  return null;
}

function domOverlay() {
  let line = null, label = null;
  const build = () => {
    line = document.createElement("div");
    line.setAttribute("aria-hidden", "true");
    line.style.cssText = "position:fixed;width:2px;margin-left:-1px;background:#ffd84a;box-shadow:0 0 6px rgba(255,216,74,.9);pointer-events:none;z-index:2147483000;display:none;";
    label = document.createElement("div");
    label.style.cssText = "position:absolute;top:-20px;left:50%;transform:translateX(-50%);padding:1px 6px;border-radius:8px;background:rgba(20,20,20,.9);color:#ffd84a;font:600 11px/16px system-ui,sans-serif;white-space:nowrap;";
    line.appendChild(label);
    document.body.appendChild(line);
  };
  return {
    show({ rect, x, time, duration, controlsHeight }) {
      if (!line) build();
      const top = rect.top, bottom = rect.bottom - controlsHeight;
      line.style.left = `${Math.min(rect.right, Math.max(rect.left, x))}px`;
      line.style.top = `${top}px`;
      line.style.height = `${Math.max(0, bottom - top)}px`;
      label.textContent = `${formatClock(time)} / ${formatClock(duration)}`;
      line.style.display = "block";
    },
    hide() { if (line) line.style.display = "none"; },
    destroy() { line?.remove(); line = null; label = null; }
  };
}

export function installVideoHoverScrub(target = document, { overlay = domOverlay() } = {}) {
  if (target.__newtHoverScrub) return target.__newtHoverScrub;
  let pending = null;
  let activeVideo = null;
  const cancelPending = () => {
    if (!pending) return;
    pending.video.removeEventListener("seeked", pending.flush);
    pending = null;
  };
  const hide = () => {
    cancelPending();
    activeVideo = null;
    overlay.hide();
  };
  function onMove(event) {
    if (event.buttons || canvasIsNavigating(event.target) || canvasPreference("hoverScrub", "on") === "off") { hide(); return; }
    if (event.pointerType && event.pointerType !== "mouse") { hide(); return; }
    const video = videoUnderPointer(event);
    if (!video || video.readyState < 1) { hide(); return; }
    const rect = video.getBoundingClientRect();
    const controlsHeight = controlsBarHeight * (video.offsetHeight ? rect.height / video.offsetHeight : 1);
    const time = scrubTime({ rect, x: event.clientX, y: event.clientY, duration: video.duration, paused: video.paused, buttons: event.buttons, controlsHeight });
    if (time === null) { hide(); return; }
    activeVideo = video;
    overlay.show({ rect, x: event.clientX, time, duration: video.duration, controlsHeight });
    cancelPending();
    if (Math.abs(time - video.currentTime) < 0.02) return;
    if (video.seeking) {
      const flush = () => {
        // A queued completion from an earlier seek can arrive during a newer one.
        if (video.seeking) return;
        cancelPending();
        if (video.paused && !canvasIsNavigating(video) && canvasPreference("hoverScrub", "on") !== "off") video.currentTime = time;
      };
      pending = { video, flush };
      video.addEventListener("seeked", flush);
    } else video.currentTime = time;
  }
  function onNavigation(event) {
    if (event.detail && activeVideo && event.target.contains(activeVideo)) hide();
  }
  // Capture phase: runs before any handler that might stop the event from reaching the document.
  target.addEventListener("pointermove", onMove, { capture: true, passive: true });
  target.addEventListener(videoHoverReadyEvent, onMove, true);
  target.addEventListener("pointerdown", hide, { capture: true, passive: true });
  target.addEventListener("pointerleave", hide);
  target.addEventListener("play", hide, true);
  target.addEventListener("scroll", hide, true);
  target.addEventListener(canvasNavigationEvent, onNavigation, true);
  const stop = () => {
    target.removeEventListener("pointermove", onMove, { capture: true });
    target.removeEventListener(videoHoverReadyEvent, onMove, true);
    target.removeEventListener("pointerdown", hide, { capture: true });
    target.removeEventListener("pointerleave", hide);
    target.removeEventListener("play", hide, true);
    target.removeEventListener("scroll", hide, true);
    target.removeEventListener(canvasNavigationEvent, onNavigation, true);
    hide();
    overlay.destroy?.();
    delete target.__newtHoverScrub;
  };
  target.__newtHoverScrub = stop;
  return stop;
}
