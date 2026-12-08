import assert from "node:assert/strict";
import test from "node:test";
import { buildTripoH35FalRequest, estimateTripoH35Cost, model3DFaceCount, tripoH35InputError } from "../src/model3D.js";
import { model3DNames } from "../src/modelOptions.js";
import { providerSupportedModels } from "../src/modelProviderRouting.js";

const front = "https://example.test/front.png";
const left = "https://example.test/left.png";
const back = "https://example.test/back.png";
const right = "https://example.test/right.png";

test("Tripo H3.5 is a Fal-only model with distinct text, image, and multiview requests", () => {
  assert.ok(providerSupportedModels("model3d", "fal").includes(model3DNames.tripoH35));
  assert.ok(!providerSupportedModels("model3d", "krea").includes(model3DNames.tripoH35));
  const text = buildTripoH35FalRequest({ prompt: "A red lantern", generateType: "Geometry", enablePbr: true });
  assert.deepEqual(text, {
    endpoint: "tripo3d/h3.5/text-to-3d",
    mode: "Text to 3D",
    input: { prompt: "A red lantern", texture: false, pbr: false, geometry_quality: "standard", face_limit: 500000 }
  });
  const image = buildTripoH35FalRequest({ imageViews: { front }, enablePbr: true, faceCount: 6_000_000 });
  assert.deepEqual(image, {
    endpoint: "tripo3d/h3.5/image-to-3d",
    mode: "Image to 3D",
    input: { image_url: front, texture: true, pbr: true, geometry_quality: "standard", texture_quality: "standard", face_limit: 2_000_000 }
  });
  const views = buildTripoH35FalRequest({
    imageViews: { back, right, front, left }, prompt: "An old text-only prompt",
    geometryQuality: "detailed", textureQuality: "extreme", faceCount: 5_000_000
  });
  assert.equal(views.endpoint, "tripo3d/h3.5/multiview-to-3d");
  assert.deepEqual(views.input, {
    image_urls: [front, left, back, right], texture: true, pbr: false,
    geometry_quality: "detailed", texture_quality: "extreme", face_limit: 5_000_000
  });
  assert.equal(estimateTripoH35Cost(views).amountUsd, 0.75);
  assert.equal(estimateTripoH35Cost(text).amountUsd, 0.30);
  assert.equal(model3DFaceCount(700, model3DNames.tripoH35, "detailed"), 1000);
});

test("Tripo rejects missing or unsupported named views and invalid prompts before generation", () => {
  assert.match(tripoH35InputError({ left }), /Connect a Front/);
  assert.match(tripoH35InputError({ front, back }), /Fill any missing view/);
  assert.match(tripoH35InputError({ front, top: back }), /Disconnect the other views/);
  assert.throws(() => buildTripoH35FalRequest({ imageViews: { front, right } }), { status: 400 });
  assert.match(tripoH35InputError({}, " "), /Enter a Tripo prompt/);
  assert.match(tripoH35InputError({}, "a".repeat(1025)), /1,024/);
  assert.deepEqual(buildTripoH35FalRequest({ imageViews: { front, left } }).input.image_urls, [front, left]);
});
