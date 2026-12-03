import { normalizeFilmDirectorApproach } from "./filmDirectorApproaches.js";

export const filmDirectorStyleTransferMarker = "STYLETRANSFER OVERRIDE";
export const directorStyleFrameTag = "@DirectorStyleFrame";

const missingStyleReport = /\bStyle\s*Transfer(?:\s+(?:is|remains))?\s+blocked\b[^.!?\n]*(?:[.!?]|(?=\n|$))/gi;

export function removeFilmDirectorMissingStyleReport(value = "") {
  return String(value || "").replace(missingStyleReport, "").trim();
}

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
    const images = (board?.images || []).map(item => ({ url: item?.fullResolutionUrl || item?.url || item?.localUrl, boardUrl: board.url })).filter(item => item.url);
    return images.length ? images : [board];
  });
  return examples.filter(item => {
    if (!item?.url || seen.has(item.url)) return false;
    seen.add(item.url);
    return true;
  }).map((item, index) => ({
    type: "style", tag: `@DirectorStyle${index + 1}`, url: item.url, ...(item.boardUrl ? { boardUrl: item.boardUrl } : {})
  }));
}

export function filmDirectorStyleTransferBoardSources(items = []) {
  return items.filter(({ source }) => source?.type !== "transfer" || (source.data?.locked && source.data?.activated))
    .map(({ source }) => ({ url: source?.data?.resultUrl || "", images: source?.data?.transferImages || [], look: source?.data?.libraryBoardPrompt || "" }));
}

export const seedanceStyleTransferHeader = "SEEDANCE STYLETRANSFER REFERENCE PLAN v2";
export const seedanceStyleTransferExecution = "\n\nScene execution:\n";

// Compile only at submission. The complete editable Director package is retained.
export function compileSeedanceStyleTransferPrompt({ prompt = "", filmDirector, imageReferences = [], header = seedanceStyleTransferHeader, referenceTag = (_item, index) => `@Image${index + 1}` } = {}) {
  if (normalizeFilmDirectorApproach(filmDirector?.approach) !== "style-transfer") return String(prompt || "");
  const references = filmDirector.references || [];
  const frame = references.find(reference => reference.tag === directorStyleFrameTag);
  const frameIndex = frame ? imageReferences.findIndex(item => item.url === frame.url) : -1;
  if (frame && frameIndex < 0) throw new Error("The approved Director Style Frame is missing from the submitted reference slots.");
  const frameTag = frameIndex < 0 ? "" : referenceTag(imageReferences[frameIndex], frameIndex);
  const roleFor = item => frame && frame.url === item.url ? "style-frame" : references.find(reference => reference?.url === item.url)?.type || "content";
  const styleTags = imageReferences.flatMap((item, index) => roleFor(item) === "style" ? [referenceTag(item, index)] : []);
  if (!styleTags.length) throw new Error("StyleTransfer has no bound moodboard image in the submitted reference slots.");
  const roles = imageReferences.map((item, index) => {
    const tag = referenceTag(item, index);
    switch (roleFor(item)) {
      case "style-frame": return `${tag}: approved image of this scene and the primary rendering reference for the entire video. Start in its established look and preserve its drawing, shadow shapes, palette and surface treatment through the requested motion and cuts.`;
      case "style": return `${tag}: rendering technique ONLY. ${tag === styleTags[0] ? "Primary rendering exemplar." : "Reinforce the primary exemplar's shared visual traits; do not average incompatible media."} Exclude its people, objects, locations, composition, text and panel layout.`;
      case "character": return `${tag}: character identity, recognizable features, hair, body design and wardrobe ONLY. Reconstruct this same character in the style-example medium, including the face. Its source rendering, skin shading, surface finish and background are not visual targets.`;
      case "location": return `${tag}: location geometry, architecture and spatial layout ONLY. Reconstruct the entire environment in the style-example medium; use the style examples for light, palette, edges and surface treatment.`;
      case "prop": return `${tag}: prop identity and design ONLY. Reconstruct it using the style examples' marks, shading and surface treatment.`;
      default: return `${tag}: supplemental scene-content reference ONLY. The moodboard examples, not this image, define rendering style.`;
    }
  });
  const styleSection = String(prompt || "").match(/(?:^|\n)Style Direction:\n([\s\S]*?)(?=\n\n(?:Camera Direction|Scene Continuity|Shot List|Additional direction):|$)/)?.[1];
  const savedStyle = String(styleSection || filmDirector.styleDirection || "").trim();
  // An old planner's missing-attachment report is not visual direction.
  // Bound style images can supply the rendering directly.
  const currentStyle = savedStyle === removeFilmDirectorMissingStyleReport(savedStyle) ? savedStyle : "";
  // Keep useful craft direction while leaving palette and lighting to the approved visual references.
  const style = frameTag ? currentStyle.split(/(?<=[.!?])\s+|\n+/)
    .filter(line => !/\b(?:colou?r\w*|palette|hue\w*|chrom[aeo]\w*|saturat\w*|desaturat\w*|grade|grading|tint\w*|monochrome|grayscale|sepia|black[- ]and[- ]white|crimson|vermili?on|red|orange|yellow|green|cyan|blue|navy|violet|pink|purple|gray|grey|neon|warm|cool|lighting|illumination)\b/i.test(line)).join(" ")
    : currentStyle;
  const body = removeFilmDirectorMissingStyleReport(prompt)
    .replace(/^STYLETRANSFER OVERRIDE:[^\n]*(?:\n|$)/gm, "")
    .replace(/^Director reference bindings:[^\n]*(?:\n|$)/gm, "")
    .replace(/^Scene rules:[^\n]*(?:\n|$)/gm, "")
    .replace(/(?:^|\n)Style Direction:\n[\s\S]*?(?=\n\n(?:Camera Direction|Scene Continuity|Shot List|Additional direction):|$)/, "")
    .replace(/\n{3,}/g, "\n\n").trim();
  return [
    header,
    frameTag && `Approved opening shot: ${frameTag} establishes how this scene looks in the moodboard medium. Animate the planned action and preserve its rendering of the subjects and set across the whole frame and every cut. Use source character, location and prop pictures only to resolve content details.`,
    `${filmDirectorStyleTransferMarker}: Generate the requested subjects and action entirely in the visual medium of ${styleTags.join(", ")}, from the first frame to the last. Match how shapes, faces, edges, light and surfaces are constructed, not merely color or a filter. All other references and scene, camera or continuity text supply content only; any embedded medium, palette or rendering direction is superseded by these style images. Recognizable identity and wardrobe remain; their original rendering does not.`,
    "Reference roles (submission order):\n" + roles.join("\n"),
    style ? `${frameTag ? "Supplemental Style Direction (only where it matches the approved frame and moodboard)" : "Target rendering treatment"}:\n${style}` : "Derive the target medium, mark-making, shape language, shading, palette and detail density directly from the style examples.",
    "Apply that same medium to the complete frame: character faces, skin, hair, clothing, props and background. For illustrated references, construct forms with the shown lines, marks and shading rather than retaining a photographic or 3D-rendered scene underneath an effect. The scene inputs and prompt supply every subject and action; borrow no subject from a style example."
  ].filter(Boolean).join("\n\n") + seedanceStyleTransferExecution + body;
}

