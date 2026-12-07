import test from "node:test";
import assert from "node:assert/strict";
import {
  defaultUserPreferences,
  directorProcessingModelIds,
  normalizeDirectorProcessingModel,
  textAgentModelIds,
  normalizeUserPreferences
} from "../src/userPreferences.js";

test("Text Agent model preference defaults safely and remains independent of Director", () => {
  for (const value of [undefined, "unknown", null]) {
    assert.equal(normalizeUserPreferences({ textAgentModel: value }).textAgentModel, "astra");
  }
  for (const [preference, model] of [["sol", "gpt-5.6-sol"], ["astra", "gpt-6.2-astra"], ["astra-6", "gpt-6-astra"]]) {
    const saved = JSON.parse(JSON.stringify(normalizeUserPreferences({ textAgentModel: preference, directorProcessingModel: "sol" })));
    assert.equal(normalizeUserPreferences(saved).textAgentModel, preference);
    assert.equal(saved.directorProcessingModel, "sol");
    assert.deepEqual(textAgentModelIds(preference), { preference, openAiModel: model, falModel: `openai/${model}` });
  }
});

test("user preferences ignore retired visibility switches", () => {
  assert.deepEqual(normalizeUserPreferences(), defaultUserPreferences);
  assert.deepEqual(normalizeUserPreferences({ showPresetPanel: false, showPriceSnapshot: false }), defaultUserPreferences);
});

test("image editor preference preserves Ideogram and migrates old settings", () => {
  assert.equal(normalizeUserPreferences({ imageEditorModel: "Ideogram 4.5" }).imageEditorModel, "Ideogram 4.5");
  assert.equal(normalizeUserPreferences({ imageEditorModel: "unknown" }).imageEditorModel, "OpenAI Image 2.6 Sunburst");
  assert.equal(normalizeUserPreferences({}).imageEditorModel, "OpenAI Image 2.6 Sunburst");
});

test("Director processing preferences switch every Astra default to GPT-5.6 Sol", () => {
  assert.equal(normalizeDirectorProcessingModel("unknown"), "astra");
  assert.deepEqual(directorProcessingModelIds("astra"), {
    preference: "astra",
    openAiModel: "gpt-6.2-astra",
    falModel: "openai/gpt-6.2-astra"
  });
  assert.deepEqual(directorProcessingModelIds("sol"), {
    preference: "sol",
    openAiModel: "gpt-5.6-sol",
    falModel: "openai/gpt-5.6-sol"
  });
  assert.equal(normalizeUserPreferences({ directorProcessingModel: "sol" }).directorProcessingModel, "sol");
});
