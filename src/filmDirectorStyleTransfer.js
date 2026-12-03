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
  return boards.filter(item => {
    if (!item?.url || seen.has(item.url)) return false;
    seen.add(item.url);
    return true;
  }).map((item, index) => ({
    type: "style", tag: `@DirectorStyle${index + 1}`, url: item.url
  }));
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
