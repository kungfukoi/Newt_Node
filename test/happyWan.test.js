import assert from "node:assert/strict";
import test from "node:test";
import { generateHappyWan } from "../server/happy-wan.js";
import { estimateHappyWanCost, happyWanModelName } from "../src/happyWan.js";
import { enabledVideoModelOptions } from "../src/modelOptions.js";
import { modelProviderOptionState } from "../src/modelProviderRouting.js";
import { estimateVideoRunCost, generationProviderForModel } from "../src/generationPricing.js";
import { buildVideoGenerationRequest } from "../src/nodeRunners/videoModels.js";

const first = "/uploads/first.png";
const last = "/uploads/last.png";
const image = "/uploads/scene.png";
const video = "/uploads/original.mp4";
const other = "/uploads/other.mp4";
const audio = "/uploads/voice.wav";
const cdn = url => `https://provider.example${url}`;

function run(body, provider, mediaOverrides = {}) {
  const events = [];
  const result = generateHappyWan(body, {
    provider, prompt: body.prompt || "A fox runs.", isManagedUrl: url => url.startsWith("/uploads/"),
    inspectAsset: async (url, kind) => ({
      fileName: url.split("/").at(-1), bytes: 1000, mimeType: `${kind}/mock`,
      duration: 8, width: 1280, height: 720, fps: 24, ...mediaOverrides[url]
    }),
    upload: async url => {
      events.push(["upload", url]);
      return cdn(url);
    },
    submit: async (endpoint, input) => {
      events.push(["submit", endpoint, input]);
      return { requestId: "request", duration: 8 };
    }
  });
  return { result, events };
}

test("HappyWan uses each provider's documented parameters for all five operations", async () => {
  const text = { duration: "45 seconds", resolution: "1080p", aspectRatio: "adaptive", generateAudio: false };
  const frames = { startFrameUrls: [first], endFrameUrls: [last], duration: "Auto" };
  const references = { referenceImageUrls: [image], referenceVideoUrls: [video], referenceAudioUrls: [audio],
    referenceImageLabels: ["Scene"], referenceVideoLabels: ["Original"], referenceAudioLabels: ["Voice"],
    prompt: "Make @Scene match @Original and use @Voice." };
  const falId = "alibaba/happy-wan";
  const atlasId = "alibaba/happywan";
  const cases = [
    ["fal", "text-to-video", text, { resolution: "1080p", duration: 45, aspect_ratio: "adaptive", audio: false }],
    ["atlas", "text-to-video", text, { resolution: "1080p", duration: 45, aspect_ratio: "auto", generate_audio: false }],
    ["fal", "image-to-video", frames, { start_image_url: cdn(first), end_image_url: cdn(last), duration: null }],
    ["atlas", "image-to-video", frames, { image: cdn(first), last_image: cdn(last), duration: -1 }],
    ["fal", "reference-to-video", references, { reference_image_urls: [cdn(image)], reference_video_urls: [cdn(video)], reference_audio_urls: [cdn(audio)], prompt: "Make Image 1 match Video 1 and use Audio 1." }],
    ["atlas", "reference-to-video", references, { reference_images: [cdn(image)], reference_videos: [cdn(video)], reference_audios: [cdn(audio)], prompt: "Make Image 1 match Video 1 and use Audio 1." }],
    ["fal", "edit-video", { ...references, happyWanAction: "edit", referenceVideoUrls: [video, other], prompt: "Make @Video1 match @Video2." },
      { video_url: cdn(video), reference_video_urls: [cdn(other)], reference_image_urls: [cdn(image)], reference_audio_urls: [cdn(audio)], prompt: "Make Video 1 match Video 2." }, ["duration", "aspect_ratio"]],
    ["atlas", "video-edit", { ...references, happyWanAction: "edit" }, { video: cdn(video), duration: -1, aspect_ratio: "auto", reference_images: [cdn(image)], reference_audios: [cdn(audio)] }, ["reference_videos"]],
    ["fal", "extend-video", { happyWanAction: "extend", referenceVideoUrls: [video, other], duration: "7 seconds" },
      { video_url: cdn(video), reference_video_urls: [cdn(other)], duration: 7 }, ["aspect_ratio", "reference_image_urls", "reference_audio_urls"]],
    ["atlas", "video-extend", { ...references, happyWanAction: "extend", duration: "7 seconds" },
      { video: cdn(video), duration: 7, aspect_ratio: "auto", reference_images: [cdn(image)], reference_audios: [cdn(audio)] }, ["reference_videos"]]
  ];
  for (const [provider, suffix, body, expected, omitted = []] of cases) {
    const { result, events } = run(body, provider);
    const generation = await result;
    const [action, endpoint, input] = events.at(-1);
    assert.equal(action, "submit");
    assert.equal(endpoint, `${provider === "atlas" ? atlasId : falId}/${suffix}`);
    assert.equal(generation.endpoint, endpoint);
    assert.equal(input.model, provider === "atlas" ? endpoint : undefined);
    for (const [field, value] of Object.entries(expected)) assert.deepEqual(input[field], value, `${endpoint}: ${field}`);
    for (const field of omitted) assert.equal(Object.hasOwn(input, field), false, `${endpoint}: ${field}`);
    if (suffix.includes("extend")) assert.match(input.prompt, /^Continue forward from the final frame of Video 1\./);
  }
});

