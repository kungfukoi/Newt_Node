import { createPortal } from "react-dom";
import React from "react";
import CropModeControls from "./CropModeControls.jsx";
import { constrainVideoCrop, dragVideoCrop } from "../videoCrop.js";
import { clampCropRect } from "../cropGeometry.js";
import { applyImageAdjustmentsToCanvas, clampCurveNumber, curveLookup, defaultCurvePoints, defaultToneAdjustments, maxCurvePoints, normalizedToneAdjustments, sortedCurvePoints } from "../imageAdjustments.js";
import { Check, Loader2, X } from "lucide-react";
import { displayMediaUrl } from "../mediaAssets.js";
import { useNewtNodeImageFallback } from "./MediaViews.jsx";

const defaultCropRect = { x: 8, y: 8, width: 84, height: 84 };
const textOverlayFonts = ["Inter", "Arial", "Helvetica", "Comic Sans MS", "Georgia", "Times New Roman", "Courier New", "Impact", "Trebuchet MS", "Verdana", "Avenir Next"];
const defaultTextOverlay = {
  text: "",
  x: 50,
  y: 50,
  size: 7,
  color: "#f4f0e8",
  font: "Inter"
};
const defaultPaintPrompt = "";
const defaultPaintBrushSize = 42;
const curvePreviewMaxEdge = 1400;

function imageSizeFromItem(item = {}) {
  const width = Math.round(Number(item?.width || item?.naturalWidth || item?.metadata?.width || 0));
  const height = Math.round(Number(item?.height || item?.naturalHeight || item?.metadata?.height || 0));
  return {
    width: Number.isFinite(width) && width > 0 ? width : 0,
    height: Number.isFinite(height) && height > 0 ? height : 0
  };
}

function imageAspectRatio(size = {}) {
  return size.width > 0 && size.height > 0 ? size.width / size.height : 1;
}

function normalizedTextOverlay(overlay = defaultTextOverlay) {
  const color = String(overlay?.color || defaultTextOverlay.color);
  return {
    text: String(overlay?.text || "").slice(0, 220),
    x: clampCurveNumber(overlay?.x ?? defaultTextOverlay.x, 0, 100),
    y: clampCurveNumber(overlay?.y ?? defaultTextOverlay.y, 0, 100),
    size: clampCurveNumber(overlay?.size ?? defaultTextOverlay.size, 2, 24),
    color: /^#[0-9a-f]{6}$/i.test(color) ? color : defaultTextOverlay.color,
    font: textOverlayFonts.includes(overlay?.font) ? overlay.font : defaultTextOverlay.font
  };
}

function loadPreviewImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not load image preview."));
    image.src = url;
  });
}

async function createTonePreviewUrl(url, adjustments = defaultToneAdjustments, points = defaultCurvePoints) {
  const image = await loadPreviewImage(url);
  const sourceWidth = image.naturalWidth || image.width || 1;
  const sourceHeight = image.naturalHeight || image.height || 1;
  const scale = Math.min(1, curvePreviewMaxEdge / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Could not preview adjustments.");
  context.drawImage(image, 0, 0, width, height);
  applyImageAdjustmentsToCanvas(context, width, height, adjustments, points);
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((nextBlob) => {
      if (nextBlob) resolve(nextBlob);
      else reject(new Error("Could not preview adjustments."));
    }, "image/jpeg", 0.92);
  });
  return URL.createObjectURL(blob);
}

