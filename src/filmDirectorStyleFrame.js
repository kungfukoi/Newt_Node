import { normalizeFilmDirectorApproach } from "./filmDirectorApproaches.js";
import { normalizeFilmDirectorAspectRatio } from "./filmDirectorAspectRatios.js";
import { directorStyleFrameTag, removeFilmDirectorMissingStyleReport } from "./filmDirectorStyleTransfer.js";
import { imageModelNames } from "./modelOptions.js";
import { portableStylePrompt } from "./styleLibrary.js";
import { buildColorGradePrompt } from "./colorLook.js";

export const directorStyleFrameModel = imageModelNames.seedream55;
export const directorStyleFrameRequired = "Render and approve a Style Frame in the connected Director before generating video.";

export function filmDirectorStyleFrameSource(data, references, boards = [], characterImages = []) {
  if (normalizeFilmDirectorApproach(data?.skillApproach) !== "style-transfer" || !data.skillDirectorBuilt
    || data.skillDirectorOutputStale || !data.resultText || !references.some(item => item.type === "style")) return null;
  const shots = String(data.shotList || "").trim().split(/\n(?=\s*CUT\s+\d+\b)/i);
  const shot = shots.find(part => /^\s*CUT\s+\d+\b/i.test(part)) || shots[0];
  const moodboards = boards.filter(board => board.url).map(board => ({
    url: board.url,
    look: portableStylePrompt(board.look),
    imageUrls: references.filter(reference => reference.type === "style" && (reference.boardUrl === board.url || reference.url === board.url)).map(reference => reference.url)
  })).filter(board => board.imageUrls.length);
  return {
    aspectRatio: normalizeFilmDirectorAspectRatio(data.skillAspectRatio),
    scene: removeFilmDirectorMissingStyleReport(data.sceneOverview),
    camera: removeFilmDirectorMissingStyleReport(data.motionDirection || data.motionBrief),
    style: removeFilmDirectorMissingStyleReport(data.styleDirection),
    shot: removeFilmDirectorMissingStyleReport(shot),
    finalPrompt: removeFilmDirectorMissingStyleReport(data.resultText),
    references: references.map(({ type, tag, url }) => ({ type, tag, url })),
    ...(moodboards.length ? { moodboards } : {}),
    ...(characterImages.length ? { characterImages } : {})
  };
}

export function filmDirectorStyleFrameIsCurrent(frame, source) {
  if (!frame?.url || !frame.source || !source) return false;
  if (Object.hasOwn(frame.source, "moodboards") || Object.hasOwn(frame.source, "characterImages")) return JSON.stringify(frame.source) === JSON.stringify(source);
  const { moodboards, characterImages, ...legacySource } = source;
  return JSON.stringify(frame.source) === JSON.stringify(legacySource);
}

export function approvedFilmDirectorStyleFrameReference(frame, source) {
  if (frame?.approved !== true || !filmDirectorStyleFrameIsCurrent(frame, source)) return null;
  return { url: frame.url, type: "style", tag: directorStyleFrameTag };
}

