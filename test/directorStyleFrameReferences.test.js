import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { prepareDirectorStyleFrameReferences } from "../server/director-style-frame-references.js";

test("Style Frame neutralizes the scene guides before upload and preserves moodboard bytes and order", async () => {
  const location = await sharp({ create: { width: 4, height: 2, channels: 3, background: "#eca451" } }).png().toBuffer();
  const board = await sharp({ create: { width: 2, height: 4, channels: 3, background: "#176fb7" } }).png().toBuffer();
  const char = await sharp({ create: { width: 2, height: 3, channels: 4, background: { r: 10, g: 30, b: 70, alpha: 0.5 } } }).png().toBuffer();
  const urls = ["/inputs/location.png", "/outputs/board.png", "/inputs/char.png"];
  const buffers = [location, board, char];
  const readAsset = async url => ({ buffer: buffers[urls.indexOf(url)], fileName: url.split("/").at(-1), mimeType: "image/png" });

  const prepared = await prepareDirectorStyleFrameReferences(urls, [0, 2], readAsset);
  assert.deepEqual(prepared.map(image => image.fileName), ["location-neutral.png", "board.png", "char-neutral.png"]);
  assert.deepEqual(prepared[1].buffer, board);
  for (const slot of [0, 2]) {
    const { data, info } = await sharp(prepared[slot].buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const original = await sharp(buffers[slot]).metadata();
    assert.equal(info.width, original.width);
    assert.equal(info.height, original.height);
    const [red, green, blue, alpha] = data;
    assert.equal(red, green);
    assert.equal(green, blue);
    assert.equal(alpha, slot === 2 ? 128 : 255);
  }
  await assert.rejects(prepareDirectorStyleFrameReferences(urls, [0, 1, 2], readAsset), { status: 400 });
  await assert.rejects(prepareDirectorStyleFrameReferences(urls, [3], readAsset), { status: 400 });
});

test("Style Frame uses the board palette on a location guide while keeping the board image intact", async () => {
  const location = await sharp({ create: { width: 6, height: 3, channels: 3, background: "#777a80" } }).png().toBuffer();
  const board = await sharp({ create: { width: 9, height: 4, channels: 3, background: "#d32942" } }).png().toBuffer();
  const urls = ["/inputs/location.png", "/outputs/board.png"];
  let boardReads = 0;
  const readAsset = async url => {
    if (url === urls[1]) boardReads++;
    return { buffer: url === urls[0] ? location : board, fileName: url.split("/").at(-1), mimeType: "image/png" };
  };
  const prepared = await prepareDirectorStyleFrameReferences(urls, [0], readAsset, { lightingSlots: [0], paletteUrls: [urls[1]] });
  assert.equal(boardReads, 1);
  assert.deepEqual(prepared.map(image => image.fileName), ["location-moodboard-lighting.png", "board.png"]);
  assert.deepEqual(prepared[1].buffer, board);
  const { data, info } = await sharp(prepared[0].buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height], [6, 3]);
  assert.ok(data[0] > data[1] + 70 && data[0] > data[2] + 70);
  await assert.rejects(prepareDirectorStyleFrameReferences(urls, [0], readAsset, { lightingSlots: [1], paletteUrls: [urls[1]] }), { status: 400 });
});
