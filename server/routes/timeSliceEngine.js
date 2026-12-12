// Temporal slicing adapted from SYSTMS TimeSlice Nodes. See TimeSlice-LICENSE.txt.
import { closeSync, openSync, readSync, writeSync } from "node:fs";
import { parentPort, workerData } from "node:worker_threads";

import { slicePlan, geometry, paintStrip } from "../../src/timeSliceSampling.js";

// Read only the horizontal strip needed from each source frame. Even a
// 2,000-band interleave does not require loading the entire clip into RAM.
export function renderSlices({ settings: s, paths, lengths, width, height, maskPath, maskFrames, output }) {
  const plan = slicePlan(s, lengths);
  const handles = [];
  function open(file, mode) {
    const fd = openSync(file, mode);
    handles.push(fd);
    return fd;
  }
  try {
    const files = paths.map(path => open(path, "r"));
    const mask = maskPath ? open(maskPath, "r") : null;
    const target = open(output, "w");
    const pixels = width*height;
    let previousCount, previousAngle, geo;
    for (let t = 0; t < plan.frames; t++) {
      const { count, angle, map, indices } = plan.at(t);
      if (count !== previousCount || angle !== previousAngle) {
        geo = geometry(s, count, angle, width, height);
        previousCount = count;
        previousAngle = angle;
      }
      const rows = Math.max(1, Math.floor(64*1024*1024 / (width*3*(Math.min(count, lengths.reduce((a,b)=>a+b,0))+3))));
      for (let y = 0; y < height; y += rows) {
        const size = width*Math.min(rows, height-y);
        const start = y*width;
        const cache = new Map();
        function strip(fd, frame, channels) {
          const key = fd + "/" + frame;
          if (!cache.has(key)) {
            const buf = Buffer.allocUnsafe(size*channels);
            if (readSync(fd, buf, 0, buf.length, (frame*pixels+start)*channels) !== buf.length) throw Error("Incomplete TimeSlice source frame.");
            cache.set(key, buf);
          }
          return cache.get(key);
        }
        const color = s.output === "Sliced video";
        const samples = color ? map.map((j,i) => strip(files[j], indices[i], 3)) : [];
        const matte = mask !== null ? strip(mask, Math.min(t, maskFrames-1), 1) : null;
        const original = color && matte ? strip(files[0], plan.original(t), 3) : null;
        const out = Buffer.allocUnsafe(size*3);
        paintStrip({ s, width, y, size, geo, count, samples, matte, original, out });
        writeSync(target, out);
      }
    }
    return plan.frames;
  } finally {
    for (const fd of handles) closeSync(fd);
  }
}

if (parentPort && workerData?.timeSlice) parentPort.postMessage(renderSlices(workerData.timeSlice));
