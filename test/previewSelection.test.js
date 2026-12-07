import assert from "node:assert/strict";
import test from "node:test";

import { previewSelectionForNode, newestAddedPreviewIndex, modelGenerationResultPatch, groupPreviewConnections, previewStarKey, previewStarReferences, togglePreviewStarItems } from "../src/previewSelection.js";
import { cloneGraphState, remapImportedGraph, workflowStateFingerprint } from "../src/workflowState.js";

test("Preview stars survive workflow serialization, graph imports and new results", () => {
  const source = { sourceNodeId: "producer", sourcePort: "videoOut", items: [
    { url: "/outputs/first.mp4", type: "video" }, { url: "/outputs/second.mp4", type: "video" }, { url: "/outputs/first.mp4", type: "video" }
  ] };
  const refs = previewStarReferences(source);
  let stars = togglePreviewStarItems(undefined, refs[0]);
  stars = togglePreviewStarItems(stars, refs[2]);
  assert.equal(stars.length, 2);
  const graph = { nodes: [{ id: "producer", type: "videoModel", x: 0, y: 0, data: {} },
    { id: "viewer", type: "preview", x: 300, y: 0, data: { previewStarredItems: stars,
      previewSourceId: "producer:videoOut", previewResultUrl: source.items[1].url } }], edges: [], groups: [] };
  const restored = cloneGraphState(JSON.parse(JSON.stringify(graph)));
  assert.deepEqual(restored.nodes[1].data.previewStarredItems, stars);
  const fingerprint = workflowStateFingerprint(graph);
  assert.notEqual(workflowStateFingerprint({ ...graph, nodes: [graph.nodes[0], { ...graph.nodes[1], data: { previewStarredItems: [] } }] }), fingerprint);
  const appendedRefs = previewStarReferences({ ...source, items: [...source.items, { url: "/outputs/new.mp4", type: "video" }] });
  assert.equal(previewStarKey(appendedRefs[2]), previewStarKey(stars[1]));
  const copied = remapImportedGraph(restored);
  assert.equal(copied.nodes[1].data.previewSourceId, copied.nodes[0].id + ":videoOut");
  assert.equal(copied.nodes[1].data.previewResultUrl, source.items[1].url);
  assert.equal(copied.nodes[1].data.previewStarredItems[0].sourceNodeId, copied.nodes[0].id);
  assert.equal(stars[0].sourceNodeId, "producer");
  assert.deepEqual(togglePreviewStarItems(stars, refs[0]), [refs[2]]);
  assert.notEqual(previewStarKey({ ...refs[0], sourceNodeId: "other" }), previewStarKey(refs[0]));
});

test("Preview groups expanded model batch results under the real producer", () => {
  const producer = { id: "model", type: "videoModel", data: { resultItems: [0, 1, 2].map(index => ({ url: `/${index}.mp4`, type: "video" })) } };
  const connections = producer.data.resultItems.map((entry, index) => ({ source: { id: `model:entry:${index}` }, batchSource: producer, batchEntry: entry, edge: { from: { nodeId: "model", port: "videoOut" } } }));
  const grouped = groupPreviewConnections(connections);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].source, producer);
  assert.equal(grouped[0].source.data.resultItems.length, 3);
  const selection = previewSelectionForNode({ data: { previewSourceId: "model:entry:2:videoOut", previewItemIndex: 0 } },
    [{ id: "model:videoOut", items: producer.data.resultItems, legacyPreviewSources: grouped[0].legacyPreviewSources }]);
  assert.equal(selection.item.url, "/2.mp4");
});

test("Preview groups passive Batch media and retains separate normal sources", () => {
  const batch = { id: "batch", type: "batch", data: { batchMediaType: "image" } };
  const connections = [0, 1].map(index => ({ source: { id: `batch:entry:${index}` }, batchSource: batch, batchEntry: { url: `/${index}.png`, type: "image" }, edge: { from: { nodeId: "batch", port: "batchOut" } } }));
  const normal = { source: { id: "separate", type: "image" }, edge: { from: { port: "imageOut" } } };
  const grouped = groupPreviewConnections([...connections, normal]);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].source.id, "batch");
  assert.deepEqual(grouped[0].source.data.resultItems.map(item => item.url), ["/0.png", "/1.png"]);
  assert.equal(grouped[1], normal);
});

