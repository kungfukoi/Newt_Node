import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import sharp from "sharp";
import { registerImageEditRoutes } from "../server/routes/imageEdit.js";
import { boxSelectionDocument, embedSelectionMetadata, readSelectionMetadata } from "../src/imageEditBoxExport.js";
import { boxFromDrag } from "../src/imageEditBoxes.js";

async function withEditor(run, overrides = {}) {
  const source = await sharp({ create: { width: 64, height: 96, channels: 4, background: "#123456" } }).png().toBuffer();
  const calls = [];
  const saves = [];
  const histories = [];
  const app = express();
  registerImageEditRoutes(app, {
    limiter: (_req, _res, next) => next(),
    getProvider: (_req, requested) => requested === "atlas" ? "atlas" : requested === "fal" ? "fal" : "",
    readSource: async () => ({ buffer: source }),
    generate: async (request) => {
      calls.push(request);
      return { endpoint: "openai/gpt-image-2.6/sunburst/edit", provider: request.provider === "atlas" ? "Atlas Cloud" : "fal.ai", remoteImage: { url: "mock-result" } };
    },
    readGenerated: async () => source,
    save: async (req, buffer) => {
      saves.push({ body: req.body, buffer });
      return { url: "/workflow-assets/test/outputs/edit.png", fileName: "edit.png" };
    },
    recordHistory: async (item) => histories.push(item),
    estimateCost: ({ provider }) => ({ amountUsd: null, provider }),
    sendError: (res, error) => res.status(error.status || 500).json({ error: error.message }),
    ...overrides
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const post = (changes = {}, layers = {}) => {
    const form = new FormData();
    const body = {
      sourceUrl: "/uploads/source.png",
      requestId: randomUUID(),
      prompt: "Make the jacket blue",
      provider: "fal",
      projectId: "project",
      projectName: "Edit QA",
      workflowName: "Edit QA",
      workflowPackageId: "package",
      workflowPackagePath: "/fixture/project",
      outputTargetPath: "/fixture/project/outputs",
      outputTargetFileName: "edit.png",
      outputTargetNodeId: "output1",
      outputTargetNodeTitle: "Output",
      outputTargetSourceNodeId: "image1",
      outputTargetSourceNodeTitle: "Image",
      outputTargetIndex: "1",
      nodeId: "image1",
      nodeTitle: "Image",
      mode: "edit",
      quality: "high",
      blank: "false",
      ...changes
    };
    Object.entries(body).forEach(([key, value]) => form.append(key, value));
    Object.entries(layers).forEach(([key, value]) => form.append(key, new Blob([value], { type: "image/png" }), `${key}.png`));
    return fetch(`http://127.0.0.1:${server.address().port}/api/node/edit-image`, { method: "POST", body: form });
  };
  try {
    const postSelection = (buffer, changes = {}) => {
      const form = new FormData();
      for (const [key, value] of Object.entries({ sourceUrl: "/uploads/source.png", projectId: "project", projectName: "Edit QA", workflowPackageId: "package", ...changes })) form.append(key, value);
      if (buffer) form.append("selection", new Blob([buffer], { type: "image/png" }), "image-selection.png");
      return fetch(`http://127.0.0.1:${server.address().port}/api/node/save-image-selection`, { method: "POST", body: form });
    };
    await run({ post, postSelection, source, calls, saves, histories });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test("Save Selection preserves embedded PNG metadata in managed outputs with no model request", () => withEditor(async ({ postSelection, source, calls, saves, histories }) => {
  const boxes = Array.from({ length: 12 }, (_, i) => ({ ...boxFromDrag({ x: .1, y: .1 }, { x: .3, y: .3 }, `box-${i}`), label: `Lamp ${i + 1}` }));
  const document = boxSelectionDocument(boxes, { width: 64, height: 96 }, {}, "Move @lamp-12");
  const png = embedSelectionMetadata(source, document);
  const response = await postSelection(png);
  assert.equal(response.status, 200);
  const { item } = await response.json();
  assert.equal(item.label, "Image Selection"); assert.equal(item.provider, "local"); assert.equal(item.cost.amountUsd, 0);
  assert.equal(item.url, "/workflow-assets/test/outputs/edit.png");
  assert.deepEqual(item.selectionMetadata, document);
  assert.equal(calls.length, 0); assert.deepEqual(readSelectionMetadata(saves[0].buffer), document);
  assert.equal(saves[0].body.workflowPackageId, "package");
  assert.equal(histories[0].localImage, item.url); assert.equal(histories[0].settings.boxes.length, 12);
  for (const invalid of [null, source, embedSelectionMetadata(source, { ...document, source: { width: 10, height: 10 } }), embedSelectionMetadata(source, { ...document, boxes: [{ ...document.boxes[0], tag: "@wrong" }] })]) {
    assert.equal((await postSelection(invalid)).status, 400);
  }
  assert.equal(saves.length, 1);
}));

test("Seedream 5.5 preserves transparent edits and requires Atlas for layer separation", () => {
  const generated = [];
  const transparent = sharp({ create: { width: 32, height: 48, channels: 4, background: { r: 80, g: 50, b: 20, alpha: 0.5 } } }).png().toBuffer();
  return withEditor(async ({ post, saves, histories }) => {
    const seedream = { model: "Seedream 5.5", provider: "krea" };
    const edit = await post({ ...seedream, resolution: "1K", background: "transparent", outputFormat: "png", aspectRatio: "3:2" });
    assert.equal(edit.status, 200);
    assert.deepEqual(generated[0].options, { size: "1K", background: "transparent", output_format: "png", aspect_ratio: "3:2" });
    assert.equal((await edit.json()).item.width, 32);
    assert.equal((await sharp(saves[0].buffer).raw().toBuffer())[3], 128);
    assert.equal((await post({ ...seedream, background: "transparent", outputFormat: "jpeg" })).status, 400);
    assert.equal((await post({ ...seedream, provider: "fal" })).status, 400);

    assert.equal((await post({ ...seedream, mode: "layers" })).status, 400);
    assert.equal((await post({ ...seedream, provider: "fal", mode: "layers" })).status, 400);
    assert.equal(histories.length, 1);
  }, {
    getProvider: (_req, provider) => provider,
    generate: async request => { generated.push(request); return { provider: "Krea", endpoint: "/generate/image/bytedance/seedream-5-5", remoteImage: { url: "edit" } }; },
    readGenerated: async () => transparent,
  });
});

test("Atlas layer separation accepts small cutouts and preserves JPEG, PNG alpha and OCR", () => {
  const image = sharp({ create: { width: 128, height: 128, channels: 4, background: { r: 30, g: 20, b: 10, alpha: 0.5 } } }).png().toBuffer();
  const requestOptions = { num_images: 12, resolution: "1.5k", enable_text_recognition: true, output_format: "jpeg" };
  return withEditor(async ({ post, saves, histories }) => {
    const response = await post({ model: "Seedream 5.5", provider: "atlas", mode: "layers", prompt: "Separate the sign",
      maxLayers: "12", resolution: "1.5k", textRecognition: "true", outputFormat: "jpeg" });
    assert.equal(response.status, 200);
    const { items } = await response.json();
    assert.deepEqual(items.map(item => item.mimeType), ["image/jpeg", "image/png"]);
    assert.equal(items[1].layer.textRecognition.text, "OPEN");
    assert.equal((await sharp(saves[0].buffer).metadata()).format, "jpeg");
    assert.equal((await sharp(saves[1].buffer).raw().toBuffer())[3], 128);
    assert.equal(histories[0].provider, "Atlas Cloud");
  }, {
    readSource: async () => ({ buffer: await image }),
    readGenerated: async () => image,
    decompose: async ({ provider, options, image: submitted }) => {
      assert.equal(provider, "atlas");
      assert.deepEqual(options, requestOptions);
      const { width, height } = await sharp(submitted).metadata();
      assert.deepEqual([width, height], [512, 512]);
      return { id: "atlas-layers", provider: "Atlas Cloud", endpoint: "bytedance/seedream-v5.5/layer-decomposition",
        modelName: "Seedream 5.5 Layer Decomposition", assets: [
          { url: "base", label: "Base image", layer: { index: 0 } },
          { url: "sign", label: "Sign", layer: { index: 1, textRecognition: { text: "OPEN" } } },
        ] };
    },
  });
});

test("Editing a layer locks its alpha and changes only opaque source pixels", async () => {
  const sourcePixels = Buffer.from([10, 20, 30, 255, 40, 50, 60, 128, 0, 0, 0, 0, 70, 80, 90, 255]);
  const raw = { width: 4, height: 1, channels: 4 };
  const source = await sharp(sourcePixels, { raw }).png().toBuffer();
  const generated = await sharp({ create: { width: 4, height: 1, channels: 3, background: "#d03020" } }).png().toBuffer();
  await withEditor(async ({ post, saves }) => {
    const response = await post({ model: "Seedream 5.5", provider: "krea", preserveAlpha: "true", outputFormat: "jpeg" });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).item.mimeType, "image/png");
    const result = await sharp(saves[0].buffer).raw().toBuffer();
    assert.deepEqual([...result], [208, 48, 32, 255, 40, 50, 60, 128, 0, 0, 0, 0, 208, 48, 32, 255]);
  }, { getProvider: () => "krea", readSource: async () => ({ buffer: source }), readGenerated: async () => generated });
});

test("image edits use OpenAI Image 2.6 Sunburst and retain workflow context", () => withEditor(async ({ post, calls, saves, histories }) => {
  const response = await post();
  assert.equal(response.status, 200);
  const { item } = await response.json();
  assert.equal(item.width, 64);
  assert.equal(item.height, 96);
  assert.equal(calls[0].model, "OpenAI Image 2.6 Sunburst");
  assert.equal(calls[0].variant, "sunburst");
  assert.equal(saves[0].body.workflowPackagePath, "/fixture/project");
  assert.equal(histories[0].localImage, item.url);
}));

test("image edits preserve the explicitly selected supported provider", () => withEditor(async ({ post, calls }) => {
  assert.equal((await post({ provider: "atlas" })).status, 200);
  assert.equal(calls[0].provider, "atlas");
  assert.equal((await post({ provider: "atlas", model: "OpenAI Image 2.5 Flare" })).status, 200);
  assert.equal(calls[1].model, "OpenAI Image 2.6 Flare");
  assert.equal(calls[1].variant, "flare");
  assert.equal(calls[1].provider, "atlas");
}));

test("Ideogram editor requests retain their model and history and reject unsupported routes", () => withEditor(async ({ post, calls, histories }) => {
  const response = await post({ model: "Ideogram 4.5", quality: "medium" });
  assert.equal(response.status, 200);
  assert.equal(calls[0].model, "Ideogram 4.5");
  assert.equal(calls[0].variant, undefined);
  assert.equal(histories[0].modelName, "Ideogram 4.5");
  assert.equal(histories[0].settings.editPrecision, "high");
  for (const changes of [{ provider: "atlas" }, { quality: "xhigh" }, { model: "made up" }]) {
    assert.equal((await post({ model: "Ideogram 4.5", ...changes })).status, 400);
  }
  assert.equal(calls.length, 1);
}));

test("duplicate edit IDs share one paid generation and reject changed payloads", () => withEditor(async ({ post, calls, saves }) => {
  const requestId = randomUUID();
  const first = await post({ requestId });
  const second = await post({ requestId });
  assert.deepEqual(await first.json(), await second.json());
  assert.equal(calls.length, 1);
  assert.equal(saves.length, 1);
  assert.equal((await post({ requestId, prompt: "Different request" })).status, 409);
}));

test("invalid edits never reach the provider", () => withEditor(async ({ post, calls }) => {
  for (const changes of [{ provider: "google" }, { quality: "invented" }, { requestId: "bad" }, { prompt: "" }, { mode: "remove" }]) {
    assert.equal((await post(changes)).status, 400);
  }
  assert.equal(calls.length, 0);
}));

test("provider failures are cached and never automatically retried", async () => {
  let runs = 0;
  await withEditor(async ({ post }) => {
    const requestId = randomUUID();
    for (let index = 0; index < 2; index += 1) {
      const response = await post({ requestId });
      assert.equal(response.status, 422);
    }
    assert.equal(runs, 1);
  }, { generate: async () => { runs += 1; throw Object.assign(new Error("Provider content policy rejection"), { status: 422 }); } });
});

test("history failures do not lose a generated and saved edit", () => withEditor(async ({ post, saves }) => {
  const response = await post();
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.ok(data.item.url);
  assert.match(data.warning, /History/);
  assert.equal(saves.length, 1);
}, { recordHistory: async () => { throw new Error("history unavailable"); } }));

test("Flux editor uses saved model and resolution, rejects unsupported providers before generation", async () => {
  await withEditor(async ({ post, calls, histories }) => {
    assert.equal((await post({ model: "Flux 3", provider: "atlas" })).status, 400);
    assert.equal((await post({ model: "Flux 3", resolution: "8K" })).status, 400);
    assert.equal(calls.length, 0);
    const response = await post({ model: "Flux 3", resolution: "4K" });
    assert.equal(response.status, 200); assert.equal(calls.length, 1);
    assert.equal(calls[0].model, "Flux 3"); assert.equal(calls[0].resolution, "4K");
    assert.equal(calls[0].variant, undefined); assert.equal(histories[0].settings.resolution, "4K");
  });
});

test("Nano Banana 2.1 editor preserves routing, resolution and history", () => withEditor(async ({ post, calls, histories }) => {
  const model = "Nano Banana 2.1";
  for (const changes of [{ provider: "atlas" }, { resolution: "0.5K" }, { resolution: "8K" }]) {
    assert.equal((await post({ model, ...changes })).status, 400);
  }
  assert.equal(calls.length, 0);
  const requestId = randomUUID();
  assert.equal((await post({ model, resolution: "4K", requestId })).status, 200);
  assert.equal((await post({ model, resolution: "4K", requestId })).status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].model, model);
  assert.equal(calls[0].variant, undefined);
  assert.equal(calls[0].resolution, "4K");
  assert.equal(histories[0].modelName, model);
  assert.equal(histories[0].settings.thinkingLevel, "high");
  assert.equal(histories[0].settings.enableWebSearch, false);
}));


test("boxes retain preferred model, reference image, workflow context and history", () => withEditor(async ({ post, calls, saves, histories }) => {
  const rect = { x: .3, y: .3, w: .2, h: .2, rotation: 0 };
  const box = { id: "reference", mode: "reference", label: "cat", referenceUrl: "/uploads/cat.jpg", source: rect, target: { ...rect, x: .7, rotation: 20 } };
  const response = await post({ model: "OpenAI Image 2.6 Flare", provider: "atlas", boxes: JSON.stringify([box]) });
  assert.equal(response.status, 200, JSON.stringify(await response.json()));
  assert.equal(calls[0].model, "OpenAI Image 2.6 Flare"); assert.equal(calls[0].provider, "atlas");
  assert.equal(calls[0].images.length, 3); assert.match(calls[0].prompt, /reference image 3/);
  assert.equal(histories[0].settings.boxes[0].target.rotation, 20);
  assert.equal(saves[0].body.workflowPackageId, "package");
  for (const boxes of ["broken", JSON.stringify([{ ...box, referenceUrl: "" }]), JSON.stringify([box, { ...box, id: "second", referenceUrl: "/uploads/different.jpg" }])]) {
    assert.equal((await post({ boxes })).status, 400);
  }
  assert.equal(calls.length, 1);
}));


test("image edit exposes provider billing detail instead of bare Forbidden and never retries", () => withEditor(async ({ post, calls }) => {
  const requestId = randomUUID();
  for (let i = 0; i < 2; i++) {
    const response = await post({ requestId, model: "Nano Banana 2.1" });
    assert.equal(response.status, 403);
    const body = await response.json();
    assert.match(body.error, /Fal rejected the Nano Banana 2.1 edit/);
    assert.match(body.error, /Exhausted balance/);
  }
}, { generate: async () => { throw Object.assign(new Error("Forbidden"), { status: 403, body: { detail: "User is locked. Reason: Exhausted balance. Top up your balance at fal.ai/dashboard/billing" } }); } }));


test("cutout edit masks participate in deduplication and preserve selected provider", () => withEditor(async ({ post, calls, histories }) => {
  const rect = { x: .2, y: .2, w: .2, h: .2, rotation: 0 };
  const boxes = JSON.stringify([{ id: "cat", mode: "move", label: "cat", source: rect, target: { ...rect, x: .7 } }]);
  const body = { requestId: randomUUID(), boxes, provider: "atlas" };
  const masks = { boxObjects: Buffer.from(JSON.stringify({ cat: { width: 10, height: 10, runs: [11, 2, 21, 2] } })) };
  assert.equal((await post(body, masks)).status, 200);
  assert.equal(calls[0].provider, "atlas"); assert.equal(histories[0].settings.boxStrategy, "cutout-cleanup");
  assert.equal((await post(body, masks)).status, 200); assert.equal(calls.length, 1);
  assert.equal((await post(body, { boxObjects: Buffer.from("{}") })).status, 409);
  assert.equal((await post({ boxes })).status, 400); assert.equal(calls.length, 1);
}));

test("Remove accepts an identified object and rejects malformed masks before generation", () => withEditor(async ({ post, calls, histories }) => {
  const rect = { x: .2, y: .2, w: .2, h: .2, rotation: 0 };
  const boxes = JSON.stringify([{ id: "cat", mode: "remove", label: "cat", source: rect, target: rect }]);
  const masks = { boxObjects: Buffer.from(JSON.stringify({ cat: { width: 10, height: 10, runs: [11, 2, 21, 2] } })) };
  assert.equal((await post({ boxes, provider: "atlas" }, masks)).status, 200);
  assert.equal(calls.length, 1);
  assert.equal(histories[0].settings.boxStrategy, "object-guided");
  assert.equal((await post({ boxes }, { boxObjects: Buffer.from(JSON.stringify({ cat: { width: 10, height: 10, runs: [0, 500] } })) })).status, 400);
  assert.equal(calls.length, 1);
}));


test("Nano Banana 3 layer separation saves aligned PNGs and keeps original layer indices on partial results", async () => {
  const makePng = (width, height, channels, background) => sharp({ create: { width, height, channels, background } }).png().toBuffer();
  const background = await makePng(64, 96, 3, "#567890");
  const misaligned = await makePng(40, 90, 4, "#12345680");
  const foreground = await makePng(64, 96, 4, "#12345680");
  const providerCalls = [];
  await withEditor(async ({ post, saves, histories }) => {
    const request = { mode: "layers", model: "Nano Banana 3", provider: "google", resolution: "1K", numLayers: "4", requestId: randomUUID() };
    assert.equal((await post({ ...request, provider: "atlas" })).status, 400);
    assert.equal((await post({ ...request, numLayers: "9" })).status, 400);
    const responses = await Promise.all([post(request), post(request)]);
    for (const response of responses) {
      assert.equal(response.status, 200);
      const { items, warning } = await response.json();
      assert.deepEqual(items.map(({ layer, width, height, mimeType }) => [layer.index, width, height, mimeType]), [
        [0, 64, 96, "image/png"], [3, 64, 96, "image/png"]
      ]);
      assert.match(warning, /Saved 2 of 4 layers/);
    }
    assert.equal(providerCalls.length, 1);
    assert.deepEqual(providerCalls[0].options, { resolution: "1K", num_layers: 4, thinking_level: "high", output_format: "png" });
    assert.equal(saves.length, 2);
    assert.equal((await sharp(saves[1].buffer).raw().toBuffer())[3], 128);
    assert.equal(histories.length, 1);
    assert.equal(histories[0].provider, "Google");
    assert.equal(histories[0].modelName, "Nano Banana 3");
    assert.equal(histories[0].billing.outputCount, 4);
  }, {
    getProvider: (_req, provider) => provider,
    readGenerated: async url => { assert.equal(url, "foreground"); return foreground; },
    decompose: async request => {
      providerCalls.push(request);
      return { id: "banana-layers", provider: "Google", endpoint: "gemini-nano-banana-3", modelName: "Nano Banana 3",
        assets: [
          { buffer: background, label: "Background", layer: { index: 0 } },
          { buffer: background, label: "No alpha", layer: { index: 1 } },
          { buffer: misaligned, label: "Misaligned", layer: { index: 2 } },
          { url: "foreground", label: "Layer 3", layer: { index: 3 } },
        ] };
    },
  });
});
