import test from "node:test";
import assert from "node:assert/strict";
import { filmDirectorStyleTransferError, filmDirectorStyleTransferReferences, filmDirectorStyleTransferOverride, filmDirectorStyleTransferBoardSources, compileSeedanceStyleTransferPrompt } from "../src/filmDirectorStyleTransfer.js";
import { normalizeFilmDirectorApproach, filmDirectorApproachDirective, filmDirectorSceneRules } from "../src/filmDirectorApproaches.js";
import { composeFilmDirectorPrompt, applyFilmDirectorImageOverrides } from "../src/filmDirectorModelRouting.js";
import { compactKreaSeedancePrompt } from "../src/kreaSeedance.js";
import { mergeSeedanceDirectorReferences } from "../src/seedanceDirectorReferences.js";
import { protectKlingDirectorPrompt, restoreKlingDirectorPrompt } from "../src/klingDirectorPromptOptimization.js";

const references = filmDirectorStyleTransferReferences("StyleTransfer", [{ url: "/outputs/board.png", label: "Illustrations" }]);

test("StyleTransfer passes individual full images, deduplicates them and falls back for legacy boards", () => {
  const boards = filmDirectorStyleTransferBoardSources([
    { source: { type: "transfer", data: { locked: true, activated: true, resultUrl: "/board.png", transferImages: [{ localUrl: "/one.png" }, { fullResolutionUrl: "/two-full.png", localUrl: "/two-thumb.png" }, { localUrl: "/one.png" }] } } },
    { source: { type: "transfer", data: { locked: false, activated: false, resultUrl: "/stale-board.png" } } },
    { source: { data: { resultUrl: "/legacy-board.png" } } }
  ]);
  assert.deepEqual(filmDirectorStyleTransferReferences("style-transfer", boards).map(item => item.url), ["/one.png", "/two-full.png", "/legacy-board.png"]);
});

test("Seedance's native role map leads with rendering while retaining subjects, actions and local direction", () => {
  const filmDirector = { approach: "style-transfer", styleDirection: "Hand-drawn ink and paper.", references: [
    ...references, { type: "character", tag: "@Girl", url: "/girl.png" }, { type: "location", tag: "@Dojo", url: "/dojo.png" }
  ] };
  const prompt = "Scene rules: legacy wrapper.\n\nStyle Direction:\nHand-drawn ink and paper.\n\nCamera Direction:\nOne continuous profile view.\n\nShot List:\nCUT 1: @Image2 blocks then punches in @Image3.\n\nAdditional direction:\nKeep her boots.\n\n" + filmDirectorStyleTransferOverride(references).repeat(2);
  const compiled = compileSeedanceStyleTransferPrompt({ prompt, filmDirector, imageReferences: [references[0], { url: "/girl.png" }, { url: "/dojo.png" }] });
  assert.match(compiled, /^SEEDANCE STYLETRANSFER REFERENCE PLAN v2/);
  assert.match(compiled, /@Image1: rendering technique ONLY/);
  assert.match(compiled, /@Image2: character identity/);
  assert.match(compiled, /@Image3: location geometry/);
  assert.match(compiled, /including the face/);
  assert.match(compiled, /not merely color or a filter/);
  assert.match(compiled, /CUT 1: @Image2 blocks then punches in @Image3/);
  assert.match(compiled, /One continuous profile view/);
  assert.match(compiled, /Keep her boots/);
  assert.equal((compiled.match(/STYLETRANSFER OVERRIDE:/g) || []).length, 1);
  assert.equal((compiled.match(/Hand-drawn ink and paper\./g) || []).length, 1);
  assert.equal(compileSeedanceStyleTransferPrompt({ prompt, filmDirector: { approach: "cinematic" } }), prompt);
  assert.throws(() => compileSeedanceStyleTransferPrompt({ prompt, filmDirector, imageReferences: [] }), /no bound moodboard/);
  const long = compiled + "\n" + "Additional action. ".repeat(2000);
  const compact = compactKreaSeedancePrompt(long, 4000);
  const header = compiled.split("\n\nScene execution:\n")[0];
  assert.ok(compact.startsWith(header));
  assert.ok(new TextEncoder().encode(compact).length <= 4000);
});