export function filmDirectorStyleFrameImageRequest(source, paletteByUrl) {
  const styleReferences = source.references.filter(item => item.type === "style");
  const compiledBoards = source.moodboards || [];
  const registeredExamples = new Set(compiledBoards.flatMap(board => board.imageUrls));
  const boards = [
    ...compiledBoards,
    ...styleReferences.filter(({ url }) => !registeredExamples.has(url)).map(({ url }) => ({ imageUrls: [url] }))
  ];
  const visualBoards = boards.map((board, index) => {
    const readableExamples = board.imageUrls.filter(url => paletteByUrl.get(url)?.length);
    const compiled = paletteByUrl.get(board.url)?.length ? [board.url] : [];
    const urls = compiled.length ? compiled : readableExamples;
    if (!urls.length) throw new Error(`Could not read a visual reference for Mood Board ${index + 1}.`);
    const sampleUrls = readableExamples.length ? readableExamples : compiled;
    return {
      ...board,
      urls,
      sampleUrls,
      samples: sampleUrls.map(url => paletteByUrl.get(url))
    };
  });
  const characterImages = new Map((source.characterImages || []).map(image => [image.tag, image]));
  const sceneReferences = source.references.filter(item => item.type !== "style")
    .map(item => item.type === "character" ? { ...item, ...characterImages.get(item.tag) } : item);
  const ordered = [
    ...sceneReferences.filter(item => item.type !== "character"),
    ...visualBoards.flatMap((board, boardIndex) => board.urls.map((url, imageIndex) => ({
      type: "style", url, label: board.urls.length === 1 && visualBoards.length === 1
        ? "MOOD_BOARD.png" : `Mood Board ${boardIndex + 1} Image ${imageIndex + 1}`
    }))),
    ...sceneReferences.filter(item => item.type === "character")
  ];
  const styleUrls = new Set(ordered.filter(item => item.type === "style").map(item => item.url));
  const seen = new Set();
  const imagePromptItems = [];
  const roles = ordered.flatMap(({ type, tag, url, label }) => {
    if ((type !== "style" && styleUrls.has(url)) || seen.has(url)) return [];
    seen.add(url);
    const name = label || tag.replace(/^@/, "");
    const lightingGuide = type === "location";
    const index = imagePromptItems.push({ url, label: name, role: type === "style" ? "moodboard" : "scene", ...(lightingGuide ? { lightingGuide } : {}) });
    const role = type === "style"
      ? "visual authority for drawing, surface treatment, palette and lighting. Render one image of the planned scene and exclude board subjects and collage layout."
      : lightingGuide
        ? "moodboard-lit location guide. Use its set geometry and the visible placement and intensity of each colored light zone. Carry those colors onto the surrounding surfaces and the character."
        : `neutral ${type} guide for identity, design and geometry only. Re-render its materials, lights and bounced light using the moodboard colors.`;
    const reference = label && tag ? `${name}, ${tag.startsWith("@") ? tag : `@${tag}`}` : name;
    return [`Image ${index} (${reference}): ${role}`];
  });
  const palette = visualBoards.map((board, index) => {
    const name = visualBoards.length === 1 ? "Mood board" : `Mood board ${index + 1}`;
    return [`${name} visual notes (style and color only): ${board.look || "Use the visible treatment in the reference."}`, styleFramePaletteGuide(board.samples)].join("\n");
  }).join("\n\n");
  const scenePlan = source.finalPrompt.replace(/(?:^|\n)Style Direction:\n[\s\S]*?(?=\n\n(?:Camera Direction|Scene Continuity|Shot List|Additional direction):|$)/i, "");
  const prompt = [
    "Render one complete opening frame. The locked moodboard has final authority over the rendering medium, linework, palette, saturation and lighting. Use the other references and the scene plan for subject identity, geography, pose and camera framing only. Disregard conflicting style, palette or lighting directions elsewhere in the request.",
    `LOCKED MOODBOARD STYLE AND COLOR\n${palette}`,
    roles.join("\n"),
    source.scene && `Scene context:\n${source.scene}`,
    source.camera && `Camera:\n${source.camera}`,
    source.shot && `Opening shot (choose its opening instant only):\n${source.shot}`,
    !source.shot && !source.scene && `Scene plan (choose the opening instant only):\n${scenePlan}`,
    "Use any moodboard-lit location guide to place the separate colored light zones. Keep the strongest tones visible together in the same frame and carry them through direct light, shadows and bounce on the character and environment. Preserve the moodboard's contrast and saturation. Keep a monochrome board monochrome."
  ].filter(Boolean).join("\n\n");
  const paletteReferenceUrls = imagePromptItems.some(item => item.lightingGuide)
    ? [...new Set(visualBoards.flatMap(board => board.sampleUrls))] : [];
  return { prompt, imagePromptItems, paletteReferenceUrls };
}

function styleFramePaletteGuide(samples) {
  const dominant = [...new Set(samples.map(colors => colors[0].hex.toUpperCase()))];
  const accents = new Map();
  for (const { hex, hue, r, g, b } of samples.flat()) {
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    if (!(chroma >= 12)) continue;
    const family = Math.round(hue / 30) % 12;
    const score = chroma + 0.2 * Math.max(r, g, b);
    if (score > (accents.get(family)?.score || 0)) accents.set(family, { hex: hex.toUpperCase(), score });
  }
  const vivid = [...accents.values()].sort((first, second) => second.score - first.score).slice(0, 8).map(item => item.hex);
  return [
    buildColorGradePrompt({ palette: [...dominant, ...vivid], authoritative: true,
      description: "Match the locked moodboard's color balance, saturation and separation of light and shadow" }),
    `Sampled base tones: ${dominant.join(", ")}.`,
    vivid.length ? `Sampled chromatic anchors: ${vivid.join(", ")}. Match their visible intensity in the moodboard.`
      : "Keep the board's neutral or monochrome treatment wherever shown."
  ].join(" ");
}
