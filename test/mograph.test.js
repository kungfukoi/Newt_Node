import {outputFormat, renderSize} from "../public/mograph/output-format.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { modes, shape, curveValues, depthShape } from "../public/mograph/shaper.mjs";
import { demo, deform, pose } from "../public/mograph/rig.mjs";
import { normalizeRoute, bindAudio, resolveTrack } from "../public/mograph/routing.mjs";
import { templates, layer, renderHint, eyeDirection, correctEyes } from "../public/mograph/motion.mjs";
import { moGraphPrice } from "../server/routes/mograph.js";
import { isRunnableNode } from "../src/nodeRunner.js";
import { nodeSchedulingKey, nodeBatchConcurrency } from "../src/nodeScheduling.js";
import { catalogNodeTypeDefinitions } from "../src/nodeRegistry.js";

test("MoGraph is a serial video operation with explicit provider selection", () => {
  const node = { type: "mograph", data: {} };
  assert.ok(catalogNodeTypeDefinitions.some(item => item.type === node.type && item.label === "MoGraph"));
  assert.ok(isRunnableNode(node));
  assert.equal(nodeSchedulingKey(node), "localMedia");
  node.data.moGraphMode = "fal";
  assert.equal(nodeSchedulingKey(node), "fal");
  assert.equal(nodeBatchConcurrency(node), 1);
  assert.equal(templates.length, 12);
});

test("Face Director shapes falling edges, alternating hits, hold timing and opposite channels", () => {
  const input = [0, 1, 0, 0, 0, 0, 1, 0, 0];
  const make = (mode, more) => shape(input, { mode, strength: 1, ...more });
  assert.equal(modes.length, 7);
  assert.deepEqual(make("scale"), input);
  assert.deepEqual(make("invert"), input.map(v => 1 - v));
  assert.equal(make("scale", { offset: .5 })[0], .5);
  assert.equal(make("bipolar_centered")[2], -1);
  assert.equal(make("bipolar_alternate")[6], -1);
  assert.equal(make("bipolar_alternate", { inverted: true })[6], 1);
  assert.equal(make("bipolar_swing")[2], 1);
  assert.equal(make("bipolar_swing")[6], -1);
  assert.equal(make("drop_pulse")[1], 0);
  assert.ok(make("drop_pulse")[3] > .8);
  assert.deepEqual(make("drop_pulse", { inverted: true }), input);
  for (const mode of modes) {
    const sample = () => curveValues({ mode, seed: 125, offset: -.5, smooth: .2, min: -10, max: 10 }, 241).values;
    assert.deepEqual(sample(), sample());
    assert.ok(sample().every(v => v >= -10 && v <= 10));
  }
});

test("depth changes turned landmarks without moving the neutral portrait", () => {
  const base = Array.from({ length: 478 }, (_, i) => [i / 478, .25 + (i % 157) / 320, -.01]);
  const map = base.map(([x]) => [x, x, x]);
  const near = depthShape(base, map);
  const far = depthShape(base, map, 1, true);
  assert.deepEqual(near.map(p => p.slice(0, 2)), base.map(p => p.slice(0, 2)));
  assert.ok(near[1][2] > far[1][2]);
  assert.deepEqual(depthShape(base, map, 0), base);
  const turned = pose(demo(), 48);
  assert.notEqual(deform(near, turned)[1][0], deform(far, turned)[1][0]);
});

test("MoGraph verifies pricing and supported durations without submitting a job", async () => {
  const fake = unit => async url => ({ ok: true, json: async () => ({ prices: [{
    endpoint_id: new URL(url).searchParams.get("endpoint_id"), currency: "USD", unit, unit_price: .005
  }] }) });
  assert.equal((await moGraphPrice("fixture", 121, fake("megapixels"))).usd, .25);
  const vertical = outputFormat({ ratio:"9:16", resolution:"1080p" });
  assert.deepEqual([vertical.width, vertical.height], [1080, 1920]);
  assert.deepEqual(renderSize(vertical,true), {width:1088, height:1920});
  const hd = await moGraphPrice("fixture",73,fake("megapixels"),vertical);
  assert.equal(hd.units,Math.ceil(1088*1920*73/1e6));
  for (const [resolution,w,h] of [["4K",3840,2160],["1080p",1920,1080],["720p",1280,720],["480p",854,480],["640 px",640,360]]) {
    const horizontal = outputFormat({resolution,ratio:"16:9"}), vertical = outputFormat({resolution,ratio:"9:16"});
    assert.deepEqual([horizontal.width,horizontal.height,vertical.width,vertical.height],[w,h,h,w]);
  }
  assert.deepEqual([outputFormat().width,outputFormat().height],[640,640]);
  assert.throws(() => outputFormat({ resolution:"invalid" }), /supported/);
  await assert.rejects(moGraphPrice("", 73, fake("megapixels")), /credential/);
  await assert.rejects(moGraphPrice("fixture", 73, fake("seconds")), /pricing/);
  await assert.rejects(moGraphPrice("fixture", 999, fake("megapixels")), /duration/);
});

