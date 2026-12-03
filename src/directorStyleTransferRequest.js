import { normalizeFilmDirectorApproach } from "./filmDirectorApproaches.js";
import { compileSeedanceStyleTransferPrompt, directorStyleFrameTag } from "./filmDirectorStyleTransfer.js";

// Source tags are translated by each model's existing native reference mapper.
export function compileDirectorStyleTransferPrompt({ prompt, filmDirector, imageReferences = filmDirector?.references || [], compact = false }) {
  const compiled = compileSeedanceStyleTransferPrompt({ prompt, filmDirector, imageReferences,
    header: "DIRECTOR STYLETRANSFER REFERENCE PLAN v2",
    referenceTag: (item, index) => `@${String(item.tag || item.label || `Image${index + 1}`).replace(/^@/, "")}`
  });
  if (!compact || normalizeFilmDirectorApproach(filmDirector?.approach) !== "style-transfer") return compiled;
  const frame = imageReferences.some(item => item.tag === directorStyleFrameTag)
    ? ` Animate the planned scene in the approved rendering of ${directorStyleFrameTag} throughout.` : "";
  const styles = imageReferences.filter(item => item.type === "style" && item.tag !== directorStyleFrameTag).map(item => item.tag || item.label).join(", ");
  const content = imageReferences.filter(item => item.type !== "style").map(item => item.tag || item.label).join(", ");
  const execution = compiled.split("\n\nScene execution:\n")[1] || "";
  return `STYLETRANSFER OVERRIDE: ${styles} define the whole frame's rendering medium, faces, lines, shading and palette ONLY. ${content || "Other inputs"} supply subject identity/layout ONLY. Re-render all content in the moodboard medium.${frame}\n${execution}`;
}

export function prepareDirectorStyleTransferRequest({ prompt, filmDirector, model, directReferenceUrls = [] }) {
  if (normalizeFilmDirectorApproach(filmDirector?.approach) !== "style-transfer") return { prompt, filmDirector };
  let references = filmDirector.references || [];
  const limit = /kling/i.test(model) ? /4k/i.test(model) ? 7 : 4 : /gemini/i.test(model) ? 6 : Infinity;
  const count = refs => new Set([...refs.map(item => item.url), ...directReferenceUrls].filter(Boolean)).size;
  if (count(references) > limit) {
    const boards = new Map();
    const aliases = new Map();
    references = references.flatMap(item => {
      if (item.type !== "style" || !item.boardUrl) return [item];
      const first = boards.get(item.boardUrl);
      if (first) { aliases.set(item.tag, first.tag); return []; }
      const bundled = { ...item, url: item.boardUrl };
      boards.set(item.boardUrl, bundled);
      return [bundled];
    });
    const rewrite = text => String(text || "").replace(/@[A-Za-z0-9_-]+/g, tag => aliases.get(tag) || tag);
    prompt = rewrite(prompt);
    filmDirector = { ...filmDirector, finalPrompt: rewrite(filmDirector.finalPrompt), styleDirection: rewrite(filmDirector.styleDirection), references };
  }
  if (count(references) > limit) throw Object.assign(new Error(`StyleTransfer exceeds ${model}'s ${limit}-reference limit even with compiled moodboards. Reduce scene references before running.`), { status: 400 });
  return { prompt, filmDirector };
}
