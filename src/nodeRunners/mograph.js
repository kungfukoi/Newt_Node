import {outputFormat} from "../../public/mograph/output-format.mjs";
import { moGraphApi } from "../api/newtApi.js";
import { appendWorkflowContextFormFields } from "../workflowContext.js";

import { slicePorts } from "../timeSlice.js";

export function moGraphActivePorts(data, ports) {
  const slicing = data.moGraphTool === "TimeSlice";
  const hidden = data.moGraphTool === "Warp Director" ? "depthIn" : "warpMaskIn";
  const sliceIds = slicePorts(data).map(p => p.id);
  return ports.filter(p => p.id !== hidden && sliceIds.includes(p.id) === slicing);
}

export const maxAudioTracks = 16;

export function moGraphAudioPorts(node, color) {
  const count = Math.max(1, Math.min(maxAudioTracks, Number(node.data?.moGraphAudioCount) || 1));
  return Array.from({ length: count }, (_, index) => ({
    id: index ? "audio" + (index + 1) + "In" : "audioIn", label: "Audio " + (index + 1), color
  }));
}

export function moGraphInputs(node, incoming, urlFor) {
  const connected = port => {
    const item = incoming[port]?.at(-1);
    return item ? urlFor(item.source, item.edge) || "" : null;
  };
  const image = connected("imageIn");
  if (node.data.moGraphTool === "TimeSlice") {
    const videoIn = connected("videoIn"), videoBIn = connected("videoBIn"), sliceMaskIn = connected("sliceMaskIn");
    const missing = !videoIn ? "Connect a source clip to Video A." : node.data.timeSlice?.effect === "Dual" && !videoBIn
      ? "Connect a second clip to Video B for Dual." : sliceMaskIn === "" ? "The connected mask is empty." : "";
    return { videoIn, videoBIn, sliceMaskIn, missing, audioTracks: [] };
  }
  const portrait = image ?? (node.data.moGraphSample ? "/mograph/Mara.png" : "");
  const warp = node.data.moGraphTool === "Warp Director";
  const warpMask = warp ? connected("warpMaskIn") : null;
  const depth = warp ? null : connected("depthIn");
  // Audio handles allow several incoming wires. Identify a stem by its source,
  // so reordering wires or changing the selected audio file keeps its assignments.
  const audioTracks = moGraphAudioPorts(node).flatMap(({ id: port, label }) => {
    const entries = incoming[port] || [];
    return entries.map(({ source, edge, batchSource }, i) => {
      const data = source.data || {};
      const selected = data.resultItems?.[data.selectedResultIndex || 0];
      const title = data.title && !/^Audio( \d+)?$/.test(data.title) ? data.title : "";
      const name = title || selected?.fileName || data.fileName || selected?.label || data.title || "Connected audio";
      const id = [port, (batchSource || source).id, edge.from.port].map(encodeURIComponent).join(":");
      const number = entries.length > 1 ? label + "." + (i + 1) : label;
      return { id, port, label: number + " · " + name, name, url: urlFor(source, edge) || "" };
    });
  });
  const empty = audioTracks.find(track => !track.url);
  const missing = warp && !portrait ? "Connect an image or select the sample."
    : warpMask === "" ? "The connected warp mask is empty."
    : !portrait ? image === null ? "Connect a portrait or select the sample." : "The portrait input is empty."
    : depth === "" ? "The depth input is empty." : empty ? empty.label + " is empty." : "";
  const soundtrack = audioTracks.find(track => track.id === node.data.moGraphOutputAudio);
  const missingSoundtrack = node.data.moGraphOutputAudio && !soundtrack?.url
    ? "Reconnect the selected output audio, choose another track or select Silent." : "";
  return { portrait, depth, warpMask, audioTracks, soundtrack, missingSoundtrack, missing, connected: image !== null };
}

