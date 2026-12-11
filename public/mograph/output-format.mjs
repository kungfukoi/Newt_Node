export const outputRatios = ["1:1", "16:9", "9:16", "4:3", "3:4"];
export const outputResolutions = ["4K", "1080p", "720p", "480p", "640 px"];
const shortEdge = { "4K":2160, "1080p":1080, "720p":720, "480p":480 };
const previousPresets = { 640:"640 px", 1280:"720p", 1920:"1080p" };

export function outputFormat({ ratio = "1:1", resolution, edge } = {}) {
  resolution ??= previousPresets[edge ?? 640];
  if (!outputRatios.includes(ratio) || !outputResolutions.includes(resolution)) throw Error("Choose a supported Face Director output format.");
  const [x, y] = ratio.split(":").map(Number);
  const scale = resolution === "640 px" ? 640 / Math.max(x, y) : shortEdge[resolution] / Math.min(x, y);
  // H.264 4:2:0 needs even dimensions, including 854 × 480 widescreen.
  const width = 2 * Math.round(x * scale / 2), height = 2 * Math.round(y * scale / 2);
  return { ratio, resolution, width, height, edge:Math.max(width, height) };
}

// LTX direct control uses a 64-pixel grid. Centre the delivery frame in this
// canvas and remove only the added margins after the provider returns.
export function renderSize(format, paid) {
  const { width, height } = format;
  return paid ? { width: Math.ceil(width / 64) * 64, height: Math.ceil(height / 64) * 64 } : { width, height };
}

export function supportedDelivery(width, height) {
  return outputResolutions.some(resolution => outputRatios.some(ratio => {
    const size = outputFormat({ resolution, ratio });
    return size.width === width && size.height === height;
  }));
}