test("MoGraph keeps independent audio assignments out of the keyed pose and reports missing tracks", () => {
  const tracks = demo();
  const before = pose(tracks, 10);
  tracks.routes = [
    normalizeRoute({ track: "audioIn", target: "pitch", strength: 12 }),
    normalizeRoute({ track: "audio2In", target: "left", strength: 42, min: -150, max: 150 }),
    normalizeRoute({ track: "audio2In", target: "look", add: true, strength: 16 })
  ];
  tracks.fx = [layer({ audio: true, track: "audio2In", lock: false })];
  const signals = ["audioIn", "audio2In"].map((id, i) => ({ id, energy: Array.from({ length: 121 }, (_, t) => Number(t === 10 + i)) }));
  const serialized = JSON.stringify(tracks);
  assert.deepEqual(bindAudio(tracks, signals, 121), []);
  assert.equal(pose(tracks, 10).pitch, 12);
  assert.equal(pose(tracks, 10).left, 0);
  assert.equal(pose(tracks, 10).fx.length, 0);
  assert.equal(pose(tracks, 11).pitch, 0);
  assert.equal(pose(tracks, 11).left, 42);
  assert.equal(pose(tracks, 11).look, pose(demo(), 11).look + 16);
  assert.equal(pose(tracks, 11).fx.length, 1);
  assert.equal(JSON.stringify(tracks), serialized);
  assert.deepEqual(bindAudio(tracks, signals.slice(1), 121), ["Audio 1"]);
  assert.equal(pose(tracks, 10).pitch, before.pitch);
  tracks.routes[0].enabled = false;
  assert.deepEqual(bindAudio(tracks, signals.slice(1), 121), []);
});

test("shared audio inputs preserve the selected source across reorder and disconnection", () => {
  const a = { id: "audioIn:kick:audioOut", port: "audioIn", energy: [1] };
  const b = { id: "audioIn:hats:audioOut", port: "audioIn", energy: [0] };
  assert.equal(resolveTrack("audioIn", [a, b]), b.id);
  assert.equal(resolveTrack(a.id, [b, a]), a.id);
  const tracks = demo();
  tracks.routes = [normalizeRoute({ target: "pitch", track: a.id, strength: 12 })];
  bindAudio(tracks, [a, b], 73);
  assert.equal(pose(tracks, 0).pitch, 12);
  bindAudio(tracks, [b, a], 73);
  assert.equal(pose(tracks, 0).pitch, 12);
  assert.deepEqual(bindAudio(tracks, [b], 73), ["Audio 1"]);
});

