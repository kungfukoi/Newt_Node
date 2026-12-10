const captureScale = 0.25;
const padding = 48;
const maxSpritePixels = 512 * 1024;

export function canCaptureCanvasCards() {
  return typeof globalThis.CanvasRenderingContext2D?.prototype.drawElementImage === "function"
    && typeof globalThis.requestIdleCallback === "function";
}

// Reuse the app styles inside an isolated tree. Snapshot IDs, ports and form
// controls must never be discoverable by the editor or participate in focus.
function snapshotStyles() {
  return [...document.styleSheets].filter(sheet => !sheet.disabled).map(sheet => {
    const copy = new CSSStyleSheet({ baseURL: sheet.href || document.baseURI });
    copy.replaceSync([...sheet.cssRules].map(rule => rule.cssText).join("\n"));
    return copy;
  });
}

function copyContents(source, images) {
  if (source.nodeType !== Node.ELEMENT_NODE) return source.cloneNode(false);
  if (source.matches("video,audio,canvas")) {
    // A visible native media surface always stays live in the editor.
    const empty = document.createElement("span");
    empty.hidden = true;
    return empty;
  }
  const clone = source.cloneNode(false);
  if (source instanceof HTMLImageElement) {
    if (!source.getClientRects().length) {
      clone.removeAttribute("srcset");
      clone.removeAttribute("src");
    } else {
      if (!source.complete || !source.naturalWidth) throw new Error("Image pending");
      const url = source.currentSrc || source.src;
      clone.removeAttribute("srcset");
      clone.loading = "eager";
      // Native DOM capture requires origin-clean image data. Newt's local
      // media server allows CORS. Unavailable assets retain their native card.
      if (new URL(url, document.baseURI).origin !== location.origin) clone.crossOrigin = "anonymous";
      clone.src = url;
      images.push(clone);
    }
  }
  for (const child of source.childNodes) clone.append(copyContents(child, images));
  if (source instanceof HTMLInputElement) {
    if (source.type !== "file") clone.value = source.value;
    clone.checked = source.checked;
  } else if (source instanceof HTMLTextAreaElement || source instanceof HTMLSelectElement) {
    clone.value = source.value;
  }
  return clone;
}

export function createCardCapture(flow) {
  const styles = snapshotStyles();
  const host = document.createElement("div");
  host.className = "newt-card-capture";
  host.inert = true;
  host.setAttribute("aria-hidden", "true");
  const shadow = host.attachShadow({ mode: "closed" });
  shadow.adoptedStyleSheets = styles;
  flow.append(host);
  let cancel;

  async function capture(card) {
    const width = card.offsetWidth, height = card.offsetHeight;
    const w = width + padding * 2, h = height + padding * 2;
    const pw = Math.ceil(w * captureScale), ph = Math.ceil(h * captureScale);
    if (!width || !height || pw * ph > maxSpritePixels) return null;
    const images = [];
    const clone = copyContents(card, images);
    Object.assign(clone.style, { position: "relative", inset: "auto", transform: "none", margin: "0", width: width+"px", height: height+"px" });
    const canvas = document.createElement("canvas");
    canvas.width = pw;
    canvas.height = ph;
    canvas.setAttribute("content", "drawable");
    canvas.setAttribute("layoutsubtree", "");
    canvas.className = flow.closest(".node-canvas")?.className || "node-canvas";
    Object.assign(canvas.style, { position:"relative", width:w+"px", height:h+"px", background:"transparent" });
    const wrapper = document.createElement("div");
    wrapper.setAttribute("drawable", "");
    wrapper.className = "newt-react-flow distant-media";
    Object.assign(wrapper.style, { position:"relative", inset:"auto", boxSizing:"border-box", width:w+"px", height:h+"px", padding:padding+"px", background:"transparent" });
    wrapper.append(clone);
    canvas.append(wrapper);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    return new Promise(resolve => {
      let finished = false;
      const finish = captured => {
        if (finished) return;
        finished = true;
        clearTimeout(timeout);
        canvas.onpaint = null;
        canvas.remove();
        wrapper.remove();
        cancel = null;
        resolve(captured);
      };
      cancel = () => finish(null);
      const timeout = setTimeout(cancel, 2500);
      shadow.replaceChildren(canvas);
      Promise.all(images.map(image => image.decode())).then(() => {
        if (finished) return;
        canvas.onpaint = () => {
          try {
            ctx.drawElementImage(wrapper, 0, 0, pw, ph);
            finish({ image:canvas, width:w, height:h, padding, bytes:pw*ph*4 });
          } catch { finish(null); }
        };
        canvas.requestPaint?.();
      }, cancel);
    });
  }
  return { capture, dispose() { cancel?.(); host.remove(); } };
}
