import test from "node:test";
import assert from "node:assert/strict";
import { filmDirectorStyleTransferError, filmDirectorStyleTransferReferences, filmDirectorStyleTransferOverride } from "../src/filmDirectorStyleTransfer.js";
import { normalizeFilmDirectorApproach, filmDirectorApproachDirective, filmDirectorSceneRules } from "../src/filmDirectorApproaches.js";
import { composeFilmDirectorPrompt, applyFilmDirectorImageOverrides } from "../src/filmDirectorModelRouting.js";
import { compactKreaSeedancePrompt } from "../src/kreaSeedance.js";
import { mergeSeedanceDirectorReferences } from "../src/seedanceDirectorReferences.js";
import { protectKlingDirectorPrompt, restoreKlingDirectorPrompt } from "../src/klingDirectorPromptOptimization.js";

const references = filmDirectorStyleTransferReferences("StyleTransfer", [{ url: "/outputs/board.png", label: "Illustrations" }]);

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
