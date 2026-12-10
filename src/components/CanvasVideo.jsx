import React from "react";
import { displayMediaUrl, videoPosterUrl } from "../mediaAssets.js";
import { canvasIsNavigating } from "../canvasNavigation.js";
import { videoHoverReadyEvent } from "../videoHoverScrub.js";

export const DistantMediaContext = React.createContext(false);

// Keep the native transport and its playhead. At distant zoom an untouched
// player needs only its poster. A used player can paint its exact paused frame
// into a small canvas, including cross-origin media without pixel readback.
export function CanvasVideo({ item, preload, ...props }) {
  const distant = React.useContext(DistantMediaContext);
  const videoRef = React.useRef(null);
  const frameRef = React.useRef(null);
  const focusOnPlay = React.useRef(false);
  const pendingHover = React.useRef(null);
  const [interacting, setInteracting] = React.useState(false);
  const [playing, setPlaying] = React.useState(false);
  const [ready, setReady] = React.useState(false);
  const [frameReady, setFrameReady] = React.useState(false);
  const [loadedPoster, setLoadedPoster] = React.useState("");
  const [failedPoster, setFailedPoster] = React.useState("");
  const poster = displayMediaUrl(videoPosterUrl(item));
  const wantStill = distant && !interacting && !playing;

  function captureFrame() {
    const video = videoRef.current, canvas = frameRef.current;
    if (!video || !canvas || !video.paused || video.seeking || video.readyState < 2 || !video.videoWidth) return;
    const scale = Math.min(1, 384 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    try {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      setFrameReady(true);
    } catch { setFrameReady(false); }
  }

  React.useLayoutEffect(() => {
    if (wantStill) captureFrame();
  }, [wantStill]);

  React.useEffect(() => {
    if (!distant) { setInteracting(false); return; }
    const host = videoRef.current.parentElement;
    const enter = event => {
      pendingHover.current = null;
      if (event.buttons || event.pointerType !== "mouse" || canvasIsNavigating(host)) return;
      if (event.target === frameRef.current || event.target.dataset?.videoPoster === "true") {
        pendingHover.current = { clientX: event.clientX, clientY: event.clientY };
      }
      setInteracting(true);
    };
    const leave = () => {
      pendingHover.current = null;
      if (document.activeElement !== videoRef.current) setInteracting(false);
    };
    host.addEventListener("pointermove", enter);
    host.addEventListener("pointerleave", leave);
    return () => {
      host.removeEventListener("pointermove", enter);
      host.removeEventListener("pointerleave", leave);
      pendingHover.current = null;
    };
  }, [distant]);

  const hasPoster = poster && loadedPoster === poster && failedPoster !== poster;
  const showStill = (wantStill || !ready) && (frameReady || hasPoster);
  React.useLayoutEffect(() => {
    // The pointer may stop while the poster's video is loading. Deliver that
    // position once its native player has visible geometry and a decoded frame.
    if (!showStill && ready && interacting && pendingHover.current) {
      videoRef.current.dispatchEvent(new MouseEvent(videoHoverReadyEvent, { bubbles: true, ...pendingHover.current }));
      pendingHover.current = null;
    }
  }, [showStill, ready, interacting]);
  function playStill(fromKeyboard = false) {
    focusOnPlay.current = fromKeyboard;
    pendingHover.current = null;
    setInteracting(true);
    videoRef.current.play().catch(() => { focusOnPlay.current = false; });
  }
  const stillProps = {
    role: "button", tabIndex: 0, "aria-label": "Play video preview", draggable: false,
    onClick: () => playStill(),
    onKeyDown: event => {
      if (event.key !== " " && event.key !== "Enter") return;
      event.preventDefault(); event.stopPropagation(); playStill(true);
    }
  };
  return <>
    <video {...props} ref={videoRef}
      preload={wantStill && poster && failedPoster !== poster ? "none" : (showStill ? "auto" : preload)}
      style={showStill ? { display: "none" } : undefined}
      onLoadedData={() => { setReady(true); if (wantStill) captureFrame(); }}
      onEmptied={() => setReady(false)}
      onPlay={() => setPlaying(true)}
      onPlaying={() => {
        if (focusOnPlay.current) videoRef.current.focus({ preventScroll: true });
        focusOnPlay.current = false;
      }}
      onPause={() => { setPlaying(false); if (distant) captureFrame(); }}
      onSeeked={() => { if (wantStill) captureFrame(); }}
      onFocus={() => setInteracting(true)}
      onBlur={() => setInteracting(false)} />
    {(distant || loadedPoster === poster) && poster && failedPoster !== poster && <img {...stillProps} data-video-poster="true" src={poster} alt=""
      style={showStill && !frameReady ? undefined : { display: "none" }}
      onLoad={() => setLoadedPoster(poster)} onError={() => setFailedPoster(poster)} />}
    <canvas {...stillProps} ref={frameRef} className="canvas-video-frame"
      style={showStill && frameReady ? undefined : { display: "none" }} />
  </>;
}
