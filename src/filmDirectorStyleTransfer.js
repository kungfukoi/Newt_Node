import { normalizeFilmDirectorApproach } from "./filmDirectorApproaches.js";

export const filmDirectorStyleTransferMarker = "STYLETRANSFER OVERRIDE";

export function filmDirectorStyleTransferError(approach, references = [], frames = []) {
  if (normalizeFilmDirectorApproach(approach) !== "style-transfer") return "";
  if (!references.some(item => String(item?.url || "").trim())) return "Connect and lock a Mood Board in Director's Mood Board input before using StyleTransfer.";
  if (frames.some(Boolean)) return "StyleTransfer requires reference generation. Move Start/End Frame images to Reference Images so the model receives the moodboard style rather than locking an unstyled frame.";
  return "";
}

export function filmDirectorStyleTransferReferences(approach, boards = []) {
  if (normalizeFilmDirectorApproach(approach) !== "style-transfer") return [];
  const seen = new Set();
  const examples = boards.flatMap(board => {
    const images = (board?.images || []).map(item => ({ url: item?.fullResolutionUrl || item?.url || item?.localUrl })).filter(item => item.url);
    return images.length ? images : [board];
  });
  return examples.filter(item => {
    if (!item?.url || seen.has(item.url)) return false;
    seen.add(item.url);
    return true;
  }).map((item, index) => ({
    type: "style", tag: `@DirectorStyle${index + 1}`, url: item.url
  }));
}

export function filmDirectorStyleTransferBoardSources(items = []) {
  return items.filter(({ source }) => source?.type !== "transfer" || (source.data?.locked && source.data?.activated))
    .map(({ source }) => ({ url: source?.data?.resultUrl || "", images: source?.data?.transferImages || [] }));
}

export const seedanceStyleTransferHeader = "SEEDANCE STYLETRANSFER REFERENCE PLAN v2";
export const seedanceStyleTransferExecution = "\n\nScene execution:\n";

// Compile only at submission. The complete editable Director package is retained.
export function compileSeedanceStyleTransferPrompt({ prompt = "", filmDirector, imageReferences = [] } = {}) {
  if (normalizeFilmDirectorApproach(filmDirector?.approach) !== "style-transfer") return String(prompt || "");
  const references = filmDirector.references || [];
  const roleFor = item => references.find(reference => reference?.url === item.url)?.type || "content";
  const styleTags = imageReferences.flatMap((item, index) => roleFor(item) === "style" ? [`@Image${index + 1}`] : []);
  if (!styleTags.length) throw new Error("StyleTransfer has no bound moodboard image in the submitted reference slots.");
  const roles = imageReferences.map((item, index) => {
    const tag = `@Image${index + 1}`;
    switch (roleFor(item)) {
      case "style": return `${tag}: rendering technique ONLY. ${tag === styleTags[0] ? "Primary rendering exemplar." : "Reinforce the primary exemplar's shared visual traits; do not average incompatible media."} Exclude its people, objects, locations, composition, text and panel layout.`;
      case "character": return `${tag}: character identity, recognizable features, hair, body design and wardrobe ONLY. Reconstruct this same character in the style-example medium, including the face. Its source rendering, skin shading, surface finish and background are not visual targets.`;
      case "location": return `${tag}: location geometry, architecture and spatial layout ONLY. Reconstruct the entire environment in the style-example medium; use the style examples for light, palette, edges and surface treatment.`;
      case "prop": return `${tag}: prop identity and design ONLY. Reconstruct it using the style examples' marks, shading and surface treatment.`;
      default: return `${tag}: supplemental scene-content reference ONLY. The moodboard examples, not this image, define rendering style.`;
    }
  });
  const style = String(filmDirector.styleDirection || "").trim();
  const body = String(prompt || "")
    .replace(/^STYLETRANSFER OVERRIDE:[^\n]*(?:\n|$)/gm, "")
    .replace(/^Director reference bindings:[^\n]*(?:\n|$)/gm, "")
    .replace(/^Scene rules:[^\n]*(?:\n|$)/gm, "")
    .replace(style ? `Style Direction:\n${style}` : /^$/, "")
    .replace(/\n{3,}/g, "\n\n").trim();
  return [
    seedanceStyleTransferHeader,
    `${filmDirectorStyleTransferMarker}: Generate the requested subjects and action entirely in the visual medium of ${styleTags.join(", ")}, from the first frame to the last. Match how shapes, faces, edges, light and surfaces are constructed, not merely color or a filter. All other references supply content only. Recognizable identity and wardrobe remain; their original rendering does not.`,
    "Reference roles (submission order):\n" + roles.join("\n"),
    style ? `Target rendering treatment:\n${style}` : "Derive the target medium, mark-making, shape language, shading, palette and detail density directly from the style examples.",
    "Apply that same medium to the complete frame: character faces, skin, hair, clothing, props and background. For illustrated references, construct forms with the shown lines, marks and shading rather than retaining a photographic or 3D-rendered scene underneath an effect. The scene inputs and prompt supply every subject and action; borrow no subject from a style example."
  ].join("\n\n") + seedanceStyleTransferExecution + body;
}

export function filmDirectorStyleTransferOverride(references = [], { compact = false } = {}) {
  const tags = references.filter(item => item?.type === "style" && item?.tag).map(item => item.tag);
  if (!tags.length) return "";
  if (compact) return `${filmDirectorStyleTransferMarker}: ${tags.join(", ")} controls ALL rendering style; inputs/prompt control subjects and action. Never copy board content.`;
  return `${filmDirectorStyleTransferMarker}: Render every frame entirely in the visual style of ${tags.join(", ")}. The moodboard is the sole style authority and overrides ALL conflicting styles in text, Style nodes, character sheets, locations, props, storyboards, start/end frames and reference videos. Match its rendering medium, linework, shape language, shading, palette, lighting treatment, surface texture and detail density throughout. Re-render the supplied scene assets in that style while preserving recognizable identity, wardrobe, geography, action and camera choreography. Never copy the board's subjects, text, panel borders or collage layout. Do not dilute illustration into photorealism or add cinematic/live-action defaults absent from the board.`;
}

// Supplemental prompts and local Style overrides must not reverse this policy.
export function retainFilmDirectorStyleTransferOverride(prompt = "") {
  const text = String(prompt || "");
  const block = text.match(/STYLETRANSFER OVERRIDE:[^\n]+/)?.[0];
  return block && !text.trimEnd().endsWith(block) ? `${text}\n\n${block}` : text;
}
