import { test } from "node:test";
import assert from "node:assert/strict";
import { filmDirectorStyleFrameSource, filmDirectorStyleFrameImageRequest, approvedFilmDirectorStyleFrameReference } from "../src/filmDirectorStyleFrame.js";
import { addFilmDirectorScene, switchFilmDirectorScene } from "../src/filmDirectorScenes.js";

const scene = {
  skillApproach: "style-transfer", skillDirectorBuilt: true, skillAspectRatio: "16:9",
  styleDirection: "A muted purple and gray grade.",
  resultText: "Fox begins in guard.", shotList: "CUT 1 Hold in guard.\nCUT 2 Strike.", sceneOverview: "Fox practices in the dojo."
};
const refs = [
  { type: "style", url: "/inputs/ink.png", tag: "@DirectorStyle1", boardUrl: "/outputs/board.png" },
  { type: "style", url: "/inputs/ink-accent.png", tag: "@DirectorStyle2", boardUrl: "/outputs/board.png" },
  { type: "character", url: "/inputs/fox.png", tag: "@Fox" },
  { type: "location", url: "/inputs/dojo.png", tag: "Dojo" }
];
const boards = [{ url: "/outputs/board.png", look: "Strong crimson and electric blue against deep shadows." }];

test("the still uses the combined moodboard and keeps its strongest sampled colors even at low coverage", () => {
  const source = filmDirectorStyleFrameSource(scene, refs, boards, [{ tag: "@Fox", url: "/inputs/fox-full-sheet.png", label: "The Character identity sheet" }]);
  const paletteByUrl = new Map([
    ["/outputs/board.png", [{ hex: "#010101", r: 1, g: 1, b: 1, hue: 0 }]],
    ["/inputs/ink.png", [{ hex: "#101c2d", r: 16, g: 28, b: 45, hue: 215, percent: 72 }, { hex: "#c95664", r: 201, g: 86, b: 100, hue: 353, percent: 0.3 }]],
    ["/inputs/ink-accent.png", [{ hex: "#57c4dc", r: 87, g: 196, b: 220, hue: 191, percent: 19 }]],
    ["/inputs/dojo.png", [{ hex: "#e07020", percent: 65 }]]
  ]);
  const { prompt, imagePromptItems, paletteReferenceUrls } = filmDirectorStyleFrameImageRequest(source, paletteByUrl);
  assert.deepEqual(imagePromptItems.map(item => item.url), ["/inputs/dojo.png", "/outputs/board.png", "/inputs/fox-full-sheet.png"]);
  assert.match(prompt, /Image 1 \(Dojo\): moodboard-lit location guide/);
  assert.match(prompt, /Image 2 \(MOOD_BOARD\.png\): visual authority/);
  assert.match(prompt, /Image 3 \(The Character identity sheet, @Fox\): neutral character guide/);
  assert.match(prompt, /COLOR GRADE:[\s\S]+Shadows:[\s\S]+Palette HEX values:/);
  assert.deepEqual(imagePromptItems.map(item => item.role), ["scene", "moodboard", "scene"]);
  assert.deepEqual(imagePromptItems.map(item => Boolean(item.lightingGuide)), [true, false, false]);
  assert.deepEqual(paletteReferenceUrls, ["/inputs/ink.png", "/inputs/ink-accent.png"]);
  assert.match(prompt, /Strong crimson and electric blue/);
  assert.match(prompt, /Sampled chromatic anchors: #57C4DC, #C95664/);
  assert.doesNotMatch(prompt, /#E07020|muted purple and gray|0\.3%/i);
  assert.match(prompt, /Disregard conflicting style, palette or lighting directions/);
  assert.match(prompt, /CUT 1 Hold in guard/);
  assert.doesNotMatch(prompt, /CUT 2/);
  assert.throws(() => filmDirectorStyleFrameImageRequest(source, new Map()), /Could not read a visual reference for Mood Board 1/);
  paletteByUrl.delete("/outputs/board.png");
  assert.deepEqual(filmDirectorStyleFrameImageRequest(source, paletteByUrl).imagePromptItems.map(item => item.url), ["/inputs/dojo.png", "/inputs/ink.png", "/inputs/ink-accent.png", "/inputs/fox-full-sheet.png"]);
});

test("only the approved and current frame qualifies, including after a scene round trip", () => {
  const source = filmDirectorStyleFrameSource(scene, refs);
  const frame = { url: "/outputs/ink-fox.png", source, approved: true };
  assert.deepEqual(approvedFilmDirectorStyleFrameReference(frame, source), { type: "style", tag: "@DirectorStyleFrame", url: frame.url });
  assert.equal(approvedFilmDirectorStyleFrameReference({ ...frame, approved: false }, source), null);
  assert.equal(approvedFilmDirectorStyleFrameReference(frame, filmDirectorStyleFrameSource({ ...scene, motionDirection: "Pan." }, refs)), null);
  assert.equal(approvedFilmDirectorStyleFrameReference(frame, filmDirectorStyleFrameSource(scene, refs.slice(0, 2))), null);
  assert.equal(filmDirectorStyleFrameSource({ ...scene, skillApproach: "cinematic" }, refs), null);
  const currentSource = filmDirectorStyleFrameSource(scene, refs, boards);
  assert.ok(approvedFilmDirectorStyleFrameReference(frame, currentSource));
  const changedBoardSource = filmDirectorStyleFrameSource(scene, refs, [{ ...boards[0], look: "A different look." }]);
  assert.equal(approvedFilmDirectorStyleFrameReference({ ...frame, source: currentSource }, changedBoardSource), null);
  const original = { ...scene, skillDirectorStyleFrame: frame };
  const next = { ...original, ...addFilmDirectorScene(original) };
  assert.equal(next.skillDirectorStyleFrame, null);
  assert.deepEqual(switchFilmDirectorScene(next, "scene-1").skillDirectorStyleFrame, frame);
});
