import test from "node:test";
import assert from "node:assert/strict";
import { apiErrorMessage } from "../src/apiErrors.js";
import {
  compactKreaSeedancePrompt,
  estimateKreaSeedanceCost,
  extractKreaJobResultUrl,
  kreaSeedanceEndpoint,
  kreaSeedanceGenerationInput,
  kreaSeedanceEditInput,
  kreaReferenceImageTarget,
  resolveSeedanceRuntimeProvider
} from "../src/kreaSeedance.js";

test("Krea edit payload follows its public schema and preserves the editing instruction within the prompt budget", () => {
  const input = kreaSeedanceEditInput({ prompt: "Extend the scene. ".repeat(500), resolution: "1080p", sourceDurationSeconds: 4.041667 });
  assert.match(input.prompt, /^Edit @Video1 in place/);
  assert.ok(Buffer.byteLength(input.prompt) <= 4000);
  assert.equal(input.duration, 4.041667);
  assert.equal(input.aspect_ratio, "16:9");
  assert.equal(input.enhance_prompt, false);
  assert.deepEqual(Object.keys(input).sort(), ["aspect_ratio", "duration", "enhance_prompt", "prompt", "resolution"]);
  assert.throws(() => kreaSeedanceEditInput({ prompt: "Edit", resolution: "720p", sourceDurationSeconds: 3 }), /between 4 and 30/);
});

test("Seedance preserves legacy Fal-first routing when no explicit provider is set", () => {
  assert.equal(resolveSeedanceRuntimeProvider({ falKey: "fal", kreaKey: "krea" }), "fal");
  assert.equal(resolveSeedanceRuntimeProvider({ falKey: "", kreaKey: "krea" }), "krea");
  assert.equal(resolveSeedanceRuntimeProvider({ falKey: "", kreaKey: "" }), "");
});

test("Seedance honors the explicit Settings provider without silently falling back", () => {
  assert.equal(resolveSeedanceRuntimeProvider({ preferredProvider: "krea", falKey: "fal", kreaKey: "krea" }), "krea");
  assert.equal(resolveSeedanceRuntimeProvider({ preferredProvider: "fal", falKey: "fal", kreaKey: "krea" }), "fal");
  assert.equal(resolveSeedanceRuntimeProvider({ preferredProvider: "krea", falKey: "fal", kreaKey: "" }), "");
});

test("Krea Seedance endpoints reflect speed", () => {
  assert.equal(kreaSeedanceEndpoint("standard"), "/generate/video/bytedance/seedance-2");
  assert.equal(kreaSeedanceEndpoint("fast"), "/generate/video/bytedance/seedance-2-fast");
  assert.equal(kreaSeedanceEndpoint("standard", "Seedance 2.5"), "/generate/video/bytedance/seedance-2-5");
});

test("Krea Seedance pricing uses resolution and video-reference tier", () => {
  const cost = estimateKreaSeedanceCost({
    durationSeconds: 15,
    resolution: "720p",
    hasVideoReference: true
  });
  assert.equal(cost.unitRateUsd, 0.1911);
  assert.equal(cost.amountUsd, 2.8665);
});

test("Krea Seedance 2.5 pricing follows the published resolution and video-reference rates", () => {
  const cost = estimateKreaSeedanceCost({
    modelName: "Seedance 2.5",
    durationSeconds: 20,
    resolution: "720p",
    hasVideoReference: true
  });
  assert.equal(cost.unitRateUsd, 0.1452);
  assert.equal(cost.amountUsd, 2.904);
  assert.equal(cost.durationSeconds, 20);
  assert.equal(cost.pricingSource, "krea-openapi-2026-08-08");
});

test("Krea result URLs normalize supported response shapes", () => {
  assert.equal(extractKreaJobResultUrl({ result: { urls: ["https://example.com/video.mp4"] } }), "https://example.com/video.mp4");
  assert.equal(
    extractKreaJobResultUrl({ result: { urls: [{ type: "thumbnail", url: "thumb" }, { type: "model", url: "video" }] } }),
    "video"
  );
  assert.equal(extractKreaJobResultUrl({ result: { urls: { output: "mapped" } } }), "mapped");
});

test("Krea reference images place panoramic storyboard strips on a standard canvas", () => {
  assert.deepEqual(kreaReferenceImageTarget(1344, 298), {
    width: 1344,
    height: 756,
    needsNormalization: true
  });
  assert.deepEqual(kreaReferenceImageTarget(1920, 1080), {
    width: 1920,
    height: 1080,
    needsNormalization: false
  });
});

test("structured provider errors remain readable instead of becoming object strings", () => {
  assert.equal(
    apiErrorMessage({ error: { detail: [{ loc: ["body", "prompt"], msg: "Prompt is too long" }] } }),
    "prompt: Prompt is too long"
  );
  assert.equal(apiErrorMessage({ code: "invalid_request", field: "prompt" }), '{"code":"invalid_request","field":"prompt"}');
});

test("Krea Seedance compacts oversized Director prompts while preserving supplemental direction", () => {
  const prompt = [
    "@Hero = Character reference.\n\nScene rules: live action.",
    `Style Direction: ${"ornate lighting detail ".repeat(30)}`,
    "Camera Direction: Slow push in.",
    `Shot List: ${"CUT 1 hero crosses the atrium. ".repeat(12)}`,
    "Additional direction:\nHold on the final expression for two seconds."
  ].join("\n\n");
  const compacted = compactKreaSeedancePrompt(prompt, 700);

  assert.ok(new TextEncoder().encode(compacted).length <= 700);
  assert.match(compacted, /@Hero = Character reference/);
  assert.match(compacted, /CUT 1 hero crosses the atrium/);
  assert.match(compacted, /Additional direction:\nHold on the final expression for two seconds\./);
});

test("Krea Seedance prompt budget is measured as UTF-8 bytes", () => {
  const unicodeDetail = `Style Direction: ${"precise — cinematic motion ".repeat(180)}`;
  const prompt = `${unicodeDetail}\n\nCamera Direction: Hold.\n\nShot List: CUT 1.\n\nAdditional direction:\nKeep the final beat.`;
  const compacted = compactKreaSeedancePrompt(prompt, 900);

  assert.ok(new TextEncoder().encode(compacted).length <= 900);
  assert.match(compacted, /Additional direction:\nKeep the final beat\./);
});

test("Krea Seedance leaves prompts below its provider-safe budget unchanged", () => {
  const prompt = "Director scene package\n\nAdditional direction:\nKeep the motion natural.";
  assert.equal(compactKreaSeedancePrompt(prompt), prompt);
});

test("Krea normal generation omits retired audio field and preserves authored input", () => {
  const prompt = "Authored scene direction. ".repeat(250);
  for (const generateAudio of [false, true]) {
    const input = kreaSeedanceGenerationInput({ prompt, resolution: "4k", duration: 5, aspectRatio: "16:9", generateAudio });
    assert.equal(input.prompt, prompt);
    assert.equal(input.resolution, "4k");
    assert.equal(input.duration, 5);
    assert.equal(input.aspect_ratio, "16:9");
    assert.equal(input.enhance_prompt, false);
    assert.ok(!Object.hasOwn(input, "generate_audio"));
  }
});
