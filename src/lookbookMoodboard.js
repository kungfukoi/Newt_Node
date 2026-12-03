import { appendWorkflowContextFormFields } from "./workflowContext.js";

// A workflow owns its board inputs independently of library caches/collections.
export async function importLookbookMoodboardImages(examples, {
  workflowContext, uploadAsset, fetchImage, createId = () => crypto.randomUUID(), maxImages = 6
}) {
  const sources = (Array.isArray(examples) ? examples : []).slice(0, maxImages);
  if (!sources.length) throw new Error("This Look has no images to copy into the project.");
  const imported = [];
  for (const image of sources) {
    const candidates = [...new Set([image.localUrl, image.catalogUrl, image.url].filter(Boolean))];
    let blob;
    for (const url of candidates) {
      try {
        const response = await fetchImage(url);
        if (!response.ok) continue;
        const candidate = await response.blob();
        if (!candidate.size || !candidate.type.startsWith("image/")) continue;
        blob = candidate;
        break;
      } catch { /* A retired local cache may still have a catalog original. */ }
    }
    if (!blob) throw new Error(`Could not copy ${image.fileName || "a Look image"} into the project. Refresh the Look and try again.`);
    const form = new FormData();
    appendWorkflowContextFormFields(form, workflowContext);
    form.append("nodeType", "transfer");
    form.append("asset", blob, image.fileName || "look-example.jpg");
    const { response, data } = await uploadAsset(form);
    if (!response.ok || !data.asset?.localUrl) throw new Error(data.error || "Could not save the Mood Board image in the project.");
    // Retain catalog attribution but replace every storage field with project data.
    imported.push({ ...image, ...data.asset, id: createId() });
  }
  return imported;
}
