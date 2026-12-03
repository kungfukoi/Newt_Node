export const seedanceImageReferenceLimit = 9;
export const seedance25ImageReferenceLimit = 30;

export function mergeSeedanceDirectorReferences({
  directUrls = [],
  directLabels = [],
  directorReferences = [],
  limit = seedanceImageReferenceLimit
} = {}) {
  const orderedReferences = [...directorReferences.filter(item => item?.type === "style"), ...directorReferences.filter(item => item?.type !== "style")];
  const directorItems = orderedReferences.map((reference) => ({
    url: reference?.url,
    label: reference?.tag || reference?.label
  }));
  const directItems = directUrls.map((url, index) => ({
    url,
    label: directLabels[index]
  }));
  const effectiveLimit = Math.max(0, Number(limit) || seedanceImageReferenceLimit);
  if (directorReferences.some(item => item?.type === "style")
    && new Set([...directorItems, ...directItems].map(item => String(item?.url || "").trim()).filter(Boolean)).size > effectiveLimit) {
    throw new Error(`StyleTransfer exceeds the model's ${effectiveLimit}-image reference limit. Reduce connected references or select Seedance 2.5; no scene or moodboard reference was dropped.`);
  }
  const seen = new Set();
  const references = [...directorItems, ...directItems]
    .filter((item) => {
      const url = String(item?.url || "").trim();
      if (!url || seen.has(url)) return false;
      seen.add(url);
      return true;
    })
    .slice(0, effectiveLimit);

  return {
    urls: references.map((item) => item.url),
    labels: references.map((item) => item.label || "")
  };
}
