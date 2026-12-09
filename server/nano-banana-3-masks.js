import sharp from "sharp";

// Use a square input to preserve geometry on all providers, including for unusual source aspect ratios.
export async function prepareNanoBanana3Scan(buffer, { width, height }, { point, prompt, box } = {}) {
  const side = Math.max(width, height);
  const left = Math.floor((side - width) / 2), top = Math.floor((side - height) / 2);
  const image = await sharp(buffer).flatten({ background: "#000000" }).extend({
    left, top, right: side - width - left, bottom: side - height - top, background: "#000000"
  }).png().toBuffer();
  const x = value => Math.round(1000 * (left + width * Math.min(1, Math.max(0, value))) / side);
  const y = value => Math.round(1000 * (top + height * Math.min(1, Math.max(0, value))) / side);
  const description = prompt ? ` matching the description ${JSON.stringify(prompt)}` : "";
  const target = box
    ? `the object${description} centered in the box [${x(box.x - box.w / 2)}, ${y(box.y - box.h / 2)}, ${x(box.x + box.w / 2)}, ${y(box.y + box.h / 2)}]`
    : point ? `the foreground object under the point [${x(point.x)}, ${y(point.y)}]`
    : prompt ? `all separate object instances${description}` : "all distinct visible foreground objects of any category";
  const instructions = [
    `Create a pixel-aligned instance segmentation map of ${target}. Coordinates are [x, y] on a 0–1000 grid over the entire square image, with origin at the upper left.`,
    "Keep the full square framing, including the padding. Color the visible pixels of each object with a different solid RGB color.",
    "Use only channel values 0, 85, 170, and 255 for the colors. Reserve pure black for the background, padding, and everything outside the target. If no object matches, return a solid black image.",
    "Return only a lossless PNG map. Preserve object outlines, holes, and occlusion. Omit the source image, text, borders, legends, gradients and shadows."
  ].join(" ");
  return { image, prompt: instructions, target, frame: { side, left, top, width, height } };
}

export async function decodeNanoBanana3Scan(buffer, { side, left, top, width, height }, id, { provider } = {}) {
  const map = sharp(buffer, { limitInputPixels: 4_200_000 });
  const metadata = await map.metadata();
  if (metadata.width !== metadata.height) throw new Error(`The segmentation map is ${metadata.width} × ${metadata.height}. The analysis frame is square.`);
  // Krea can transcode its PNG output to JPEG. Verify the palette even for a supported image format.
  const kreaJpeg = provider === "krea" && metadata.format === "jpeg";
  if (metadata.format !== "png" && !kreaJpeg) {
    throw new Error(`The provider returned a ${metadata.format} image instead of a supported segmentation map.`);
  }
  const raw = await map.resize(side, side, { kernel: "nearest" }).toColourspace("srgb").ensureAlpha().raw().toBuffer();
  const masks = new Map();
  const jpegColors = kreaJpeg && width > 1 && height > 1 ? new Uint8Array(width * height) : null;
  let previous = 0, start = 0, offPalette = 0, foreground = 0;
  for (let pixel = 0; pixel <= width * height; pixel++) {
    let color = 0;
    if (pixel < width * height) {
      const index = ((top + Math.floor(pixel / width)) * side + left + pixel % width) * 4;
      const [r, g, b] = [raw[index], raw[index + 1], raw[index + 2]];
      if (raw[index + 3] >= 128 && Math.max(r, g, b) > 42) {
        foreground++;
        const red = Math.round(r / 85), green = Math.round(g / 85), blue = Math.round(b / 85);
        // Accept small color drift without creating extra objects from edge pixels.
        if ((r - red * 85) ** 2 + (g - green * 85) ** 2 + (b - blue * 85) ** 2 <= 42 ** 2) color = red * 16 + green * 4 + blue;
        else offPalette++;
      }
      if (jpegColors) jpegColors[pixel] = color;
    }
    if (color === previous) continue;
    if (previous) {
      if (!masks.has(previous)) masks.set(previous, { id: `${id}:${previous}`, width, height, runs: [], area: 0 });
      const mask = masks.get(previous);
      mask.runs.push(start, pixel - start);
      mask.area += pixel - start;
    }
    start = pixel;
    previous = color;
  }
  const offPaletteLimit = kreaJpeg ? .25 : .15;
  if (offPalette > Math.max(8, foreground * offPaletteLimit)) throw new Error("The segmentation map returned too many colors outside the requested mask palette.");
  const minimumArea = Math.max(1, Math.floor(width * height / 10000));
  const cores = jpegColors && jpegColorCoreAreas(jpegColors, width, height);
  const objects = [];
  for (const [color, mask] of masks) {
    if (mask.area < minimumArea) continue;
    // JPEG can create a parallel band in another palette color along an object edge. Require a same-color interior.
    if (cores && cores[color] < Math.min(minimumArea, mask.area * .1)) continue;
    objects.push(mask);
  }
  if (objects.some(mask => mask.runs.length > 262144) || objects.reduce((sum, mask) => sum + mask.runs.length, 0) > 2000000) {
    throw new Error("The selection map is too complex. Use manual selection for this image.");
  }
  return objects;
}

function jpegColorCoreAreas(colors, width, height) {
  const areas = new Uint32Array(64);
  for (let y = 0; y < height - 1; y++) for (let x = 0; x < width - 1; x++) {
    const i = y * width + x;
    const color = colors[i];
    if (color && color === colors[i + 1] && color === colors[i + width] && color === colors[i + width + 1]) areas[color]++;
  }
  return areas;
}
