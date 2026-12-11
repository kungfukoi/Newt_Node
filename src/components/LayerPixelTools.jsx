import React from "react";
import { drawImageEditMarks } from "../imageEdit.js";
import { CloneStampPixels, cloneStampPixelLimit } from "../rasterCloneStamp.js";
import { RasterMaskPixels, maskPixelLimit } from "../rasterLayerMask.js";
import "./layerPixelTools.css";

async function loadImage(url) {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = url;
  await image.decode();
  return image;
}

export function maskCanvas(values, width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  const pixels = ctx.createImageData(width, height);
  for (let i = 0; i < values.length; i++) {
    pixels.data.fill(values[i], i * 4, i * 4 + 3);
    pixels.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}

export function LayerPixelCanvas({ layer, masking, tool, reveal, size, hardness, opacity, point, disabled, aligned, drawing, save, onError, sample, onSample }) {
  const surface = React.useRef(null);
  const guide = React.useRef(null);
  const session = React.useRef(null);
  const drag = React.useRef(null);
  const alignment = React.useRef(null);
  const cursor = React.useRef(null);
  React.useEffect(() => { alignment.current = null; }, [sample, aligned]);
  const [ready, setReady] = React.useState(false);
  const [revision, reload] = React.useReducer(n => n + 1, 0);
  const sourceUrl = layer.replacement?.url || layer.url;

  function paint(bounds) {
    const { ctx, raw, display, engine } = session.current;
    if (!masking) {
      const d = engine.dirty;
      if (d) ctx.putImageData(raw, 0, 0, d.left, d.top, d.right - d.left, d.bottom - d.top);
      else ctx.putImageData(raw, 0, 0);
      engine.dirty = null;
      return;
    }
    const [x, y, endX, endY] = bounds || [0, 0, raw.width, raw.height];
    for (let row = y; row < endY; row++) for (let col = x; col < endX; col++) {
      const i = row * raw.width + col;
      display.data[i * 4 + 3] = raw.data[i * 4 + 3] * (layer.maskEnabled === false && !engine.state.changed ? 1 : engine.state.mask[i] / 255);
    }
    if (endX > x && endY > y) ctx.putImageData(display, 0, 0, x, y, endX - x, endY - y);
  }

  React.useLayoutEffect(() => {
    let live = true;
    setReady(false);
    session.current = null;
    drag.current = null;
    (async () => {
      const [source, mask] = await Promise.all([loadImage(sourceUrl), masking && layer.maskUrl ? loadImage(layer.maskUrl) : null]);
      if (!live) return;
      const canvas = surface.current, w = source.naturalWidth, h = source.naturalHeight;
      if (w * h > (masking ? maskPixelLimit : cloneStampPixelLimit)) throw Error("Layer exceeds the brush size limit.");
      canvas.width = guide.current.width = w;
      canvas.height = guide.current.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      let gray;
      if (mask) {
        ctx.drawImage(mask, 0, 0, w, h);
        const pixels = ctx.getImageData(0, 0, w, h).data;
        gray = new Uint8ClampedArray(w * h);
        for (let i = 0; i < gray.length; i++) gray[i] = pixels[i * 4];
        ctx.clearRect(0, 0, w, h);
      }
      ctx.drawImage(source, 0, 0);
      if (drawing.some(mark => mark.layer === "drawing")) {
        const overlay = guide.current.getContext("2d");
        drawImageEditMarks(overlay, drawing, w, h);
        ctx.drawImage(guide.current, 0, 0);
        overlay.clearRect(0, 0, w, h);
      }
      const raw = ctx.getImageData(0, 0, w, h);
      session.current = { ctx, raw, display: masking ? ctx.getImageData(0, 0, w, h) : null,
        engine: masking ? new RasterMaskPixels(w, h, gray) : new CloneStampPixels(raw) };
      paint();
      setReady(true);
    })().catch(error => { if (live) onError(error.message); });
    return () => { live = false; };
  }, [sourceUrl, masking, layer.maskUrl, layer.maskEnabled, revision, drawing]);

  function applyPoint(event) {
    const p = point(event), state = session.current, stroke = drag.current;
    if (stroke.shape) {
      const filled = tool === "rectangle" || tool === "ellipse";
      if (filled && event.shiftKey) {
        const dx = (p.x - stroke.origin.x) * state.raw.width, dy = (p.y - stroke.origin.y) * state.raw.height;
        const extent = Math.min(Math.abs(dx), Math.abs(dy));
        p.x = stroke.origin.x + Math.sign(dx) * extent / state.raw.width;
        p.y = stroke.origin.y + Math.sign(dy) * extent / state.raw.height;
      }
      const target = filled ? "selection" : "drawing";
      const mark = { layer: target, tool, color: "#fff", opacity: 1, points: [stroke.origin, p], size: size / 100 };
      drawImageEditMarks(guide.current.getContext("2d"), [mark], state.raw.width, state.raw.height, target);
      return;
    }
    const next = { x: p.x * state.raw.width, y: p.y * state.raw.height }, last = stroke.last || next;
    state.engine.paint(next);
    const r = stroke.diameter / 2 + 2;
    paint([Math.max(0, Math.floor(Math.min(next.x,last.x)-r)), Math.max(0, Math.floor(Math.min(next.y,last.y)-r)),
      Math.min(state.raw.width, Math.ceil(Math.max(next.x,last.x)+r)), Math.min(state.raw.height, Math.ceil(Math.max(next.y,last.y)+r))]);
    stroke.last = next;
  }
  function start(event) {
    event.stopPropagation();
    if (!ready || disabled || event.button !== 0 || drag.current) return;
    const p = point(event), { raw, engine, ctx } = session.current;
    const source = { x: p.x * raw.width, y: p.y * raw.height };
    if (!masking && (event.altKey || !sample)) { onSample(source); return; }
    const diameter = Math.max(1, Math.min(raw.width, raw.height) * size / 100);
    const brush = { size: diameter, hardness: hardness / 100, opacity: opacity / 100 };
    const shape = masking && ["rectangle","ellipse","arrow"].includes(tool);
    drag.current = { id: event.pointerId, shape, origin: p, diameter };
    if (!shape) {
      if (masking) engine.begin({ ...brush, reveal: tool === "eraser" ? !reveal : reveal });
      else {
        const offset = aligned && alignment.current || { x: sample.x - source.x, y: sample.y - source.y };
        alignment.current = offset;
        engine.begin({ ...brush, source: ctx.getImageData(0, 0, raw.width, raw.height),
          map: q => ({ x: q.x + offset.x, y: q.y + offset.y }) });
      }
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    applyPoint(event);
  }
  async function end(event, cancel = false) {
    event.stopPropagation();
    const stroke = drag.current;
    if (!stroke || event.pointerId !== stroke.id) return;
    const { raw, engine } = session.current;
    if (!cancel) applyPoint(event);
    drag.current = null;
    const ctx = guide.current.getContext("2d");
    if (cancel) engine.cancel();
    else if (stroke.shape) {
      const pixels = ctx.getImageData(0, 0, raw.width, raw.height).data;
      const coverage = new Uint8ClampedArray(raw.width * raw.height);
      for (let i = 0; i < coverage.length; i++) coverage[i] = pixels[i * 4 + 3];
      engine.fill(coverage, { opacity: opacity / 100, reveal });
    } else engine.finish();
    ctx.clearRect(0, 0, raw.width, raw.height);
    paint();
    if (cancel || !(masking ? engine.state.changed : engine.changed)) return;
    try { await save(masking ? maskCanvas(engine.state.mask, raw.width, raw.height) : surface.current, masking); }
    catch (err) { onError(err.message); reload(); }
  }
  return <><canvas ref={surface} className="ies-inline-brush" aria-label={masking ? "Layer mask canvas" : "Clone Stamp canvas"}
    data-ready={ready} onPointerDown={start} onPointerLeave={() => { if (cursor.current) cursor.current.hidden = true; }}
    onPointerMove={event => {
      event.stopPropagation();
      if (!ready || !cursor.current) return;
      const p = point(event);
      cursor.current.hidden = false;
      cursor.current.style.left = p.x * 100 + "%";
      cursor.current.style.top = p.y * 100 + "%";
      if (drag.current?.id === event.pointerId) applyPoint(event);
    }}
    onPointerUp={end} onPointerCancel={event => end(event, true)} onLostPointerCapture={event => end(event, true)} />
    <canvas ref={guide} className="ies-brush-guide" aria-hidden="true" />
    {ready && <span ref={cursor} hidden className="ies-native-tip" style={{ width: size * Math.min(surface.current.width, surface.current.height) / surface.current.width + "%",
      height: size * Math.min(surface.current.width, surface.current.height) / surface.current.height + "%" }} />}
    {!masking && ready && sample && <span className="ies-sample-point" aria-label="Clone sample point" style={{ left: 100 * sample.x / surface.current.width + "%", top: 100 * sample.y / surface.current.height + "%" }}>⊕</span>}</>;
}

export function LayerMaskProperties({ layer, disabled, change, save, remove, onError }) {
  async function invert() {
    try {
      const source = await loadImage(layer.maskUrl);
      const canvas = document.createElement("canvas");
      canvas.width = source.naturalWidth;
      canvas.height = source.naturalHeight;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(source, 0, 0);
      ctx.globalCompositeOperation = "difference";
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await save(canvas, true);
    } catch (err) { onError(err.message); }
  }
  return <section className="ies-panel-section ies-mask-properties"><h3>Layer mask</h3>
    <label><input type="checkbox" checked={layer.maskEnabled !== false} disabled={disabled}
      onChange={event => change({ maskEnabled: event.target.checked })} /> Enable mask</label>
    <button type="button" disabled={disabled} onClick={invert}>Invert mask</button>
    <button type="button" disabled={disabled} onClick={remove}>Remove mask</button>
  </section>;
}
