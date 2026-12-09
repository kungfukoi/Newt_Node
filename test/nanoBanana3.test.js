import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { buildNanoBanana3UrlRequest, isNanoBanana3Model, nanoBanana3LayerOptions } from "../src/nanoBanana3.js";
import { decomposeNanoBanana3, generateNanoBanana3, segmentNanoBanana3 } from "../server/nano-banana-3.js";
import { prepareImageEdit, finishImageEdit } from "../server/image-edit.js";
import { imageEditModelOptions } from "../src/imageEdit.js";
import { imageModelOptions, storyboardImageModelOptions } from "../src/modelOptions.js";
import { cameraCoverageModels } from "../src/cameraCoverage.js";
import { characterSheetModelOptions } from "../src/characterSheetModels.js";
import { modelProviderOptionState } from "../src/modelProviderRouting.js";
import { generationProviderForModel } from "../src/generationPricing.js";

const model = "Nano Banana 3";
const front = "https://example.test/front.png";
const maskUrl = "https://example.test/mask.png";

test("Nano Banana 3 has independent generation, workflow and editor choices", () => {
  for (const list of [imageEditModelOptions, imageModelOptions, storyboardImageModelOptions, cameraCoverageModels, characterSheetModelOptions]) {
    assert.equal(list.filter(value => value === model).length, 1);
  }
  assert.equal(isNanoBanana3Model("NBP 3"), true);
  assert.equal(isNanoBanana3Model("Nano Banana 2.1"), false);
  for (const provider of ["fal", "google", "krea", "atlas"]) {
    const providerPreferences = { imageGeneration: provider };
    assert.equal(generationProviderForModel({ model, mediaType: "image", providerPreferences }), provider === "atlas" ? null : provider);
    assert.equal(modelProviderOptionState(model, "image", providerPreferences).disabled, provider === "atlas");
  }
});

test("Fal and Krea get distinct endpoints and exact native mask and size settings", () => {
  const prompt = "Edit the coat";
  const edited = buildNanoBanana3UrlRequest({ provider: "fal", prompt, imageUrls: [front], maskUrl, resolution: "8K" });
  assert.equal(edited.endpoint, "google/nano-banana-3/edit");
  assert.equal(edited.input.mask_url, maskUrl);
  assert.equal(edited.input.resolution, "8K");
  assert.equal(edited.input.enable_web_search, false);
  assert.equal(buildNanoBanana3UrlRequest({ provider: "fal", prompt }).endpoint, "google/nano-banana-3");
  const krea = buildNanoBanana3UrlRequest({ provider: "krea", prompt, imageUrls: [front], maskUrl, background: "transparent" });
  assert.equal(krea.endpoint, "/generate/image/google/nano-banana-3");
  assert.deepEqual(krea.input, { prompt, image_urls: [front], mask_url: maskUrl, resolution: "2K",
    background: "transparent", output_format: "png", thinking_level: "medium" });
  assert.throws(() => buildNanoBanana3UrlRequest({ provider: "krea", prompt, aspectRatio: "8:1" }), { status: 400 });
  assert.throws(() => buildNanoBanana3UrlRequest({ provider: "fal", prompt, imageUrls: Array(15).fill(front) }), { status: 400 });
});

test("Google Interactions gets a matching binary mask while the editor preserves the full-size original", async () => {
  const width = 32;
  const height = 16;
  const source = await sharp({ create: { width, height, channels: 4, background: "#0000ff" } }).png().toBuffer();
  const selection = await sharp({ create: { width: 16, height, channels: 4, background: "#ffffff" } })
    .extend({ right: 16, left: 0, top: 0, bottom: 0, background: "#00000000" }).png().toBuffer();
  const prepared = await prepareImageEdit({ source, selection, mode: "edit", prompt: "Change to red", model });
  const generated = await sharp({ create: { width, height, channels: 4, background: "#ff0000" } }).png().toBuffer();
  let request;
  const result = await generateNanoBanana3({ provider: "google", prompt: prepared.submittedPrompt, images: prepared.images, mask: prepared.mask }, {
    key: "mock",
    fetchImpl: async (_url, options) => {
      request = JSON.parse(options.body);
      return Response.json({ id: "mock", steps: [{ type: "model_output", content: [{ type: "image", mime_type: "image/png", data: generated.toString("base64") }] }] });
    }
  });
  assert.equal(request.model, "gemini-nano-banana-3");
  assert.equal(request.input[0].annotations[0].reference_type, "base_image");
  assert.equal(request.input[1].annotations[0].reference_type, "mask");
  const base = await sharp(Buffer.from(request.input[0].data, "base64")).metadata();
  const mask = await sharp(Buffer.from(request.input[1].data, "base64")).greyscale().raw().toBuffer({ resolveWithObject: true });
  assert.equal(mask.info.width, base.width);
  assert.equal(mask.info.height, base.height);
  assert.equal(mask.data[0], 255);
  assert.equal(mask.data[base.width - 1], 0);
  assert.equal(result.endpoint, "gemini-nano-banana-3");
  const finished = await sharp(await finishImageEdit(prepared, result.imageBuffer)).ensureAlpha().raw().toBuffer();
  assert.deepEqual([...finished.subarray(0, 4)], [255, 0, 0, 255]);
  assert.deepEqual([...finished.subarray((width - 1) * 4, width * 4)], [0, 0, 255, 255]);
});


