import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { maskContains, objectAtPoint, selectObjectMarks, objectSelectionInput } from "../src/objectSelection.js";
import { encodeObjectMask, prepareObjectSource } from "../server/object-selection.js";
import { decodeNanoBanana3Scan, prepareNanoBanana3Scan } from "../server/nano-banana-3-masks.js";

const big = { id: "big", width: 4, height: 2, runs: [0, 8], area: 8 };
const small = { id: "small", width: 4, height: 2, runs: [1, 2, 5, 2], area: 4 };
test("hover chooses the smallest containing object and respects mask holes and borders", () => {
  assert.equal(objectAtPoint([big, small], { x: .4, y: .3 }), small);
  assert.equal(objectAtPoint([big, small], { x: .01, y: .3 }), big);
  assert.equal(maskContains(small, { x: .99, y: .99 }), false);
  assert.equal(maskContains(big, { x: 1, y: .5 }), false);
});
test("normal object click replaces selection, Shift adds, Alt subtracts without erasing annotations", () => {
  const drawing = { layer: "drawing", tool: "pen" }, previous = { layer: "selection", tool: "rectangle" };
  assert.deepEqual(selectObjectMarks([drawing, previous], small).slice(0, -1), [drawing]);
  assert.equal(selectObjectMarks([drawing, previous], small, { shiftKey: true }).length, 3);
  assert.equal(selectObjectMarks([previous], small, { shiftKey: true, altKey: true }).at(-1).subtract, true);
});
test("Fal inputs distinguish auto masks, pixel point prompts, and text selection", () => {
  assert.equal(objectSelectionInput({ imageUrl: "source" }).points_per_side, 32);
  assert.equal(objectSelectionInput({ imageUrl: "source" }).pred_iou_thresh, .75);
  const point = objectSelectionInput({ imageUrl: "source", point: { x: 1, y: .5 }, width: 640, height: 360 });
  assert.equal(point.prompt, "");
  assert.deepEqual(point.point_prompts, [{ x: 639, y: 180, label: 1 }]);
  assert.equal(point.apply_mask, false);
  assert.equal(objectSelectionInput({ imageUrl: "source", prompt: "all people" }).prompt, "all people");
});
test("opaque grayscale masks become selectable runs, not opaque rectangles", async () => {
  const buffer = await sharp(Buffer.from([0, 255, 255, 0, 0, 255, 255, 0]), { raw: { width: 4, height: 2, channels: 1 } }).png().toBuffer();
  assert.deepEqual(await encodeObjectMask(buffer, 4, 2, "small"), small);
  const source = await sharp({ create: { width: 2048, height: 1024, channels: 3, background: "red" } }).png().toBuffer();
  const prepared = await prepareObjectSource(source);
  assert.deepEqual([prepared.info.width, prepared.info.height], [1024, 512]);
});


test("Nano Banana 3 decodes distinct colors, preserving holes and padded image coordinates", async () => {
  const width = 8, height = 4;
  const source = await sharp({ create: { width, height, channels: 3, background: "white" } }).png().toBuffer();
  const { image, frame, target } = await prepareNanoBanana3Scan(source, { width, height }, { point: { x: .75, y: .5 } });
  assert.deepEqual(frame, { side: 8, left: 0, top: 2, width, height });
  assert.equal((await sharp(image).metadata()).height, 8);
  assert.match(target, /\[750, 500\]/);
  const box = await prepareNanoBanana3Scan(source, { width, height }, { box: { x: .25, y: .5, w: .5, h: 1 }, prompt: "lamp" });
  assert.match(box.target, /"lamp".*\[0, 250, 500, 750\]/);
  const pixels = Buffer.alloc(8 * 8 * 3);
  const rgb = [245, 5, 0];
  for (const [x, y, color] of [[1, 2, rgb], [2, 2, rgb], [1, 3, rgb], [2, 4, rgb], [6, 3, [0, 255, 0]], [7, 7, rgb]]) {
    pixels.set(color, (y * 8 + x) * 3);
  }
  const png = await sharp(pixels, { raw: { width: 8, height: 8, channels: 3 } }).png().toBuffer();
  const masks = await decodeNanoBanana3Scan(png, frame, "test");
  assert.deepEqual(masks.map(({ area, runs }) => [area, runs]), [[4, [1, 2, 9, 1, 18, 1]], [1, [14, 1]]]);
  assert.equal(maskContains(masks[0], { x: .3, y: .3 }), false);
  await assert.rejects(decodeNanoBanana3Scan(source, frame, "test"), /analysis frame is square/);
  const black = await sharp({ create: { width: 8, height: 8, channels: 3, background: "black" } }).png().toBuffer();
  assert.deepEqual(await decodeNanoBanana3Scan(black, frame, "empty"), []);
});


test("Krea square JPEG maps keep source-aligned masks and reject non-palette images", async () => {
  const side = 64, width = 64, height = 32;
  const frame = { side, left: 0, top: 16, width, height };
  const bitmap = Buffer.alloc(side * side * 3);
  for (let y = 20; y < 40; y++) for (let x = 4; x < 60; x++) {
    if (x < 26) bitmap[(y * side + x) * 3] = 255;
    else if (x > 38) bitmap[(y * side + x) * 3 + 1] = 255;
  }
  const jpeg = await sharp(bitmap, { raw: { width: side, height: side, channels: 3 } }).jpeg().toBuffer();
  const options = { provider: "krea" };
  const masks = await decodeNanoBanana3Scan(jpeg, frame, "krea", options);
  assert.equal(masks.length, 2);
  const red = objectAtPoint(masks, { x: .2, y: .4 });
  const green = objectAtPoint(masks, { x: .8, y: .4 });
  assert.ok(red && green && red.id !== green.id);
  assert.equal(objectAtPoint(masks, { x: .5, y: .4 }), null);
  assert.equal(objectAtPoint(masks, { x: .2, y: .9 }), null);
  assert.ok(masks.every(mask => mask.width === width && mask.height === height));
  await assert.rejects(decodeNanoBanana3Scan(jpeg, frame, "fal", { provider: "fal" }), /supported segmentation map/);
  const wrongMap = await sharp({ create: { width: side, height: side, channels: 3, background: "#808080" } }).jpeg().toBuffer();
  await assert.rejects(decodeNanoBanana3Scan(wrongMap, frame, "krea", options), /outside the requested mask palette/);
});
