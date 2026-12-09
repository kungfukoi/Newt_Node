const navigatingCanvases = new WeakSet();
export const canvasNavigationEvent = "newtnode:canvas-navigation";

export function canvasIsNavigating(element) {
  return navigatingCanvases.has(element?.closest?.(".node-canvas"));
}

export function setCanvasNavigating(canvas, active) {
  if (!canvas || navigatingCanvases.has(canvas) === active) return;
  if (active) navigatingCanvases.add(canvas);
  else navigatingCanvases.delete(canvas);
  canvas.classList.toggle("is-navigating", active);
  canvas.dispatchEvent(new CustomEvent(canvasNavigationEvent, { bubbles: true, detail: active }));
}