export function filmDirectorStyleTransferOverride(references = [], { compact = false } = {}) {
  const frame = references.some(item => item?.tag === directorStyleFrameTag)
    ? ` Follow the approved scene rendering in ${directorStyleFrameTag} throughout the shot.` : "";
  const tags = references.filter(item => item?.type === "style" && item?.tag && item.tag !== directorStyleFrameTag).map(item => item.tag);
  if (!tags.length) return "";
  if (compact) return `${filmDirectorStyleTransferMarker}: ${tags.join(", ")} controls ALL rendering style; inputs/prompt control subjects and action. Never copy board content.${frame}`;
  return `${filmDirectorStyleTransferMarker}: Render every frame entirely in the visual style of ${tags.join(", ")}. The moodboard is the sole style authority and overrides ALL conflicting styles in text, Style nodes, character sheets, locations, props, storyboards, start/end frames and reference videos. Match its rendering medium, linework, shape language, shading, palette, lighting treatment, surface texture and detail density throughout. Re-render the supplied scene assets in that style while preserving recognizable identity, wardrobe, geography, action and camera choreography. Never copy the board's subjects, text, panel borders or collage layout. Do not dilute illustration into photorealism or add cinematic/live-action defaults absent from the board.${frame}`;
}

// Supplemental prompts and local Style overrides must not reverse this policy.
export function retainFilmDirectorStyleTransferOverride(prompt = "") {
  const text = String(prompt || "");
  const block = text.match(/STYLETRANSFER OVERRIDE:[^\n]+/)?.[0];
  return block && !text.trimEnd().endsWith(block) ? `${text}\n\n${block}` : text;
}

export function filmDirectorStyleTransferDraftPatch(data = {}, hasStyleImages = false) {
  if (!hasStyleImages || normalizeFilmDirectorApproach(data.skillApproach) !== "style-transfer") return null;
  const patch = {};
  for (const field of ["styleDirection", "motionDirection", "motionBrief", "sceneOverview", "shotList", "shotListNotes", "resultText"]) {
    const value = String(data[field] || "").trim();
    const cleaned = removeFilmDirectorMissingStyleReport(value);
    if (value !== cleaned) patch[field] = cleaned;
  }
  if (Object.hasOwn(patch, "styleDirection")) {
    const styleDirection = "Render the complete frame in the connected moodboard's exact visual medium. Derive linework, shape language, face construction, shading, palette, lighting, texture and detail density from its actual images. Character and location references supply identity and geography only; re-render them in that medium. Transfer no moodboard subjects, text or composition.";
    patch.styleDirection = styleDirection;
    if (data.resultText) patch.resultText = (patch.resultText ?? data.resultText)
      .replace(/(^|\n)Style Direction:\n[\s\S]*?(?=\n\n(?:Camera Direction|Scene Continuity|Shot List|Additional direction):|$)/, `$1Style Direction:\n${styleDirection}`);
  }
  return Object.keys(patch).length ? patch : null;
}
