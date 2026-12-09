import test from "node:test";
import assert from "node:assert/strict";
import {
  activateSoleModelProviderCredentials,
  defaultModelProviderPreferences,
  missingModelProviderApiKeyMessage,
  missingModelProviderCredentials,
  normalizeModelProviderPreferences,
  providerPreferenceLabel,
  providerSupportedModels,
  providerSupportedModelsLabel
} from "../src/modelProviderRouting.js";

test("model provider routing defaults to Fal for Seedance and Google for video and images", () => {
  assert.deepEqual(normalizeModelProviderPreferences(), defaultModelProviderPreferences);
});

test("model provider routing infers a configured alternative during first-time migration", () => {
  assert.deepEqual(
    normalizeModelProviderPreferences({}, { fal: true, google: false, krea: true }),
    { ...defaultModelProviderPreferences, seedance: "fal", veo: "fal", imageGeneration: "fal", minimaxH3: "fal", llm: "fal" }
  );
  assert.equal(
    normalizeModelProviderPreferences({}, { fal: false, google: false, krea: true }).seedance,
    "krea"
  );
});

test("explicit model provider routes are preserved even when their key is unavailable", () => {
  assert.deepEqual(
    normalizeModelProviderPreferences(
      { seedance: "krea", veo: "google", imageGeneration: "google", minimaxH3: "local", llm: "atlas" },
      { fal: true, google: false, krea: false }
    ),
    { ...defaultModelProviderPreferences, seedance: "krea", veo: "google", imageGeneration: "google", minimaxH3: "google", llm: "atlas" }
  );
});

test("MiniMax H3 preserves explicit Fal, Krea, Atlas, and local routing", () => {
  assert.equal(normalizeModelProviderPreferences({ minimaxH3: "fal" }).minimaxH3, "fal");
  assert.equal(normalizeModelProviderPreferences({ minimaxH3: "krea" }).minimaxH3, "krea");
  assert.equal(normalizeModelProviderPreferences({ minimaxH3: "atlas" }).minimaxH3, "atlas");
  assert.equal(normalizeModelProviderPreferences({ minimaxH3: "local" }).minimaxH3, "local");
});

test("Seedance and image generation preserve explicit Atlas routing", () => {
  assert.equal(normalizeModelProviderPreferences({ seedance: "atlas" }).seedance, "atlas");
  assert.equal(normalizeModelProviderPreferences({ imageGeneration: "atlas" }).imageGeneration, "atlas");
});

test("routing reports every selected provider without an active credential", () => {
  assert.deepEqual(
    missingModelProviderCredentials({
      seedance: "atlas",
      veo: "fal",
      imageGeneration: "atlas",
      minimaxH3: "local",
      llm: "openai"
    }, { atlas: false, fal: true, openai: false }),
    ["atlas", "openai"]
  );
});

test("routing activates a provider's sole saved credential and preserves ambiguous choices", () => {
  assert.deepEqual(
    activateSoleModelProviderCredentials(
      { seedance: "atlas", llm: "openai" },
      {
        atlas: [{ id: "atlas-only", key: "atlas-key" }],
        openAi: [{ id: "openai-one", key: "one" }, { id: "openai-two", key: "two" }]
      },
      { atlas: "", openAi: "" }
    ),
    { atlas: "atlas-only", openAi: "" }
  );
});

test("missing provider errors point to the empty API key field", () => {
  const message = missingModelProviderApiKeyMessage("Seedance", "atlas");
  assert.match(message, /Atlas Cloud API key field is empty/);
  assert.match(message, /Settings > API Credentials > Atlas Cloud/);
  assert.match(message, /Save & Validate/);
});

test("model provider labels are human readable", () => {
  assert.equal(providerPreferenceLabel("fal"), "Fal");
  assert.equal(providerPreferenceLabel("google"), "Google");
  assert.equal(providerPreferenceLabel("krea"), "Krea");
  assert.equal(providerPreferenceLabel("local"), "Local");
  assert.equal(providerPreferenceLabel("atlas"), "Atlas Cloud");
  assert.equal(providerPreferenceLabel("openai"), "OpenAI");
});

test("Krea image routing is explicit and lists only implemented Krea endpoints", () => {
  assert.equal(normalizeModelProviderPreferences({ imageGeneration: "krea" }, { fal: true }).imageGeneration, "krea");
  assert.deepEqual(providerSupportedModels("imageGeneration", "krea"), ["Ideogram 4.5", "Z-Image", "Seedream 5.0 Pro", "Seedream 5.5", "Nano Banana 2", "Nano Banana 3", "Nano Banana 2.1", "Nano Banana Pro", "OpenAI Image 2.6 Flare", "OpenAI Image 2.6 Sunburst", "OpenAI Image 2", "Krea 2 Large"]);
  assert.ok(missingModelProviderCredentials({ imageGeneration: "krea" }, { fal: true, google: true }).includes("krea"));
});

test("general video providers include MiniMax and exclude dedicated Seedance", () => {
  for (const provider of ["fal", "krea", "google"]) {
    const models = providerSupportedModels("veo", provider);
    assert.ok(models.includes("Gemini Omni Flash"));
    assert.ok(models.every((model) => !/Seedance/.test(model)));
  }
  assert.equal(normalizeModelProviderPreferences({ veo: "krea" }).veo, "krea");
  assert.ok(providerSupportedModels("veo", "fal").includes("Creatify Aurora"));
  assert.ok(providerSupportedModels("veo", "krea").includes("Kling O3 Pro"));
  assert.ok(!providerSupportedModels("veo", "krea").includes("Wan 2.7 Reference-to-Video"));
});

test("model provider tiles list the models implemented by the selected route", () => {
  assert.deepEqual(providerSupportedModels("seedance", "atlas"), ["Seedance 2.0", "Seedance 2.5"]);
  assert.deepEqual(providerSupportedModels("minimaxH3", "local"), ["MiniMax H3 (576P)"]);
  assert.deepEqual(providerSupportedModels("imageGeneration", "google"), ["Nano Banana Pro", "Nano Banana 3"]);
  assert.deepEqual(providerSupportedModels("imageGeneration", "atlas"), [
    "OpenAI Image 2.6 Flare",
    "OpenAI Image 2.6 Sunburst",
    "OpenAI Image 2",
    "Nano Banana 2",
    "Nano Banana Pro",
    "REVE 2.1"
  ]);
  assert.equal(providerSupportedModelsLabel("llm", "fal"), "Models: GPT-5.6 Terra, GPT-6.2 Astra, GPT-6 Astra, GPT-5.6 Sol");
  assert.equal(providerSupportedModelsLabel("missing", "atlas"), "Models: None configured");
});

test("provider model support results cannot mutate the shared routing metadata", () => {
  const models = providerSupportedModels("imageGeneration", "atlas");
  models.pop();
  assert.equal(providerSupportedModels("imageGeneration", "atlas").at(-1), "REVE 2.1");
});