test("StyleTransfer normalizes saved aliases without changing existing defaults", () => {
  for (const alias of ["StyleTransfer", "style_transfer", "style-transfer"]) assert.equal(normalizeFilmDirectorApproach(alias), "style-transfer");
  assert.equal(normalizeFilmDirectorApproach("unknown"), "cinematic");
  assert.equal(filmDirectorStyleTransferReferences("animation", [{ url: "/outputs/board.png" }]).length, 0);
  assert.equal(filmDirectorStyleTransferReferences("style-transfer", [{ url: "/outputs/board.png" }, { url: "/outputs/board.png" }]).length, 1);
});

test("StyleTransfer requires visual guidance and separates rendering from subject authority", () => {
  assert.match(filmDirectorStyleTransferError("style-transfer", []), /Connect and lock a Mood Board/);
  assert.equal(filmDirectorStyleTransferError("style-transfer", references), "");
  assert.match(filmDirectorStyleTransferError("style-transfer", references, ["/outputs/frame.png"]), /Move Start\/End Frame images to Reference Images/);
  assert.equal(filmDirectorStyleTransferError("cinematic", []), "");
  assert.match(filmDirectorApproachDirective("style-transfer"), /Subjects, identity, wardrobe, setting and action come exclusively from connected scene inputs and the prompt/);
  assert.match(filmDirectorSceneRules("style-transfer"), /Do not copy collage layouts, borders, text or reference subjects/);
});

test("Moodboard references survive scene slot pressure and retain provider bindings", () => {
  const directorReferences = [{ type: "character", tag: "@Hero", url: "/outputs/hero.png" }, ...references];
  const merged = mergeSeedanceDirectorReferences({ directorReferences, limit: 2 });
  assert.deepEqual(merged, { urls: ["/outputs/board.png", "/outputs/hero.png"], labels: ["@DirectorStyle1", "@Hero"] });
  assert.throws(() => mergeSeedanceDirectorReferences({ directorReferences, limit: 1 }), /no scene or moodboard reference was dropped/);
});

test("Supplemental text and image Style nodes cannot reverse the moodboard style policy", () => {
  const override = filmDirectorStyleTransferOverride(references);
  const prompt = composeFilmDirectorPrompt({ directorPrompt: `A fox carries a cup.\n\n${override}`, connectedPrompt: "Use photorealism." });
  assert.ok(prompt.endsWith(override));
  const image = applyFilmDirectorImageOverrides({ prompt, styleInstructions: ["Glossy CGI"], cameraInstructions: ["Wide shot"] });
  assert.ok(image.endsWith(override));
  assert.match(image, /A fox carries a cup/);
});

test("Provider prompt compaction preserves the entire style-only policy", () => {
  const override = filmDirectorStyleTransferOverride(references);
  const prompt = `${"Scene action. ".repeat(1000)}\n\n${override}\n\nAdditional direction:\nKeep the fox and cup.`;
  const compact = compactKreaSeedancePrompt(prompt, 2500);
  assert.ok(new TextEncoder().encode(compact).length <= 2500);
  assert.ok(compact.endsWith(override));
  assert.match(compact, /Keep the fox and cup/);
  const lock = filmDirectorStyleTransferOverride(references, { compact: true });
  const protectedPrompt = protectKlingDirectorPrompt(`${lock}\nFox carries a cup.`);
  assert.equal(protectedPrompt.literals[0].literal, lock);
  assert.equal(restoreKlingDirectorPrompt(protectedPrompt.prompt, protectedPrompt.literals), `${lock}\nFox carries a cup.`);
});
