import { canCaptureCanvasCards, createCardCapture } from "./canvasCardCapture.js";
import { CanvasTileLayer } from "./canvasTileLayer.js";

const spriteBudget = 48 * 1024 * 1024;
const signals = ["focusin","focusout","input","change","load","error","play","pause","seeking","seeked","scroll","toggle"];

function needsLiveCard(node, card) {
  if (!card || node.matches(".selected,.dragging,:hover,:focus-within")) return true;
  if (card.querySelector(".spin,.generation-progress,.model-3d-viewer,iframe,object,embed,dialog[open]")) return true;
  for (const media of card.querySelectorAll("video,audio,canvas")) {
    if (media.getClientRects().length || (media instanceof HTMLMediaElement && !media.paused)) return true;
  }
  return false;
}

export function installCanvasCardTiles(flow) {
  if (!flow || !canCaptureCanvasCards()) return;
  const viewport = flow.querySelector(".react-flow__viewport");
  const nodes = flow.querySelector(".react-flow__nodes");
  if (!viewport || !nodes) return;
  let camera;
  try { camera = createCardCapture(flow); } catch { return; }
  const host = document.createElement("div");
  host.className = "newt-card-tiles";
  host.setAttribute("aria-hidden", "true");
  nodes.before(host);
  const layer = new CanvasTileLayer(host);
  const records = new Map(), pending = new Set(), readyToHide = new Set();
  let bytes=0, idle=0, redraw=0, order=0, busy=false, disposed=false;
  let width=flow.clientWidth, height=flow.clientHeight;
  function paint() {
    redraw=0;
    const m = new DOMMatrix(viewport.style.transform);
    layer.draw(m.e,m.f,m.a,width,height);
    // Keep each native card visible until its replacement tiles exist.
    for (const record of readyToHide) record.node.setAttribute("data-card-tiled","");
    readyToHide.clear();
  }
  function schedulePaint() {
    if (!redraw) redraw=requestAnimationFrame(paint);
  }
  function useSprite(record, enabled) {
    if (record.cached === enabled) return;
    if (enabled) {
      const pos=new DOMMatrix(record.node.style.transform);
      record.x=pos.e; record.y=pos.f;
    }
    layer.indexCard(record,enabled);
    record.cached=enabled;
    if (enabled) readyToHide.add(record);
    else {
      readyToHide.delete(record);
      record.node.removeAttribute("data-card-tiled");
    }
    schedulePaint();
  }
  function discard(record) {
    useSprite(record,false);
    record.version++;
    if (record.sprite) bytes-=record.sprite.bytes;
    record.sprite=null;
  }
  function enqueue(record) {
    pending.add(record);
    scheduleCapture();
  }
  function invalidate(record) {
    if (!record) return;
    discard(record);
    enqueue(record);
  }
  function scheduleCapture() {
    if (disposed || idle || busy || !pending.size) return;
    idle=window.requestIdleCallback(captureNext,{timeout:500});
  }
  async function captureNext() {
    idle=0;
    if (disposed || flow.closest(".is-navigating") || document.hidden) return;
    const record=pending.values().next().value;
    if (!record) return;
    pending.delete(record);
    const card=record.node.querySelector(".node-card");
    if (!record.scrolled && !needsLiveCard(record.node,card)) {
      if (!record.sprite && bytes<spriteBudget) {
        const version=record.version;
        busy=true;
        let sprite;
        try { sprite=await camera.capture(card); } catch { /* unsupported content stays native */ }
        busy=false;
        if (disposed) return;
        if (sprite && record.version===version && record.node.isConnected && bytes+sprite.bytes<=spriteBudget) {
          record.sprite=sprite;
          bytes+=sprite.bytes;
        }
      }
      if (record.sprite && !needsLiveCard(record.node,card)) useSprite(record,true);
    }
    scheduleCapture();
  }
  function add(node) {
    if (!node.matches?.(".react-flow__node") || records.has(node)) return;
    const record={node,order:order++,version:0,sprite:null,cached:false,scrolled:false};
    records.set(node,record);
    sizes.observe(node);
    enqueue(record);
  }
  function remove(node) {
    const record=records.get(node);
    if (!record) return;
    discard(record);pending.delete(record);records.delete(node);sizes.unobserve(node);
  }
  function owner(element) { return records.get(element?.closest?.(".react-flow__node")); }
  function change(event) {
    const record=owner(event.target);
    if (!record) return;
    // Scroll position is local native state which a DOM clone cannot reproduce.
    if (event.type==="scroll") record.scrolled=true;
    invalidate(record);
  }
  function interact(event) {
    const record=owner(event.target);
    if (!record) return;
    if (event.type==="pointerout") {
      if (record!==owner(event.relatedTarget)) enqueue(record);
    } else if (record.cached) {
      useSprite(record,false);
      // The native target has always been mounted and receives this same event.
    }
  }
  const sizes=new ResizeObserver(entries=>{
    for(const {target} of entries) {
      if (target===flow) {width=flow.clientWidth;height=flow.clientHeight;schedulePaint();}
      else invalidate(records.get(target));
    }
  });
  sizes.observe(flow);
  for(const node of nodes.children) add(node);
  const content=new MutationObserver(changes=>{
    const changed=new Set();
    for(const m of changes) {
      if (m.target===nodes) {
        for(const node of m.removedNodes)remove(node);
        for(const node of m.addedNodes)add(node);
      } else {
        const el=m.target.nodeType===Node.ELEMENT_NODE?m.target:m.target.parentElement;
        const record=owner(el);
        if(record)changed.add(record);
      }
    }
    for(const record of changed)invalidate(record);
  });
  content.observe(nodes,{subtree:true,childList:true,characterData:true,attributes:true,
    attributeFilter:["style","class","src","srcset","open","hidden","value","aria-pressed","aria-selected","disabled","checked"]});
  const motion=new MutationObserver(()=>{
    if(redraw)cancelAnimationFrame(redraw);
    paint();
  });
  motion.observe(viewport,{attributes:true,attributeFilter:["style"]});
  const surface=flow.closest(".node-canvas");
  const navigation=()=>scheduleCapture();
  surface?.addEventListener("newtnode:canvas-navigation",navigation);
  document.addEventListener("visibilitychange",navigation);
  for(const name of signals)nodes.addEventListener(name,change,true);
  for(const name of ["pointerover","pointerdown","pointerout"])nodes.addEventListener(name,interact,true);
  return () => {
    disposed=true;
    sizes.disconnect();content.disconnect();motion.disconnect();
    if(idle)window.cancelIdleCallback(idle);
    if(redraw)cancelAnimationFrame(redraw);
    camera.dispose();host.remove();
    for(const node of records.keys())node.removeAttribute("data-card-tiled");
    for(const name of signals)nodes.removeEventListener(name,change,true);
    for(const name of ["pointerover","pointerdown","pointerout"])nodes.removeEventListener(name,interact,true);
    surface?.removeEventListener("newtnode:canvas-navigation",navigation);
    document.removeEventListener("visibilitychange",navigation);
  };
}
