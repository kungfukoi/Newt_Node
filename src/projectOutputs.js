import { capitalizeMediaType, fileNameFromLocalUrl, isLocalOutputUrl, mimeForOutputItem, outputMediaTypeForUrl } from "./mediaAssets.js";
import { normalizedResultItems } from "./mediaResults.js";

const defaultMaxProjectOutputItems = Infinity;

export function buildProjectOutputItems({
  nodes = [],
  history = [],
  catalog = [],
  projectId,
  projectName,
  getNodeResultMediaType,
  titleFallback,
  includeInputs = false,
  assetScope = "project",
  maxItems = defaultMaxProjectOutputItems
}) {
  const outputMap = new Map();

  nodes.forEach((node) => {
    const type = getNodeResultMediaType?.(node) || "";
    if (!type) return;
    const outputs = normalizedResultItems(node.data.resultItems, node.data.resultUrl, type)
      .filter((item) => isLocalOutputUrl(item.url) || includeInputs && /^\/(uploads|workflow-assets)\//.test(item.url))
      .map((item, index) => ({
        managedInput: includeInputs,
        id: `node:${node.id}:${index}:${item.url}`,
        url: item.url,
        thumbnailUrl: item.thumbnailUrl || "",
        type: item.type || type,
        label: item.label || `${node.data.title || titleFallback?.(node.type) || node.type || "Node"} ${index + 1}`,
        fileName: item.fileName || fileNameFromLocalUrl(item.url),
        mimeType: item.mimeType || mimeForOutputItem(item),
        createdAt: resultCreatedAt(item)
      }));
    // The producer appends results. Use that order when a saved result has no timestamp.
    const inDisplayOrder = assetScope === "canvas"
      ? [...outputs.filter(item => item.createdAt), ...outputs.filter(item => !item.createdAt).reverse()]
      : outputs;
    inDisplayOrder.forEach(item => addProjectOutput(outputMap, item));
  });

  history
    .filter((item) => historyProjectMatches(item, projectId, projectName))
    .forEach((item, historyIndex) => {
      historyOutputUrls(item).forEach((url, urlIndex) => {
        const type = outputMediaTypeForUrl(url, item.mediaType);
        if (!type) return;
        addProjectOutput(outputMap, {
          id: `history:${item.id || historyIndex}:${urlIndex}`,
          url,
          thumbnailUrl: historyThumbnailUrl(item, urlIndex),
          type,
          label: historyOutputLabel(item, type, urlIndex),
          fileName: historyOutputFileName(item, url, urlIndex),
          mimeType: mimeForOutputItem({ url, type }),
          createdAt: item.createdAt || ""
        });
      });
    });

  catalog.forEach((item) => addProjectOutput(outputMap, item));

  return [...outputMap.values()]
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")))
    .slice(0, maxItems);
}

function resultCreatedAt(item) {
  if (item.createdAt) return item.createdAt;
  if (!Number.isFinite(item.previewCompletedAt)) return "";
  const date = new Date(item.previewCompletedAt);
  return Number.isFinite(date.getTime()) ? date.toISOString() : "";
}

export function timestampPublishedOutputs(data, patch, createdAt) {
  if (!Array.isArray(patch.resultItems) || !["running", "complete", "error"].includes(patch.status)) return patch;
  const previousItems = Array.isArray(data.resultItems) ? data.resultItems : [];
  const previous = new Map(previousItems.filter(item => item?.url).map(item => [item.url, item]));
  if (data.resultUrl && !previous.has(data.resultUrl)) previous.set(data.resultUrl, { url: data.resultUrl });
  return { ...patch, resultItems: patch.resultItems.map(item => {
    if (!isLocalOutputUrl(item?.url) || resultCreatedAt(item)) return item;
    const existing = previous.get(item.url);
    const timestamp = existing ? resultCreatedAt(existing) : createdAt;
    return timestamp ? { ...item, createdAt: timestamp } : item;
  }) };
}

export function adjacentProjectOutputImage(items = [], currentItem = null, direction = 1) {
  const images = items.filter((item) => item?.type === "image" && item.url);
  if (images.length < 2 || currentItem?.type !== "image") return null;

  const currentIndex = images.findIndex((item) => (
    (currentItem.id && item.id === currentItem.id) || item.url === currentItem.url
  ));
  if (currentIndex < 0) return null;

  const step = Number(direction) < 0 ? -1 : 1;
  return images[(currentIndex + step + images.length) % images.length];
}

function addProjectOutput(outputMap, item) {
  if (!item?.url || !(isLocalOutputUrl(item.url) || item.managedInput && /^\/(uploads|workflow-assets)\//.test(item.url))) return;
  if (outputMap.has(item.url)) {
    const existing = outputMap.get(item.url);
    outputMap.set(item.url, {
      ...item,
      ...existing,
      createdAt: existing.createdAt || item.createdAt,
      fileName: existing.fileName || item.fileName,
      mimeType: existing.mimeType || item.mimeType
    });
    return;
  }
  outputMap.set(item.url, item);
}

function historyProjectMatches(item, projectId, projectName) {
  const project = item?.project || {};
  const cleanProjectId = String(projectId || "").trim();
  const cleanProjectName = String(projectName || "").trim();
  const genericNames = new Set(["", "Untitled", "Untitled node project", "Node workspace"]);

  if (cleanProjectId) return project.id === cleanProjectId;
  if (!genericNames.has(cleanProjectName)) return project.name === cleanProjectName && project.id !== "node-workspace";
  return false;
}

function historyOutputLabel(item, type, urlIndex) {
  if (Array.isArray(item.outputLabels) && item.outputLabels[urlIndex]) return item.outputLabels[urlIndex];
  if (isTransitionBuilderHistoryItem(item)) {
    if (urlIndex === 0) return "Mask-Influenced Morph";
    if (urlIndex === 1) return "Raw LoRA Morph";
    if (urlIndex === 2) return "Influence Mask";
    return `Transition Output ${urlIndex + 1}`;
  }

  const label = item.node?.title || item.modelName || `${capitalizeMediaType(type)} output`;
  return urlIndex > 0 ? `${label} ${urlIndex + 1}` : label;
}

function historyOutputFileName(item, url, urlIndex) {
  if (Array.isArray(item.outputFileNames) && item.outputFileNames[urlIndex]) return item.outputFileNames[urlIndex];
  if (urlIndex === 0 && item.outputFileName) return item.outputFileName;
  return fileNameFromLocalUrl(url);
}

function isTransitionBuilderHistoryItem(item = {}) {
  const value = [item.modelName, item.endpoint, item.mode].map((part) => String(part || "").toLowerCase()).join(" ");
  return value.includes("wanwarp") || value.includes("transition builder") || value.includes("local/transition-builder");
}

function historyOutputUrls(item) {
  const urls = [];
  if (Array.isArray(item.localModels)) urls.push(...item.localModels);
  if (item.localModel) urls.push(item.localModel);
  if (Array.isArray(item.localVideos)) urls.push(...item.localVideos);
  if (item.localVideo) urls.push(item.localVideo);
  if (Array.isArray(item.localAudios)) urls.push(...item.localAudios);
  if (item.localAudio) urls.push(item.localAudio);
  if (!item.localModel) {
    if (Array.isArray(item.localImages)) urls.push(...item.localImages);
    if (item.localImage) urls.push(item.localImage);
  }
  return [...new Set(urls.filter(isLocalOutputUrl))];
}

function historyThumbnailUrl(item, index) {
  if (Array.isArray(item.localThumbnails) && item.localThumbnails[index]) return item.localThumbnails[index];
  return index === 0 ? item.localThumbnail || "" : "";
}
