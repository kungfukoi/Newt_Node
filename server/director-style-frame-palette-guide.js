import sharp from "sharp";

const maxSampleSide = 96;
const targetPixelBudget = 48_000;
const imageLimit = 64_000_000;
const guideSide = 1536;
const lutSide = 21;
const quantileCount = 192;
const iterations = 36;

export async function buildDirectorStyleFrameLightingGuide(image, references) {
  if (!references.length) throw new Error("A readable Mood Board image is required for Style Frame color matching.");
  const boardSide = Math.min(maxSampleSide, Math.floor(Math.sqrt(targetPixelBudget / references.length)));
  const [source, ...boards] = await Promise.all([readSamples(image, maxSampleSide), ...references.map(basis => readSamples(basis, boardSide))]);
  const target = boards.flat();
  if (!source.length || !target.length) throw new Error("No visible pixels are available for Style Frame color matching.");
  const lut = buildPaletteLut(source, target);
  const { data, info } = await sharp(image, { limitInputPixels: imageLimit }).rotate()
    .resize(guideSide, guideSide, { fit: "inside", withoutEnlargement: true })
    .toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  applyPaletteLut(data, lut);
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}

async function readSamples(image, sampleSide) {
  const pixels = await sharp(image, { limitInputPixels: imageLimit }).rotate().resize(sampleSide, sampleSide, { fit: "inside" })
    .toColourspace("srgb").ensureAlpha().raw().toBuffer();
  const samples = [];
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] >= 128) samples.push(colorCoordinates(pixels[i] / 255, pixels[i + 1] / 255, pixels[i + 2] / 255));
  }
  return samples;
}

// Keep luminance separate so chroma can follow the board while retaining local tonal detail.
function colorCoordinates(red, green, blue) {
  const luma = .2126 * red + .7152 * green + .0722 * blue;
  return [luma, blue - luma, red - luma];
}

function restoreColor(luma, blueDifference, redDifference) {
  const greenDifference = (-.2126 * redDifference - .0722 * blueDifference) / .7152;
  let scale = 1;
  for (const offset of [redDifference, greenDifference, blueDifference]) {
    if (offset > 0) scale = Math.min(scale, (1 - luma) / offset);
    if (offset < 0) scale = Math.min(scale, -luma / offset);
  }
  return [redDifference, greenDifference, blueDifference].map(offset => (luma + scale * offset) * 255);
}

function buildPaletteLut(source, target) {
  const sideMax = lutSide - 1;
  const grid = [];
  for (let red = 0; red < lutSide; red++) {
    for (let green = 0; green < lutSide; green++) {
      for (let blue = 0; blue < lutSide; blue++) grid.push(colorCoordinates(red / sideMax, green / sideMax, blue / sideMax));
    }
  }
  const original = grid.map(color => [...color]);
  for (let iteration = 0; iteration < iterations; iteration++) {
    const direction = paletteDirection(iteration);
    const from = quantiles(source, direction);
    const to = quantiles(target, direction);
    moveProjection(source, direction, from, to);
    moveProjection(grid, direction, from, to);
  }
  return grid.flatMap(([luma, blue, red], index) => restoreColor(
    Math.min(1, Math.max(0, .83 * luma + .17 * original[index][0])), blue, red
  ));
}

// Sample a fixed set of directions through the color distribution, starting with luma.
function paletteDirection(iteration) {
  if (!iteration) return [1, 0, 0];
  const luma = (iteration % 7 - 3) / 3.4;
  const radial = Math.sqrt(1 - luma * luma);
  const angle = iteration * 2.399963229728653;
  return [luma, radial * Math.cos(angle), radial * Math.sin(angle)];
}

function project(color, direction) {
  return color[0] * direction[0] + color[1] * direction[1] + color[2] * direction[2];
}

function quantiles(colors, direction) {
  const sorted = Float64Array.from(colors, color => project(color, direction)).sort();
  return Float64Array.from({ length: quantileCount + 1 }, (_, index) => sorted[Math.round(index * (sorted.length - 1) / quantileCount)]);
}

function moveProjection(colors, direction, from, to) {
  for (const color of colors) {
    const value = project(color, direction);
    let low = 0;
    let high = quantileCount;
    while (high - low > 1) {
      const mid = (low + high) >> 1;
      if (from[mid] <= value) low = mid;
      else high = mid;
    }
    const width = from[high] - from[low];
    const amount = width > 0 ? Math.min(1, Math.max(0, (value - from[low]) / width)) : .5;
    const shift = .72 * ((to[low] - from[low]) * (1 - amount) + (to[high] - from[high]) * amount);
    color[0] += direction[0] * shift;
    color[1] += direction[1] * shift;
    color[2] += direction[2] * shift;
  }
}

function applyPaletteLut(pixels, lut) {
  const stride = lutSide * 3;
  const plane = stride * lutSide;
  const maximum = lutSide - 1;
  const scale = maximum / 255;
  for (let offset = 0; offset < pixels.length; offset += 4) {
    const red = pixels[offset] * scale;
    const green = pixels[offset + 1] * scale;
    const blue = pixels[offset + 2] * scale;
    const baseRed = Math.min(maximum - 1, Math.floor(red));
    const baseGreen = Math.min(maximum - 1, Math.floor(green));
    const baseBlue = Math.min(maximum - 1, Math.floor(blue));
    const r = red - baseRed;
    const g = green - baseGreen;
    const b = blue - baseBlue;
    const base = baseRed * plane + baseGreen * stride + baseBlue * 3;
    for (let channel = 0; channel < 3; channel++) {
      const first = base + channel;
      const low = (lut[first] * (1 - b) + lut[first + 3] * b) * (1 - g)
        + (lut[first + stride] * (1 - b) + lut[first + stride + 3] * b) * g;
      const high = (lut[first + plane] * (1 - b) + lut[first + plane + 3] * b) * (1 - g)
        + (lut[first + plane + stride] * (1 - b) + lut[first + plane + stride + 3] * b) * g;
      pixels[offset + channel] = Math.min(255, Math.max(0, Math.round(low * (1 - r) + high * r)));
    }
  }
}