test("HappyWan supports standalone end frames and Director continuation", async () => {
  const frame = run({ endFrameUrls: [last] }, "fal");
  await frame.result;
  assert.equal(frame.events.at(-1)[2].end_image_url, cdn(last));
  assert.equal(Object.hasOwn(frame.events.at(-1)[2], "start_image_url"), false);
  const directed = run({ filmDirector: { referenceVideoMode: "extend" }, referenceVideoUrls: [video] }, "atlas");
  const { route, settings } = await directed.result;
  assert.equal(route, "extend-video");
  assert.equal(settings.sourceVideoDurationSeconds, 8);
});

test("HappyWan rejects unsupported combinations and provider limits before upload", async () => {
  const cases = [
    [{ startFrameUrls: [first], referenceImageUrls: [image] }, "fal", /Move the frames/],
    [{ happyWanAction: "edit" }, "atlas", /Connect a video/],
    [{ happyWanAction: "extend", referenceVideoUrls: [video], referenceAudioUrls: [audio] }, "fal", /video inputs only/],
    [{ happyWanAction: "edit", referenceVideoUrls: [video, other] }, "atlas", /accept one video/],
    [{ referenceVideoUrls: [video, other] }, "fal", /must total/, { [video]: { duration: 40 } }],
    [{ referenceVideoUrls: [video] }, "fal", /100 MB/, { [video]: { bytes: 100_000_001 } }],
    [{ referenceAudioUrls: [audio] }, "atlas", /2 to 45 seconds/, { [audio]: { duration: 1 } }],
    [{ referenceImageUrls: ["https://example.com/picture.png"] }, "fal", /managed media/]
  ];
  for (const [body, provider, error, overrides] of cases) {
    const { result, events } = run(body, provider, overrides);
    await assert.rejects(result, error);
    assert.deepEqual(events, []);
  }
});

test("HappyWan is one model, respects the selected provider, and preserves silent audio references", () => {
  assert.deepEqual(enabledVideoModelOptions(undefined).filter(model => /happywan/i.test(model)), [happyWanModelName]);
  for (const provider of ["fal", "atlas", "krea", "google"]) {
    const modelProviderPreferences = { veo: provider };
    const supported = provider === "fal" || provider === "atlas";
    const options = { model: happyWanModelName, mediaType: "video", modelProviderPreferences };
    assert.equal(generationProviderForModel({
      ...options, providerPreferences: modelProviderPreferences
    }), supported ? provider : null);
    assert.equal(modelProviderOptionState(happyWanModelName, "video", modelProviderPreferences).disabled, !supported);
  }
  const body = buildVideoGenerationRequest({
    node: { id: "happy", data: { model: happyWanModelName, generateAudio: false, happyWanAction: "edit" } },
    referenceVideoUrls: [video], referenceAudioUrls: [audio]
  });
  assert.equal(body.happyWanAction, "edit");
  assert.deepEqual(body.referenceAudioUrls, [audio]);
  assert.equal(body.generateAudio, false);
  assert.equal(estimateVideoRunCost({ model: happyWanModelName, provider: "atlas", duration: "5 seconds", resolution: "720p" }), 0.5);
  assert.equal(estimateVideoRunCost({ model: happyWanModelName, provider: "fal", hasVideoReference: true }), null);
  assert.equal(estimateHappyWanCost({ provider: "fal", resolution: "720p", outputSeconds: 5, inputVideoSeconds: [8] }).amountUsd, 1.3);
});