function source(id, selectedIndex = -1, count = 3) {
  return {
    id,
    items: Array.from({ length: count }, (_, index) => ({
      url: `/outputs/${id}-${index}.png`,
      type: "image",
      sourceSelectedResult: index === selectedIndex
    }))
  };
}

test("Preview follows producer selection even when its saved item index is stale", () => {
  const previewNode = {
    data: {
      previewSourceId: "image-1:imageOut",
      previewItemIndex: 2
    }
  };
  const selection = previewSelectionForNode(previewNode, [source("image-1:imageOut", 0)]);

  assert.equal(selection.source.id, "image-1:imageOut");
  assert.equal(selection.itemIndex, 0);
  assert.equal(selection.item.url, "/outputs/image-1:imageOut-0.png");
});

test("only new occurrences move Preview, in completion order when available", () => {
  const a = { url: "a" }, b = { url: "b" };
  assert.equal(newestAddedPreviewIndex([a, b], [b, a]), -1);
  assert.equal(newestAddedPreviewIndex([a, b], [a, a, b]), 1);
  assert.equal(newestAddedPreviewIndex([], [a, b]), 1);
  assert.equal(newestAddedPreviewIndex([], [{ ...a, previewCompletedAt: 5 }, { ...b, previewCompletedAt: 2 }]), 0);
});

test("Preview tracks the displayed result through a reordered final batch", () => {
  const group = source("model:videoOut", 0);
  const item = group.items[1];
  const node = { data: { previewSourceId: group.id, previewItemIndex: 2, previewResultUrl: item.url } };
  assert.equal(previewSelectionForNode(node, [group]).item, item);
  group.items.splice(1, 1);
  assert.equal(previewSelectionForNode(node, [group]).item, group.items[0]);
});

test("model selection follows completions and survives final snapshots and partial failures", () => {
  for (const type of ["imageModel", "videoModel"]) {
    const old = { url: "/old" }, early = { url: "/early", previewCompletedAt: 1 }, late = { url: "/late", previewCompletedAt: 2 };
    const node = { type, data: { resultUrl: old.url } };
    const recovery = modelGenerationResultPatch(node, { status: "complete", resultItems: [old, late, early] });
    assert.equal(recovery.selectedResultIndex, 1);
    assert.equal(recovery.resultUrl, late.url);
    node.data = { ...node.data, ...recovery, resultUrl: early.url, selectedResultIndex: 2 };
    const final = modelGenerationResultPatch(node, { status: "error", resultItems: [early, late] });
    assert.equal(final.resultUrl, early.url);
    assert.equal(final.selectedResultIndex, 0);
    const manual = { resultUrl: old.url, selectedResultIndex: 0 };
    assert.equal(modelGenerationResultPatch(node, manual), manual);
  }
});

test("Preview rail follows the live source when its saved selection is invalid", () => {
  const previewNode = {
    data: {
      previewSourceId: "image-1:imageOut",
      previewItemIndex: 7
    }
  };
  const selection = previewSelectionForNode(previewNode, [source("image-1:imageOut", 1, 2)]);

  assert.equal(selection.itemIndex, 1);
});

test("Preview rail follows the active source when its saved source was disconnected", () => {
  const previewNode = {
    data: {
      previewSourceId: "removed:imageOut",
      previewItemIndex: 0
    }
  };
  const inactiveSource = source("image-1:imageOut", -1, 1);
  const activeSource = source("image-2:imageOut", 0, 1);
  const selection = previewSelectionForNode(previewNode, [inactiveSource, activeSource]);

  assert.equal(selection.source.id, "image-2:imageOut");
});