export async function runMoGraph({ node, inputs, workflowContext, shouldTrack, update, audioCopy = false, estimateUsd }) {
  const makeForm = () => {
    const form = new FormData();
    appendWorkflowContextFormFields(form, workflowContext);
    form.append("nodeId", node.id);
    form.append("nodeTitle", node.data.title || "MoGraph");
    form.append("nodeType", "mograph");
    return form;
  };
  const selected = node.data.resultItems?.[node.data.selectedResultIndex || 0];
  if (node.data.moGraphTool === "TimeSlice") {
    if (inputs.missing) throw new Error(inputs.missing);
    const form = makeForm();
    form.append("mode", "TimeSlice");
    form.append("settings", JSON.stringify(node.data.timeSlice || {}));
    form.append("videoA", inputs.videoIn);
    if (node.data.timeSlice?.effect === "Dual") form.append("videoB", inputs.videoBIn);
    if (inputs.sliceMaskIn) form.append("mask", inputs.sliceMaskIn);
    update({ moGraphProgress: "Rendering TimeSlice locally…" });
    return { item: await moGraphApi.render(form) };
  }
  async function restoreEyes(source) {
    if (!source?.url) throw new Error("Select a saved MoGraph result.");
    update({ moGraphProgress: "Finding open eyes…" });
    const url = new URL("/mograph/open-eyes.mjs", window.location.origin);
    const { openEyes } = await import(/* @vite-ignore */ url.href);
    const { frames, n, frameCodec } = await openEyes(source.url, (i, total) => {
      if (!shouldTrack()) throw new Error("MoGraph stopped.");
      if (i % 6 === 1) update({ moGraphProgress: "Restoring eyes " + i + " / " + total });
    });
    if (!shouldTrack()) return;
    const copy = makeForm();
    copy.append("mode", "OpenEyes");
    if (frameCodec) copy.append("frameCodec", frameCodec);
    copy.append("sourceVideoUrl", source.url);
    copy.append("n", String(n));
    copy.append("frames", frames, "open-eyes.bin");
    update({ moGraphProgress: "Saving open eyes…" });
    return moGraphApi.render(copy);
  }
  if (inputs.missingSoundtrack) throw new Error(inputs.missingSoundtrack);
  const { soundtrack } = inputs;
  const form = makeForm();
  if (soundtrack) {
    form.append("soundtrackUrl", soundtrack.url);
    form.append("soundtrackName", soundtrack.name);
  }
  if (audioCopy) {
    const source = selected?.url;
    if (!source || !soundtrack) throw new Error("Select a saved result and an output audio track.");
    form.append("mode", "Soundtrack");
    form.append("sourceVideoUrl", source);
    update({ moGraphProgress: "Adding soundtrack locally…" });
    return { item: await moGraphApi.render(form) };
  }
  if (inputs.missing) throw new Error(inputs.missing);
  const warp = node.data.moGraphTool === "Warp Director";
  const take = warp ? node.data.warpTake : node.data.moGraphTake;
  const mode = warp ? node.data.warpMode || "Overlay" : node.data.moGraphMode || "Control";
  if (warp) form.append("tool", "Warp Director");
  const n = take?.n ?? 121;
  const paid = mode === "fal";
  let price;
  if (paid) {
    // Direct Run carries the displayed quote. Workflow runs obtain a quote
    // here; the server rechecks both paths immediately before submission.
    price = estimateUsd ?? (await moGraphApi.quote(n, node.data.moGraphOutputFormat)).usd;
    if (!Number.isFinite(price) || price <= 0) throw new Error("Could not confirm the fal estimate.");
    if (!shouldTrack()) return;
  }
  update({ moGraphProgress: warp ? "Preparing warp…" : "Tracking face…" });
  const url = new URL(warp ? "/mograph/warp-render.mjs" : "/mograph/runtime.mjs", window.location.origin);
  const renderer = await import(/* @vite-ignore */ url.href);
  const renderGuide = warp ? renderer.renderWarp : renderer.renderGuide;
  const pack = await renderGuide({ take, mode, format: node.data.moGraphOutputFormat, ...inputs }, frame => {
    if (!shouldTrack()) throw new Error("MoGraph stopped.");
    if (frame % 12 === 1) update({ moGraphProgress: "Drawing " + frame + " / " + n });
  });
  if (!shouldTrack()) return;
  if (node.data.moGraphOutputFormat) {
    const { ratio, resolution } = outputFormat(node.data.moGraphOutputFormat);
    form.append("ratio", ratio);
    form.append("resolution", resolution);
  }
  if (pack.frameCodec) form.append("frameCodec", pack.frameCodec);
  form.append("mode", mode);
  form.append("n", String(n));
  form.append("frames", pack.frames, "guide.bin");
  if (paid) {
    form.append("image", pack.image, "portrait.png");
    form.append("approved", String(price));
    const prompt = warp ? node.data.warpPrompt?.trim() || "Follow the motion in the reference video. Keep the camera locked and preserve the subject, lighting and background."
      : node.data.prompt?.trim() || "Locked camera. Preserve the subject, lighting and background. Natural facial motion. " + pack.hint;
    form.append("prompt", [prompt.trim(), pack.eyeDirection].filter(Boolean).join(" "));
  }
  update({ moGraphProgress: paid ? "Rendering on fal…" : "Encoding MP4…" });
  // Keep the paid original in the workflow. Only the selected final copy goes to the output target.
  const correct = paid && pack.correctEyes;
  if (correct) form.delete("outputTargetPath");
  const original = await moGraphApi.render(form);
  if (!correct || !shouldTrack()) return { item: original };
  try {
    return { item: await restoreEyes(original), original };
  } catch (error) {
    return { item: original, warning: "Showing the original fal video. Open-eye correction failed. " + error.message };
  }
}