test("brow waves preserve open eye keys and omit wink instructions across a 121-frame take", () => {
  const base = Array.from({ length: 478 }, (_, i) => [.15 + i / 680, .28 + (i % 157) / 380, 0]);
  for (const [i, x] of [[33, .2], [133, .4], [362, .6], [263, .8], [468, .3], [473, .7]]) base[i] = [x, .4, 0];
  const eyes = [{ t: 0, v: { blinkL: 0, blinkR: 0 } }];
  const neutral = deform(base, pose({}, 0));
  for (const [Eyes, secondary, blinkMode] of [[eyes, 0], [eyes, 1], [[], 1], [[], 2, "fx"]]) {
    const wave = layer({ motion: "eyebrow_wave_wink", secondary, bpm: 144 });
    const tracks = { Eyes, blinkMode, fx: [wave, layer({ motion: "rodent_chew_circle" })] };
    assert.equal(correctEyes(tracks), true);
    assert.match(renderHint(tracks), /eyebrows/);
    assert.doesNotMatch(renderHint(tracks), /wink/i);
    assert.match(eyeDirection(tracks), /stay naturally open/);
    let travel = 0;
    for (let t = 0; t <= 120; t++) {
      const points = deform(base, pose(tracks, t));
      assert.deepEqual(points.visibility ?? [1, 1], [1, 1]);
      for (const i of [159, 145, 386, 374, 468, 473, 130, 247, 359, 467]) {
        assert.ok(Math.abs(points[i][1] - neutral[i][1]) < 1e-8);
      }
      travel = Math.max(travel, Math.abs(points[105][1] - neutral[105][1]));
    }
    assert.ok(travel > .02);
  }
  const allowed = { Eyes: eyes, blinkMode: "fx", fx: [layer({ motion: "eyebrow_wave_wink" }), layer({ motion: "strong_wink" })] };
  assert.equal(correctEyes(allowed), false);
  assert.match(renderHint(allowed), /emphatic wink/i);
  assert.ok(Array.from({ length: 24 }, (_, t) => deform(base, pose(allowed, t)))
    .some(points => points.visibility?.some(value => value < .9)));
});

test("Keep open overrides blink keys and audio without deleting deliberate blinks", () => {
  const tracks = demo();
  tracks.modulation = [{ target: "blinkL", min: 0, max: 100, values: [80] }];
  assert.equal(pose(tracks, 0).blinkL, 80);
  assert.equal(pose(tracks, 36).blinkR, 100);
  tracks.fx = [layer({ motion: "eyebrow_wave_wink", secondary: 0 })];
  assert.equal(correctEyes(tracks), false);
  assert.match(eyeDirection(tracks), /control video/);
  tracks.blinkMode = "open";
  assert.equal(correctEyes(tracks), true);
  assert.equal(pose(tracks, 0).blinkL, 0);
  assert.equal(pose(tracks, 36).blinkR, 0);
  assert.match(eyeDirection(tracks), /stay naturally open/);
  tracks.blinkMode = "auto";
  assert.equal(pose(tracks, 36).blinkR, 100);
});

test("brow-only waves keep the full lift and leave space above both upper lids", () => {
  const base = Array.from({ length: 478 }, (_, i) => [.15 + i / 680, .4, 0]);
  base[10][1] = .1;
  base[152][1] = .8;
  for (const [i, x] of [[33, .2], [133, .4], [362, .6], [263, .8], [468, .3], [473, .7]]) base[i] = [x, .4, 0];
  const row = [70, 63, 105, 66, 107, 336, 296, 334, 293, 300];
  const lower = [46, 53, 52, 65, 55, 285, 295, 282, 283, 276];
  for (const [k, id] of row.entries()) {
    const x = .2 + (k >= 5 ? .4 : 0) + .05 * (k % 5);
    base[id] = [x, .29, 0];
    base[lower[k]] = [x, .31, 0];
  }
  const sample = (secondary, t, browOffsetY) => deform(base, pose({
    fx: [layer({ motion: "eyebrow_wave_wink", secondary, cycle: 24, browOffsetY })]
  }, t));
  for (let t = 0; t < 24; t++) {
    const held = sample(0, t), free = sample(1, t);
    for (const i of row) {
      assert.ok(held[i][1] <= .4 - .12 * .4);
      if (free[i][1] < base[i][1]) assert.equal(held[i][1], free[i][1]);
    }
  }
  assert.ok(sample(0, 18)[70][1] > base[70][1]);
  assert.deepEqual(sample(1, 18), sample(0, 18));
  const brows = new Set([...row, ...lower]);
  for (const t of [0, 7, 18]) {
    const neutral = sample(1, t);
    for (const offset of [-50, 50]) {
      const shifted = sample(1, t, offset);
      for (const [i, point] of shifted.entries()) {
        const delta = brows.has(i) ? .4 * offset / 100 : 0;
        assert.ok(Math.abs(point[1] - neutral[i][1] - delta) < 1e-8);
        assert.ok(Math.abs(point[0] - neutral[i][0]) < 1e-8);
      }
    }
  }
  assert.ok(sample(1, 18, 50)[70][1] > base[145][1]);
});
