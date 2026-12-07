import assert from "node:assert/strict";
import test from "node:test";
import { buildAtlasVideoRequest, estimateAtlasVideoCost, supportsAtlasVideoModel } from "../src/atlasMedia.js";
import { enabledVideoModelOptions } from "../src/modelOptions.js";
import { modelProviderOptionState, providerSupportedModels } from "../src/modelProviderRouting.js";
import { estimateVideoRunCost, generationProviderForModel } from "../src/generationPricing.js";
import { filmDirectorVideoModelOptions } from "../src/filmDirectorVideoModels.js";
import { buildVideoGenerationRequest } from "../src/nodeRunners/videoModels.js";
import { createAtlasMedia } from "../server/atlas-media.js";
import { generateMagi2, requireMagi2Provider } from "../server/magi2.js";

const model = "MAGI-2";
const prompt = "A brass pendulum swings and clicks.";
const first = "https://uploads.example/first.jpg";
const last = "https://uploads.example/last.jpg";
const video = "https://uploads.example/motion.mp4";
const audio = "https://uploads.example/click.wav";

test("MAGI-2 uses three distinct Atlas schemas with no unsupported controls", () => {
  assert.equal(supportsAtlasVideoModel(model), true);
  assert.deepEqual(buildAtlasVideoRequest({ model, prompt }), {
    model: "sand-ai/magi-2/text-to-video", prompt, duration: 5, aspect_ratio: "16:9"
  });
  assert.deepEqual(buildAtlasVideoRequest({ model, prompt, duration: "30 seconds", startImage: first, endImage: last, aspectRatio: "9:16" }), {
    model: "sand-ai/magi-2/image-to-video", prompt, duration: 30, image: first, last_image: last
  });
  assert.deepEqual(buildAtlasVideoRequest({ model, prompt, duration: 7, images: [first], videos: [video], audios: [audio], aspectRatio: "9:16" }), {
    model: "sand-ai/magi-2/reference-to-video", prompt, duration: 7, aspect_ratio: "9:16",
    reference_images: [first], reference_videos: [video], reference_audios: [audio]
  });
  assert.equal(buildAtlasVideoRequest({ model, prompt, audios: [audio] }).model, "sand-ai/magi-2/reference-to-video");
  assert.throws(() => buildAtlasVideoRequest({ model, prompt, endImage: last }), /requires a Start Frame/);
  assert.throws(() => buildAtlasVideoRequest({ model, prompt, startImage: first, images: [last] }), /cannot combine/);
  assert.throws(() => buildAtlasVideoRequest({ model, prompt, images: Array(11).fill(first) }), /at most 10/);
  assert.throws(() => buildAtlasVideoRequest({ model, prompt, duration: 4 }), /5 to 30/);
});

test("MAGI-2 participates in Video Model preferences, Director and cost estimates without fallback", () => {
  assert.ok(enabledVideoModelOptions().includes(model));
  assert.ok(filmDirectorVideoModelOptions.includes(model));
  assert.ok(providerSupportedModels("veo", "atlas").includes(model));
  assert.equal(modelProviderOptionState(model, "video", { veo: "atlas" }).disabled, false);
  assert.equal(modelProviderOptionState(model, "video", { veo: "fal" }).disabled, true);
  assert.equal(generationProviderForModel({ model, mediaType: "video", providerPreferences: { veo: "atlas" } }), "atlas");
  assert.equal(generationProviderForModel({ model, mediaType: "video", providerPreferences: { veo: "fal" } }), null);
  assert.equal(estimateVideoRunCost({ model, duration: "10 seconds", batchCount: 3, provider: "atlas" }), 2.4);
  assert.equal(estimateAtlasVideoCost({ model, duration: 30, hasVideoReference: true }).amountUsd, 2.4);
  assert.throws(() => requireMagi2Provider("fal", "key-present"), /requires Atlas Cloud/);
  assert.throws(() => requireMagi2Provider("atlas", ""), /API key/);
});

test("MAGI-2 runner retains audio conditioning when the result should be silent", () => {
  const req = buildVideoGenerationRequest({ node: { id: "video", data: { model, generateAudio: false } }, prompt, referenceAudioUrls: ["/managed/click.wav"] });
  assert.equal(req.generateAudio, false);
  assert.deepEqual(req.referenceAudioUrls, ["/managed/click.wav"]);
});

test("MAGI-2 uploads ordered managed references, records the effective route and rejects bad input before upload", async () => {
  const uploads = [], requests = [];
  const media = createAtlasMedia({
    client: {
      upload: async (asset, key) => { assert.equal(key, "atlas-selected"); uploads.push(asset); return "https://uploads.example" + asset; },
      generate: async args => { requests.push(args); return { requestId: "run", url: "https://cdn.example/out.mp4" }; }
    },
    readLocalAsset: async source => source,
    prepareVideoSource: () => assert.fail("MAGI-2 should not inherit Seedance video resizing")
  });
  const params = { key: "atlas-selected", prompt: "Use @Motion and @Sound", isManagedUrl: url => url.startsWith("/managed/"), probeDurations: async urls => urls.map(() => 3), generate: media.video };
  const body = { duration: 10, aspectRatio: "9:16", referenceVideoUrls: ["/managed/motion.mp4"], referenceVideoLabels: ["Motion"],
    referenceAudioUrls: ["/managed/click.wav"], referenceAudioLabels: ["Sound"] };
  const { result, route, settings } = await generateMagi2(body, params);
  assert.equal(route, "reference-to-video");
  assert.equal(settings.resolution, "1080p");
  assert.equal(settings.referenceAudioDurationSeconds, 3);
  assert.equal(result.cost.amountUsd, 0.8);
  assert.deepEqual(uploads, ["/managed/motion.mp4", "/managed/click.wav"]);
  assert.deepEqual(requests[0].input, { model: "sand-ai/magi-2/reference-to-video", prompt: "Use Video 1 and Audio 1", duration: 10,
    aspect_ratio: "9:16", reference_videos: ["https://uploads.example/managed/motion.mp4"], reference_audios: ["https://uploads.example/managed/click.wav"] });
  await assert.rejects(generateMagi2({ ...body, referenceAudioUrls: [audio] }, params), /valid managed media/);
  await assert.rejects(generateMagi2(body, { ...params, probeDurations: async urls => urls.map(() => 1) }), /2 to 30/);
  await assert.rejects(generateMagi2({ ...body, referenceAudioUrls: ["/managed/a.wav", "/managed/b.wav"] },
    { ...params, probeDurations: async urls => urls.map(() => 16) }), /audio references must total/);
  assert.equal(requests.length, 1);
  assert.equal(uploads.length, 2);
});
