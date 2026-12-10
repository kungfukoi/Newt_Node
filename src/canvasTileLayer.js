const baseSpan = 2048;
const key = (i, j) => i + "/" + j;
function cells(x, y, width, height, span, visit) {
  const right = Math.ceil((x + width) / span), bottom = Math.ceil((y + height) / span);
  for (let j = Math.floor(y / span); j < bottom; j++) {
    for (let i = Math.floor(x / span); i < right; i++) visit(i, j);
  }
}

// The layer is a child of the existing React Flow viewport. Only tile
// membership, never camera position or graph geometry, is owned here.
export class CanvasTileLayer {
  constructor(host) {
    this.host = host;
    this.index = new Map();
    this.visible = new Map();
    this.dirty = new Set();
    this.span = baseSpan;
    this.range = "";
  }
  indexCard(card, add) {
    const { x, y, sprite } = card;
    const left = x - sprite.padding, top = y - sprite.padding;
    cells(left, top, sprite.width, sprite.height, baseSpan, (i, j) => {
      const id = key(i, j);
      let bucket = this.index.get(id);
      if (add) {
        if (!bucket) this.index.set(id, bucket = new Set());
        bucket.add(card);
      } else if (bucket) {
        bucket.delete(card);
        if (!bucket.size) this.index.delete(id);
      }
    });
    cells(left, top, sprite.width, sprite.height, this.span, (i,j) => this.dirty.add(key(i,j)));
  }
  draw(x, y, zoom, width, height) {
    if (!(zoom > 0 && width > 0 && height > 0)) return;
    const span = baseSpan * 2 ** Math.max(0, Math.ceil(Math.log2(.047 / zoom)));
    if (span !== this.span) {
      this.host.replaceChildren();
      this.visible.clear();
      this.dirty.clear();
      this.range = "";
      this.span = span;
    }
    const left = Math.floor(-x/zoom/span)-1, top = Math.floor(-y/zoom/span)-1;
    const right = Math.floor((width-x)/zoom/span)+1, bottom = Math.floor((height-y)/zoom/span)+1;
    const range = [left, top, right, bottom].join(",");
    if (range === this.range && !this.dirty.size) return;
    this.range = range;
    for (const [id, tile] of this.visible) {
      if (tile.i<left || tile.i>right || tile.j<top || tile.j>bottom || this.dirty.has(id)) {
        tile.canvas?.remove();
        this.visible.delete(id);
      }
    }
    this.dirty.clear();
    // Bound the visible backing store, including the one-tile pan margin.
    const count = (right-left+1)*(bottom-top+1);
    const pixels = Math.max(1, Math.floor(Math.min(384, 256*devicePixelRatio, Math.sqrt(16*1024*1024/count))));
    for (let j=top; j<=bottom; j++) for (let i=left; i<=right; i++) {
      const id=key(i,j);
      if (this.visible.has(id)) continue;
      const cards = new Set();
      cells(i*span, j*span, span, span, baseSpan, (a,b) => {
        for (const card of this.index.get(key(a,b)) || []) cards.add(card);
      });
      const tile = { i, j, canvas:null };
      this.visible.set(id, tile);
      if (!cards.size) continue;
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = pixels;
      Object.assign(canvas.style, { left:i*span+"px", top:j*span+"px", width:span+"px", height:span+"px" });
      const ctx = canvas.getContext("2d");
      ctx.scale(pixels/span, pixels/span);
      for (const card of [...cards].sort((a,b) => a.order-b.order)) {
        const { sprite } = card;
        ctx.drawImage(sprite.image, card.x-sprite.padding-i*span, card.y-sprite.padding-j*span, sprite.width, sprite.height);
      }
      this.host.append(canvas);
      tile.canvas = canvas;
    }
  }
}