export function ImagePixelTool({ item: displayItem, tool, optionsHost, inspectorHost, canvasPoint, viewScale, editBusy, onApply, onCancel }) {
  const cropMode = tool === "crop", textMode = tool === "overlay", paintMode = tool === "inpaint", toneMode = tool === "tone";
  const label = displayItem.label || displayItem.fileName || "Selected layer";
  const lightboxStageRef = React.useRef(null);
  const imageEditorRef = React.useRef(null);
  const cropDragRef = React.useRef(null);
  const textDragRef = React.useRef(null);
  const paintCanvasRef = React.useRef(null);
  const paintMaskDataCanvasRef = React.useRef(null);
  const paintDragRef = React.useRef(null);
  const curveGraphRef = React.useRef(null);
  const curveDragRef = React.useRef(null);
  const tonePreviewUrlRef = React.useRef("");
  const toneSliderSnapshotRef = React.useRef(null);
  const textChangeSnapshotRef = React.useRef(null);
  const editUndoStackRef = React.useRef([]);
  const editRedoStackRef = React.useRef([]);
  const [cropRect, setCropRect] = React.useState(defaultCropRect);
  const [cropStyleSettings, setCropStyleSettings] = React.useState({ cropMode: "normal" });
  const [toneAdjustments, setToneAdjustments] = React.useState(defaultToneAdjustments);
  const [curvePoints, setCurvePoints] = React.useState(defaultCurvePoints);
  const [textOverlay, setTextOverlay] = React.useState(defaultTextOverlay);
  const [paintPrompt, setPaintPrompt] = React.useState(defaultPaintPrompt);
  const [paintBrushSize, setPaintBrushSize] = React.useState(defaultPaintBrushSize);
  const [paintHasMask, setPaintHasMask] = React.useState(false);
  const [tonePreviewUrl, setTonePreviewUrl] = React.useState("");
  const [imageNaturalSize, setImageNaturalSize] = React.useState(() => imageSizeFromItem(displayItem));
  const [imageEditorSize, setImageEditorSize] = React.useState(null);
  const [editError, setEditError] = React.useState("");
  const inpaintBusy = editBusy && paintMode;
  const imageEditorStyle = imageEditorSize
    ? { width: `${imageEditorSize.width}px`, height: `${imageEditorSize.height}px` }
    : undefined;

  React.useEffect(() => {
    if (!cropMode || displayItem.type !== "image") {
      setImageEditorSize(null);
      return undefined;
    }

    const updateSize = () => {
      const stage = lightboxStageRef.current;
      if (!stage) return;
      const stageStyle = window.getComputedStyle(stage);
      const horizontalPadding = Number.parseFloat(stageStyle.paddingLeft || "0") + Number.parseFloat(stageStyle.paddingRight || "0");
      const verticalPadding = Number.parseFloat(stageStyle.paddingTop || "0") + Number.parseFloat(stageStyle.paddingBottom || "0");
      const availableWidth = Math.max(1, stage.clientWidth - horizontalPadding);
      const availableHeight = Math.max(1, stage.clientHeight - verticalPadding);
      const ratio = imageAspectRatio(imageNaturalSize);
      let width = availableWidth;
      let height = width / ratio;
      if (height > availableHeight) {
        height = availableHeight;
        width = height * ratio;
      }
      setImageEditorSize({
        width: Math.max(1, Math.round(width)),
        height: Math.max(1, Math.round(height))
      });
    };

    updateSize();
    const frame = window.requestAnimationFrame(updateSize);
    const observer = typeof ResizeObserver !== "undefined" && lightboxStageRef.current
      ? new ResizeObserver(updateSize)
      : null;
    observer?.observe(lightboxStageRef.current);
    window.addEventListener("resize", updateSize);
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", updateSize);
    };
  }, [displayItem.type, imageNaturalSize.width, imageNaturalSize.height, cropMode, toneMode, textMode, paintMode]);

  function currentEditSnapshot() {
    return {
      cropRect: { ...cropRect },
      cropStyleSettings: { ...cropStyleSettings },
      toneAdjustments: normalizedToneAdjustments(toneAdjustments),
      curvePoints: normalizedCurvePoints(curvePoints),
      textOverlay: normalizedTextOverlay(textOverlay)
    };
  }

  function restoreEditSnapshot(snapshot) {
    if (!snapshot) return;
    setCropRect(clampCropRect(snapshot.cropRect || defaultCropRect, 0.000001));
    setCropStyleSettings(snapshot.cropStyleSettings || { cropMode: "normal" });
    setToneAdjustments(normalizedToneAdjustments(snapshot.toneAdjustments || defaultToneAdjustments));
    setCurvePoints(normalizedCurvePoints(snapshot.curvePoints || defaultCurvePoints));
    setTextOverlay(normalizedTextOverlay(snapshot.textOverlay || defaultTextOverlay));
    setEditError("");
  }

  function handleLightboxImageLoad(event) {
    const image = event.currentTarget;
    const width = Math.round(Number(image.naturalWidth || image.width || 0));
    const height = Math.round(Number(image.naturalHeight || image.height || 0));
    if (width > 0 && height > 0) {
      setImageNaturalSize((current) => (
        current.width === width && current.height === height ? current : { width, height }
      ));
    }
    if (paintMode) window.requestAnimationFrame(() => resizePaintCanvas(true));
  }

  function pushEditUndoSnapshot(snapshot = currentEditSnapshot()) {
    editUndoStackRef.current = [...editUndoStackRef.current.slice(-39), snapshot];
    editRedoStackRef.current = [];
  }

  function sameCurvePoints(a, b) {
    const left = normalizedCurvePoints(a);
    const right = normalizedCurvePoints(b);
    return left.length === right.length && left.every((point, index) => (
      Math.abs(point.x - right[index].x) < 0.01 && Math.abs(point.y - right[index].y) < 0.01
    ));
  }

  function previewEditorKeyTargetIsTyping(target) {
    return Boolean(target?.closest?.("input, textarea, select, [contenteditable='true'], [contenteditable=''], [role='slider']"));
  }

  function applyActivePreviewTool() {
    if (editBusy) return false;
    if (cropMode) {
      applyEdit({ type: "crop", cropRect: clampCropRect(cropRect, 0.000001) });
      return true;
    }
    if (textMode) {
      const overlay = normalizedTextOverlay(textOverlay);
      if (!overlay.text.trim()) return false;
      applyEdit({ type: "text", overlay });
      return true;
    }
    if (paintMode) {
      if (!paintHasMask || !paintPrompt.trim()) return false;
      applyPaintEdit();
      return true;
    }
    if (toneMode) {
      applyEdit({
        type: "tone",
        adjustments: normalizedToneAdjustments(toneAdjustments),
        points: normalizedCurvePoints(curvePoints)
      });
      return true;
    }
    return false;
  }


  React.useEffect(() => {
    function keyDown(event) {
      const key = event.key.toLowerCase();
      if (event.key === "Escape") {
        if (!editBusy) onCancel();
      } else if (previewEditorKeyTargetIsTyping(event.target) || editBusy) return;
      else if (event.key === "Enter") applyActivePreviewTool();
      else if ((event.ctrlKey || event.metaKey) && ["z", "y"].includes(key)) {
        const forward = key === "y" || event.shiftKey;
        const from = forward ? editRedoStackRef : editUndoStackRef;
        const to = forward ? editUndoStackRef : editRedoStackRef;
        const snapshot = from.current.pop();
        if (snapshot) { to.current.push(currentEditSnapshot()); restoreEditSnapshot(snapshot); }
      } else return;
      event.preventDefault(); event.stopImmediatePropagation();
    }
    window.addEventListener("keydown", keyDown, true);
    return () => window.removeEventListener("keydown", keyDown, true);
  });
  React.useEffect(() => {
    if (!toneMode || displayItem.type !== "image" || !displayItem.url) {
      if (tonePreviewUrlRef.current) {
        URL.revokeObjectURL(tonePreviewUrlRef.current);
        tonePreviewUrlRef.current = "";
      }
      setTonePreviewUrl("");
      return undefined;
    }

    let canceled = false;
    const previewAdjustments = normalizedToneAdjustments(toneAdjustments);
    const timeout = window.setTimeout(() => {
      createTonePreviewUrl(displayItem.url, previewAdjustments, normalizedCurvePoints(curvePoints))
        .then((url) => {
          if (canceled) {
            URL.revokeObjectURL(url);
            return;
          }
          if (tonePreviewUrlRef.current) URL.revokeObjectURL(tonePreviewUrlRef.current);
          tonePreviewUrlRef.current = url;
          setTonePreviewUrl(url);
        })
        .catch(() => {
          if (!canceled) setTonePreviewUrl("");
        });
    }, 35);

    return () => {
      canceled = true;
      window.clearTimeout(timeout);
    };
  }, [toneMode, toneAdjustments, curvePoints, displayItem.type, displayItem.url]);

  React.useEffect(() => () => {
    if (tonePreviewUrlRef.current) URL.revokeObjectURL(tonePreviewUrlRef.current);
  }, []);

  React.useEffect(() => {
    if (!paintMode) return undefined;
    let frame = window.requestAnimationFrame(() => resizePaintCanvas(false));
    const target = imageEditorRef.current;
    const observer = typeof ResizeObserver !== "undefined" && target
      ? new ResizeObserver(() => resizePaintCanvas(true))
      : null;
    observer?.observe(target);

    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [paintMode, displayItem.url]);

  function cropPointerPoint(event) {
    if (textMode) {
      const position = canvasPoint(event);
      return { x: position.x * 100, y: position.y * 100 };
    }
    const bounds = imageEditorRef.current?.getBoundingClientRect();
    if (!bounds?.width || !bounds?.height) return null;
    return {
      x: ((event.clientX - bounds.left) / bounds.width) * 100,
      y: ((event.clientY - bounds.top) / bounds.height) * 100
    };
  }

  function startCropDrag(event, mode) {
    if (event.button !== 0 || cropDragRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    const point = cropPointerPoint(event);
    if (!point) return;
    cropDragRef.current = {
      mode,
      pointerId: event.pointerId,
      startPoint: point,
      startRect: cropRect
    };
    pushEditUndoSnapshot();
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handleCropPointerMove(event) {
    const drag = cropDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    const point = cropPointerPoint(event);
    if (!point) return;
    const deltaX = point.x - drag.startPoint.x;
    const deltaY = point.y - drag.startPoint.y;

    setCropRect(dragVideoCrop(drag.startRect, drag.mode, deltaX, deltaY, cropStyleSettings, imageNaturalSize));
  }

  function stopCropDrag(event) {
    const drag = cropDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    cropDragRef.current = null;
    if (event.target.hasPointerCapture?.(drag.pointerId)) {
      event.target.releasePointerCapture(drag.pointerId);
    }
  }

  function resizePaintCanvas(preserve = true) {
    const canvas = paintCanvasRef.current;
    const bounds = imageEditorRef.current?.getBoundingClientRect();
    if (!canvas || !bounds?.width || !bounds?.height) return;
    const pixelRatio = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    const width = Math.max(1, Math.round(bounds.width * pixelRatio));
    const height = Math.max(1, Math.round(bounds.height * pixelRatio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    redrawPaintDisplayCanvas();
  }

  function clearPaintMask() {
    const canvas = paintCanvasRef.current;
    const context = canvas?.getContext("2d");
    if (canvas && context) context.clearRect(0, 0, canvas.width, canvas.height);
    const dataCanvas = paintMaskDataCanvasRef.current;
    const dataContext = dataCanvas?.getContext("2d");
    if (dataCanvas && dataContext) dataContext.clearRect(0, 0, dataCanvas.width, dataCanvas.height);
    setPaintHasMask(false);
  }

  function previewPaintImageElement() {
    return imageEditorRef.current?.querySelector("img") || null;
  }

  function ensurePaintMaskDataCanvas() {
    const image = previewPaintImageElement();
    const width = Math.max(1, Math.round(image?.naturalWidth || image?.width || 0));
    const height = Math.max(1, Math.round(image?.naturalHeight || image?.height || 0));
    if (!width || !height) return null;
    let canvas = paintMaskDataCanvasRef.current;
    if (!canvas) {
      canvas = document.createElement("canvas");
      paintMaskDataCanvasRef.current = canvas;
    }
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    return canvas;
  }

  function redrawPaintDisplayCanvas() {
    const displayCanvas = paintCanvasRef.current;
    const dataCanvas = paintMaskDataCanvasRef.current;
    const context = displayCanvas?.getContext("2d");
    if (!displayCanvas || !context) return;
    context.clearRect(0, 0, displayCanvas.width, displayCanvas.height);
    if (dataCanvas?.width && dataCanvas?.height) {
      context.drawImage(dataCanvas, 0, 0, displayCanvas.width, displayCanvas.height);
    }
  }

  function paintCanvasPoint(event) {
    const image = previewPaintImageElement();
    if (!image?.naturalWidth || !image.clientWidth) return null;
    const position = canvasPoint(event);
    return {
      naturalX: position.x * image.naturalWidth,
      naturalY: position.y * image.naturalHeight,
      displayWidth: image.clientWidth * viewScale,
      naturalWidth: image.naturalWidth
    };
  }

  function drawPaintStroke(from, to) {
    const dataCanvas = ensurePaintMaskDataCanvas();
    const context = dataCanvas?.getContext("2d");
    if (!dataCanvas || !context || !from?.displayWidth) return;
    const scale = from.naturalWidth / from.displayWidth;
    context.save();
    context.globalCompositeOperation = "source-over";
    context.lineWidth = Math.max(4, paintBrushSize * scale);
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = "#ead42c";
    context.shadowBlur = 0;
    context.beginPath();
    context.moveTo(from.naturalX, from.naturalY);
    context.lineTo(to.naturalX, to.naturalY);
    context.stroke();
    context.restore();
    redrawPaintDisplayCanvas();
    setPaintHasMask(true);
  }

  function startPaintStroke(event) {
    event.preventDefault();
    event.stopPropagation();
    resizePaintCanvas(true);
    const point = paintCanvasPoint(event);
    if (!point) return;
    paintDragRef.current = { pointerId: event.pointerId, point };
    drawPaintStroke(point, point);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function handlePaintStroke(event) {
    const drag = paintDragRef.current;
    if (!drag) return;
    event.preventDefault();
    event.stopPropagation();
    const point = paintCanvasPoint(event);
    if (!point) return;
    drawPaintStroke(drag.point, point);
    paintDragRef.current = { ...drag, point };
  }

  function stopPaintStroke(event) {
    const drag = paintDragRef.current;
    if (!drag) return;
    event.preventDefault();
    event.stopPropagation();
    paintDragRef.current = null;
    if (event.currentTarget.hasPointerCapture?.(drag.pointerId)) {
      event.currentTarget.releasePointerCapture(drag.pointerId);
    }
  }

  function createPaintMaskDataUrl() {
    const dataCanvas = paintMaskDataCanvasRef.current;
    if (!dataCanvas || !dataCanvas.width || !dataCanvas.height || !paintHasMask) return "";
    const width = dataCanvas.width;
    const height = dataCanvas.height;
    const maskCanvas = document.createElement("canvas");
    maskCanvas.width = Math.max(1, Math.round(width));
    maskCanvas.height = Math.max(1, Math.round(height));
    const context = maskCanvas.getContext("2d", { willReadFrequently: true });
    if (!context) return "";
    context.fillStyle = "#000";
    context.fillRect(0, 0, maskCanvas.width, maskCanvas.height);
    context.drawImage(dataCanvas, 0, 0, maskCanvas.width, maskCanvas.height);
    const imageData = context.getImageData(0, 0, maskCanvas.width, maskCanvas.height);
    for (let index = 0; index < imageData.data.length; index += 4) {
      const luminance = (imageData.data[index] + imageData.data[index + 1] + imageData.data[index + 2]) / 3;
      const masked = luminance > 24;
      imageData.data[index] = masked ? 255 : 0;
      imageData.data[index + 1] = masked ? 255 : 0;
      imageData.data[index + 2] = masked ? 255 : 0;
      imageData.data[index + 3] = 255;
    }
    context.putImageData(imageData, 0, 0);
    return maskCanvas.toDataURL("image/png");
  }

  function applyPaintEdit() {
    const maskDataUrl = createPaintMaskDataUrl();
    if (!maskDataUrl || !paintPrompt.trim()) return;
    applyEdit({
      type: "inpaint",
      prompt: paintPrompt.trim(),
      maskDataUrl,
      resolution: "2K"
    });
  }

  function curvePointFromEvent(event) {
    const bounds = curveGraphRef.current?.getBoundingClientRect();
    if (!bounds?.width || !bounds?.height) return null;
    return {
      x: Math.min(100, Math.max(0, ((event.clientX - bounds.left) / bounds.width) * 100)),
      y: Math.min(100, Math.max(0, ((event.clientY - bounds.top) / bounds.height) * 100))
    };
  }

  function normalizedCurvePoints(points = curvePoints) {
    return sortedCurvePoints(points);
  }

  function curvePathForPoints(points = curvePoints) {
    const lookup = curveLookup(points);
    const samples = 64;
    return Array.from({ length: samples + 1 }, (_, index) => {
      const input = Math.round((index / samples) * 255);
      const x = (input / 255) * 100;
      const y = 100 - (lookup[input] / 255) * 100;
      return `${index === 0 ? "M" : "L"} ${x.toFixed(2)} ${y.toFixed(2)}`;
    }).join(" ");
  }

  function visibleCurveControlPoints(points = curvePoints) {
    const normalized = normalizedCurvePoints(points);
    return normalized
      .map((point, index) => ({ point, index }))
      .filter(({ index }) => index > 0 && index < normalized.length - 1);
  }

  function startCurvePointDrag(event, index) {
    event.preventDefault();
    event.stopPropagation();
    curveDragRef.current = { index, pointerId: event.pointerId };
    pushEditUndoSnapshot();
    curveGraphRef.current?.setPointerCapture?.(event.pointerId);
  }

  function handleCurvePointMove(event) {
    const drag = curveDragRef.current;
    if (!drag) return;
    event.preventDefault();
    event.stopPropagation();
    const point = curvePointFromEvent(event);
    if (!point) return;
    setCurvePoints((current) => {
      const next = normalizedCurvePoints(current);
      const previous = next[drag.index - 1];
      const following = next[drag.index + 1];
      const isFirst = drag.index === 0;
      const isLast = drag.index === next.length - 1;
      next[drag.index] = {
        x: isFirst ? 0 : isLast ? 100 : Math.min((following?.x || 100) - 1, Math.max((previous?.x || 0) + 1, point.x)),
        y: point.y
      };
      return normalizedCurvePoints(next);
    });
  }

  function stopCurvePointDrag(event) {
    const drag = curveDragRef.current;
    if (!drag) return;
    event.preventDefault();
    event.stopPropagation();
    curveDragRef.current = null;
    if (curveGraphRef.current?.hasPointerCapture?.(drag.pointerId)) {
      curveGraphRef.current.releasePointerCapture(drag.pointerId);
    }
  }

  function addCurvePoint(event) {
    if (curveDragRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    const point = curvePointFromEvent(event);
    if (!point) return;
    const before = currentEditSnapshot();
    setCurvePoints((current) => {
      const next = normalizedCurvePoints(current);
      const nearExisting = next.some((existing) => Math.abs(existing.x - point.x) < 4 && Math.abs(existing.y - point.y) < 4);
      if (nearExisting || next.length >= maxCurvePoints) return next;
      const nextPoints = normalizedCurvePoints([...next, point]);
      if (!sameCurvePoints(next, nextPoints)) {
        const dragIndex = nextPoints.findIndex((nextPoint) => Math.abs(nextPoint.x - point.x) < 0.01 && Math.abs(nextPoint.y - point.y) < 0.01);
        pushEditUndoSnapshot(before);
        if (dragIndex > 0 && dragIndex < nextPoints.length - 1) {
          curveDragRef.current = { index: dragIndex, pointerId: event.pointerId };
          curveGraphRef.current?.setPointerCapture?.(event.pointerId);
        }
      }
      return nextPoints;
    });
  }

  function removeCurvePoint(event, index) {
    event.preventDefault();
    event.stopPropagation();
    const before = currentEditSnapshot();
    setCurvePoints((current) => {
      const next = normalizedCurvePoints(current);
      if (index <= 0 || index >= next.length - 1) return next;
      const nextPoints = normalizedCurvePoints(next.filter((_, pointIndex) => pointIndex !== index));
      if (!sameCurvePoints(next, nextPoints)) pushEditUndoSnapshot(before);
      return nextPoints;
    });
  }

  function resetCurves() {
    if (!sameCurvePoints(curvePoints, defaultCurvePoints)) pushEditUndoSnapshot();
    setCurvePoints(defaultCurvePoints);
  }

  function sameToneAdjustments(a, b) {
    const left = normalizedToneAdjustments(a);
    const right = normalizedToneAdjustments(b);
    return left.brightness === right.brightness && left.contrast === right.contrast && left.saturation === right.saturation;
  }

  function startToneSliderChange() {
    if (toneSliderSnapshotRef.current) return;
    toneSliderSnapshotRef.current = currentEditSnapshot();
  }

  function finishToneSliderChange() {
    const before = toneSliderSnapshotRef.current;
    toneSliderSnapshotRef.current = null;
    if (!before || sameToneAdjustments(before.toneAdjustments, toneAdjustments)) return;
    pushEditUndoSnapshot(before);
  }

  function updateToneAdjustment(key, value) {
    setToneAdjustments((current) => normalizedToneAdjustments({
      ...current,
      [key]: value
    }));
  }

  function resetToneAdjustments() {
    if (!sameToneAdjustments(toneAdjustments, defaultToneAdjustments)) pushEditUndoSnapshot();
    setToneAdjustments(defaultToneAdjustments);
  }

  function resetToneAdjustment(key) {
    const current = normalizedToneAdjustments(toneAdjustments);
    if (!Object.prototype.hasOwnProperty.call(current, key) || current[key] === 0) return;
    pushEditUndoSnapshot();
    setToneAdjustments((value) => normalizedToneAdjustments({ ...value, [key]: 0 }));
  }

  function sameTextOverlays(a, b) {
    const left = normalizedTextOverlay(a);
    const right = normalizedTextOverlay(b);
    return left.text === right.text &&
      Math.abs(left.x - right.x) < 0.01 &&
      Math.abs(left.y - right.y) < 0.01 &&
      Math.abs(left.size - right.size) < 0.01 &&
      left.color === right.color &&
      left.font === right.font;
  }

  function startTextOverlayChange() {
    if (textChangeSnapshotRef.current) return;
    textChangeSnapshotRef.current = currentEditSnapshot();
  }

  function finishTextOverlayChange() {
    const before = textChangeSnapshotRef.current;
    textChangeSnapshotRef.current = null;
    if (!before || sameTextOverlays(before.textOverlay, textOverlay)) return;
    pushEditUndoSnapshot(before);
  }

  function updateTextOverlay(patch) {
    setTextOverlay((current) => normalizedTextOverlay({ ...current, ...patch }));
  }

  function resetTextOverlay() {
    if (!sameTextOverlays(textOverlay, defaultTextOverlay)) pushEditUndoSnapshot();
    setTextOverlay(defaultTextOverlay);
  }

  function startTextDrag(event) {
    event.preventDefault();
    event.stopPropagation();
    const point = cropPointerPoint(event);
    if (!point) return;
    textDragRef.current = {
      pointerId: event.pointerId,
      startPoint: point,
      startOverlay: normalizedTextOverlay(textOverlay)
    };
    pushEditUndoSnapshot();
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function handleTextDrag(event) {
    const drag = textDragRef.current;
    if (!drag) return;
    event.preventDefault();
    event.stopPropagation();
    const point = cropPointerPoint(event);
    if (!point) return;
    updateTextOverlay({
      x: drag.startOverlay.x + point.x - drag.startPoint.x,
      y: drag.startOverlay.y + point.y - drag.startPoint.y
    });
  }

  function stopTextDrag(event) {
    const drag = textDragRef.current;
    if (!drag) return;
    event.preventDefault();
    event.stopPropagation();
    textDragRef.current = null;
    if (event.currentTarget.hasPointerCapture?.(drag.pointerId)) {
      event.currentTarget.releasePointerCapture(drag.pointerId);
    }
  }


  async function applyEdit(edit) {
    setEditError("");
    try { await onApply(edit); }
    catch (failure) { setEditError(failure.message || "Could not apply image edit."); }
  }
  const operation = { crop:"crop", overlay:"text overlay", inpaint:"inpaint edit", tone:"adjustments" }[tool];
  const applyLabel = "Apply " + operation, cancelLabel = "Cancel " + operation;
  return <>
    {optionsHost && createPortal(<div className="ies-raster-options">
      {paintMode && <fieldset className="ies-drawing-options ies-inpaint-options" aria-label="Inpaint options" disabled={editBusy}>
        <label className="ies-option-slider">Size<input type="range" aria-label="Inpaint brush size" min="8" max="120" value={paintBrushSize}
          onChange={event => setPaintBrushSize(event.target.valueAsNumber)} /><output>{paintBrushSize} px</output></label>
        <label>Prompt<input type="text" aria-label="Inpaint prompt" placeholder="Remove car, add dog, change shirt color..." maxLength={260}
          value={paintPrompt} onChange={event => setPaintPrompt(event.target.value)} /></label>
        <button type="button" disabled={!paintHasMask} onClick={clearPaintMask}>Clear mask</button>
      </fieldset>}
      {cropMode && <CropModeControls settings={cropStyleSettings} dimensions={imageNaturalSize} onChange={patch => {
        pushEditUndoSnapshot();
        const next = { ...cropStyleSettings, ...patch };
        setCropStyleSettings(next);
        setCropRect(constrainVideoCrop(cropRect, next, imageNaturalSize));
      }} />}
      <button type="button" className={cropMode ? "ies-apply-crop" : "crop-apply"} title={applyLabel} aria-label={applyLabel}
        disabled={editBusy || (textMode && !textOverlay.text.trim()) || (paintMode && (!paintHasMask || !paintPrompt.trim()))}
        onClick={applyActivePreviewTool}>{inpaintBusy ? <Loader2 size={15} className="spin" /> : <Check size={15} />}{cropMode && "Crop Image"}</button>
      <button type="button" title={cancelLabel} aria-label={cancelLabel} disabled={editBusy} onClick={onCancel}><X size={15} /></button>
    </div>, optionsHost)}
    {inspectorHost && (toneMode || textMode) && createPortal(<>
        {toneMode && (
          <div className="output-adjust-panel">
            <div className="output-curves-panel">
              <div className="output-curves-topline">
                <span>Channel: RGB</span>
                <button type="button" onClick={resetCurves} disabled={editBusy}>Reset</button>
              </div>
              <svg
                ref={curveGraphRef}
                className="output-curves-graph"
                viewBox="-3 -3 106 106"
                preserveAspectRatio="none"
                onPointerDown={addCurvePoint}
                onPointerMove={handleCurvePointMove}
                onPointerUp={stopCurvePointDrag}
                onPointerCancel={stopCurvePointDrag}
                role="img"
                aria-label="RGB curve editor"
              >
                <defs>
                  <linearGradient id="newtnodeCurvesGradient" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0" stopColor="rgba(255,255,255,0.22)" />
                    <stop offset="1" stopColor="rgba(255,255,255,0.02)" />
                  </linearGradient>
                </defs>
                <rect x="0" y="0" width="100" height="100" />
                {[25, 50, 75].map((position) => (
                  <React.Fragment key={position}>
                    <line x1={position} y1="0" x2={position} y2="100" />
                    <line x1="0" y1={position} x2="100" y2={position} />
                  </React.Fragment>
                ))}
                <path className="curves-reference-line" d="M 0 100 L 100 0" />
                <path className="curves-active-line" d={curvePathForPoints(curvePoints)} />
                {visibleCurveControlPoints(curvePoints).map(({ point, index }) => (
                  <circle
                    key={`curve-point-${index}`}
                    cx={point.x}
                    cy={point.y}
                    r="2.3"
                    onPointerDown={(event) => startCurvePointDrag(event, index)}
                    onDoubleClick={(event) => removeCurvePoint(event, index)}
                  />
                ))}
              </svg>
            </div>
            <div className="output-tone-panel">
              <div className="output-tone-heading"><span>Adjustments</span><button type="button" onClick={resetToneAdjustments} disabled={editBusy}>Reset adjustments</button></div>
              {["brightness", "contrast", "saturation"].map((key) => {
                const labelText = key.charAt(0).toUpperCase() + key.slice(1);
                const value = toneAdjustments[key] ?? 0;
                return (
                  <div className="output-tone-slider" key={key}>
                    <button type="button" onClick={() => resetToneAdjustment(key)} disabled={editBusy || value === 0}>Reset</button>
                    <span>{labelText}</span>
                    <input
                      type="range"
                      aria-label={labelText}
                      min="-100"
                      max="100"
                      step="1"
                      value={value}
                      onPointerDown={startToneSliderChange}
                      onPointerUp={finishToneSliderChange}
                      onPointerCancel={finishToneSliderChange}
                      onKeyDown={startToneSliderChange}
                      onKeyUp={finishToneSliderChange}
                      onChange={(event) => updateToneAdjustment(key, event.target.value)}
                      disabled={editBusy}
                    />
                    <output>{value > 0 ? `+${value}` : value}</output>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        {textMode && (
          <div className="output-text-panel">
            <h3>Text Overlay</h3>
            <label className="output-text-copy">
              <span>Text</span>
              <textarea
                value={textOverlay.text}
                placeholder="Type overlay text"
                rows={2}
                maxLength={220}
                onFocus={startTextOverlayChange}
                onBlur={finishTextOverlayChange}
                onChange={(event) => updateTextOverlay({ text: event.target.value })}
                disabled={editBusy}
              />
            </label>
            <label className="output-text-control">
              <span>Font</span>
              <select
                value={textOverlay.font}
                onFocus={startTextOverlayChange}
                onBlur={finishTextOverlayChange}
                onChange={(event) => updateTextOverlay({ font: event.target.value })}
                disabled={editBusy}
              >
                {textOverlayFonts.map((font) => (
                  <option key={font} value={font}>{font}</option>
                ))}
              </select>
            </label>
            <label className="output-text-control compact">
              <span>Color</span>
              <input
                type="color"
                value={textOverlay.color}
                onFocus={startTextOverlayChange}
                onBlur={finishTextOverlayChange}
                onChange={(event) => updateTextOverlay({ color: event.target.value })}
                disabled={editBusy}
              />
            </label>
            <label className="output-text-slider">
              <span>Scale</span>
              <input
                type="range"
                min="2"
                max="24"
                step="0.5"
                value={textOverlay.size}
                onPointerDown={startTextOverlayChange}
                onPointerUp={finishTextOverlayChange}
                onPointerCancel={finishTextOverlayChange}
                onKeyDown={startTextOverlayChange}
                onKeyUp={finishTextOverlayChange}
                onChange={(event) => updateTextOverlay({ size: event.target.value })}
                disabled={editBusy}
              />
              <output>{Math.round(textOverlay.size)}</output>
            </label>
            <button type="button" onClick={resetTextOverlay} disabled={editBusy}>Reset</button>
          </div>
        )}
    </>, inspectorHost)}
    <div className={cropMode ? "ies-raster-workspace" : "ies-layer-tool-preview"}>
        <div className="output-lightbox-stage" ref={lightboxStageRef}>
          {displayItem.type === "image" && (
            <div className={`output-lightbox-image-editor ${cropMode ? "cropping" : ""} ${textMode ? "texting" : ""} ${paintMode ? "painting" : ""}`} ref={imageEditorRef} style={cropMode ? imageEditorStyle : undefined}>
              <img src={displayMediaUrl(toneMode && tonePreviewUrl ? tonePreviewUrl : displayItem.url)} alt={label} onLoad={handleLightboxImageLoad} onError={useNewtNodeImageFallback} />
              {textMode && normalizedTextOverlay(textOverlay).text.trim() && (
                <div
                  className="output-text-overlay"
                  style={{
                    left: `${textOverlay.x}%`,
                    top: `${textOverlay.y}%`,
                    color: textOverlay.color,
                    fontFamily: `"${textOverlay.font}", Arial, sans-serif`,
                    fontSize: `${textOverlay.size}cqmin`
                  }}
                  onPointerDown={startTextDrag}
                  onPointerMove={handleTextDrag}
                  onPointerUp={stopTextDrag}
                  onPointerCancel={stopTextDrag}
                >
                  {textOverlay.text}
                </div>
              )}
              {paintMode && (
                <canvas
                  ref={paintCanvasRef}
                  className="output-paint-mask"
                  onPointerDown={startPaintStroke}
                  onPointerMove={handlePaintStroke}
                  onPointerUp={stopPaintStroke}
                  onPointerCancel={stopPaintStroke}
                  aria-label="Paint inpaint mask"
                />
              )}
              {inpaintBusy && (
                <div className="output-inpaint-busy" role="status" aria-live="polite">
                  <Loader2 size={18} className="spin" />
                  <span>Generating edit</span>
                </div>
              )}
              {cropMode && (
                <div
                  className="output-crop-box"
                  style={{
                    left: `${cropRect.x}%`,
                    top: `${cropRect.y}%`,
                    width: `${cropRect.width}%`,
                    height: `${cropRect.height}%`
                  }}
                  onPointerDown={(event) => startCropDrag(event, "move")}
                  onPointerMove={handleCropPointerMove}
                  onPointerUp={stopCropDrag}
                  onPointerCancel={stopCropDrag}
                >
                  {[["n", "top"], ["ne", "top right"], ["e", "right"], ["se", "bottom right"], ["s", "bottom"], ["sw", "bottom left"], ["w", "left"], ["nw", "top left"]].filter(([handle]) => cropStyleSettings.cropMode !== "size" && (cropStyleSettings.cropMode !== "ratio" || handle.length === 2)).map(([handle, label]) => (
                    <span
                      key={handle}
                      className={`output-crop-handle output-crop-handle-${handle}`}
                      title={`Resize crop ${label}`}
                      onPointerDown={(event) => startCropDrag(event, handle)}
                      aria-hidden="true"
                    />
                  ))}
                </div>
              )}
            </div>
          )}
          {editBusy && <small className="output-lightbox-edit-status" role="status"><Loader2 size={15} className="spin" />{cropMode ? "Applying crop…" : "Applying image edit…"}</small>}
          {editError && <small className="output-lightbox-error">{editError}</small>}
        </div>
    </div>
  </>;
}