test("Nano Banana 3 uses native layer endpoints and preserves provider order", async () => {
  const image = Buffer.from("source");
  const options = nanoBanana3LayerOptions({ resolution: "1K", numLayers: "5" });
  const request = { image, width: 720, height: 480, prompt: "Isolate the sign", options };
  const sign = "https://example.test/sign.png";
  for (const provider of ["fal", "krea"]) {
    const result = await decomposeNanoBanana3({ ...request, provider }, {
      upload: async asset => {
        assert.deepEqual(asset.buffer, image);
        assert.equal(asset.mimeType, "image/png");
        return front;
      },
      submitLayers: async (endpoint, input) => {
        assert.equal(input.image_url, front);
        assert.equal(input.resolution, "1K");
        assert.equal(input.thinking_level, "high");
        if (provider === "fal") {
          assert.equal(endpoint, "google/nano-banana-3/layer-decomposition");
          assert.equal(input.num_layers, 5);
          assert.equal(input.aspect_ratio, "3:2");
          assert.equal(input.prompt, "Isolate the sign");
          return { id: "fal-job", layers: [{ url: front }, null, { url: sign }] };
        }
        assert.equal(endpoint, "/generate/image/google/nano-banana-3/layers");
        assert.equal("num_layers" in input, false);
        assert.equal("aspect_ratio" in input, false);
        assert.match(input.prompt, /5 full-canvas.*background first/);
        assert.match(input.prompt, /Isolate the sign/);
        return { id: "krea-job", layers: [front, null, sign] };
      }
    });
    assert.equal(result.id, provider + "-job");
    assert.deepEqual(result.assets.map(({ url, label, layer }) => [url, label, layer.index]), [
      [front, "Background", 0], [undefined, "Layer 1", 1], [sign, "Layer 2", 2]
    ]);
  }
  await assert.rejects(decomposeNanoBanana3({ ...request, provider: "krea", width: 2400 }, {}), { status: 400 });
  assert.throws(() => nanoBanana3LayerOptions({ numLayers: 7 }), { status: 400 });
});

test("Google layer separation retains image parts across Interactions output steps", async () => {
  const image = Buffer.from("source");
  const part = name => ({ type: "image", mime_type: "image/png", data: Buffer.from(name).toString("base64") });
  const result = await decomposeNanoBanana3({ provider: "google", image, width: 480, height: 720,
    options: nanoBanana3LayerOptions() }, {
    key: "mock",
    fetchImpl: async (_url, { body }) => {
      const payload = JSON.parse(body);
      assert.equal(payload.model, "gemini-nano-banana-3");
      assert.equal(payload.input[0].data, image.toString("base64"));
      assert.match(payload.input[1].text, /4 full-canvas/);
      assert.deepEqual(payload.response_format, { type: "image", mime_type: "image/png", image_size: "2K", background: "auto", aspect_ratio: "2:3" });
      assert.equal(payload.generation_config.thinking_level, "high");
      return Response.json({ id: "google-job", steps: [
        { type: "model_output", content: [part("background"), { type: "text", text: "Separating objects" }] },
        { type: "model_output", content: [part("lamp"), part("sign")] }
      ] });
    }
  });
  assert.equal(result.id, "google-job");
  assert.deepEqual(result.assets.map(asset => asset.buffer.toString()), ["background", "lamp", "sign"]);
  assert.equal(result.cost.units, 3);
});


test("Nano Banana 3 segmentation uses each selected provider’s lossless PNG contract", async () => {
  const image = Buffer.from("image data");
  const prompt = "Return an aligned instance segmentation map.";
  const target = "the dog";
  for (const provider of ["fal", "krea", "google"]) {
    const result = await segmentNanoBanana3({ provider, image, prompt, target }, {
      key: "mock",
      upload: async asset => { assert.deepEqual(asset.buffer, image); return front; },
      submit: async (endpoint, input) => {
        assert.equal(input.aspect_ratio, "1:1");
        assert.equal(input.thinking_level, "high");
        assert.equal(input.prompt, prompt);
        if (provider === "fal") {
          assert.equal(endpoint, "google/nano-banana-3/dense-perception");
          assert.equal(input.task, "instance_segmentation");
          assert.equal(input.target, target);
          assert.equal(input.image_url, front);
        } else {
          assert.equal(endpoint, "/generate/image/google/nano-banana-3");
          assert.equal(input.task, undefined);
          assert.deepEqual(input.image_urls, [front]);
          assert.equal(input.output_format, "png");
        }
        return { requestId: "segmentation", remoteImage: { url: maskUrl } };
      },
      fetchImpl: async (_url, { body }) => {
        const payload = JSON.parse(body);
        assert.equal(payload.model, "gemini-nano-banana-3");
        assert.equal(payload.input[1].text, prompt);
        assert.equal(payload.response_format.mime_type, "image/png");
        assert.equal(payload.generation_config.thinking_level, "high");
        return Response.json({ id: "segmentation", steps: [{ type: "model_output", content: [
          { type: "image", mime_type: "image/png", data: image.toString("base64") }
        ] }] });
      }
    });
    assert.equal(result.requestId, "segmentation");
    if (provider === "google") assert.deepEqual(result.imageBuffer, image);
    else assert.equal(result.remoteImage.url, maskUrl);
  }
});
