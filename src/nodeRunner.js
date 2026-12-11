import { editCompareEffectId } from "./editEffects.js";
import { appendResultItems } from "./mediaResults.js";
import { createWorkScheduler } from "./workScheduler.js";

export function nodeBatchCount(node, maxCount = 4) {
  const count = Number(node.data.batchCount || 1);
  const max = Math.max(1, Number(maxCount) || 4);
  return Math.min(max, Math.max(1, Number.isFinite(count) ? count : 1));
}

export function formatNodeBatchCount(value) {
  const count = Number(value) || 1;
  return `${count} gen${count === 1 ? "" : "s"}`;
}

export function nodeBatchStatusMessage(mediaType, total, completed, failures) {
  const label = mediaType === "audio" ? "audio" : mediaType === "image" ? "image" : "video";
  const firstError = failures[0]?.reason?.message || "";
  return `${completed} of ${total} ${label} generations complete.${firstError ? ` ${firstError}` : ""}`;
}

export function nodeRunIndexes(count) {
  return Array.from({ length: count }, (_, index) => index);
}

export function fulfilledRunValues(settledResults, { flatten = false } = {}) {
  const values = settledResults.filter((item) => item.status === "fulfilled").map((item) => item.value);
  return flatten ? values.flatMap((value) => (Array.isArray(value) ? value : [value])) : values;
}

export function rejectedRunResults(settledResults) {
  return settledResults.filter((item) => item.status === "rejected");
}

export function firstNewResultIndex(resultItems, newItems) {
  return Math.max(0, resultItems.length - newItems.length);
}

export function appendedNodeResultState(existingItems, newItems, mediaType) {
  const normalizedNewItems = Array.isArray(newItems) ? newItems : [newItems];
  const resultItems = appendResultItems(existingItems, normalizedNewItems, mediaType);
  return {
    resultItems,
    firstNewIndex: firstNewResultIndex(resultItems, normalizedNewItems)
  };
}

export function resultTextFromItems(items = []) {
  return items.map((item) => item.text).filter(Boolean).join("\n\n");
}

export function batchRunError(mediaType, total, successes, failures) {
  return failures.length ? nodeBatchStatusMessage(mediaType, total, successes.length, failures) : "";
}

export function ensureRunSuccesses(successes, failures, fallbackMessage) {
  if (!successes.length) {
    const reason = failures[0]?.reason;
    if (reason instanceof Error) throw reason;
    throw new Error(reason?.message || fallbackMessage);
  }
  return successes;
}

export function isRunnableNode(node) {
  if (node.type === "edit" && node.data?.editEffect === editCompareEffectId) return false;
  return ["text", "textAgent", "skillDirector", "imageModel", "explore", "videoModel", "audioModel", "utility", "edit", "keyer", "mograph", "assembly", "model3d", "storyboard", "autoAspect", "coverage", "output"].includes(node.type);
}

export function selectedRunnableNodesForRun(nodes, selectedNodeIds, incomingByNode = {}) {
  const selectedIds = selectedNodeIds instanceof Set ? selectedNodeIds : new Set(selectedNodeIds || []);
  return (nodes || []).filter((node) => {
    if (!selectedIds.has(node.id) || !isRunnableNode(node) || node.data?.status === "running") return false;
    if (node.type !== "output") return true;
    return !(incomingByNode[node.id]?.sourceIn || []).some(({ source }) => selectedIds.has(source.id) && isRunnableNode(source));
  });
}

export function buildSelectedRunnableDependencies(nodes, edges) {
  const runnableIds = new Set(nodes.map((node) => node.id));
  const dependencies = new Map(nodes.map((node) => [node.id, []]));

  (edges || []).forEach((edge) => {
    if (!runnableIds.has(edge.from.nodeId) || !runnableIds.has(edge.to.nodeId)) return;
    dependencies.get(edge.to.nodeId)?.push(edge.from.nodeId);
  });

  // Batch containers are passive, but their selected producers must finish
  // before a selected downstream consumer reads the live collection.
  const upstream = new Map();
  const batchIds = new Set((edges || []).filter(edge => edge.from.port === "batchOut").map(edge => edge.from.nodeId));
  for (const edge of edges || []) {
    if (!upstream.has(edge.to.nodeId)) upstream.set(edge.to.nodeId, []);
    upstream.get(edge.to.nodeId).push(edge.from.nodeId);
  }
  for (const node of nodes) {
    const visit = (id, seen = new Set()) => {
      if (seen.has(id)) return;
      seen.add(id);
      for (const sourceId of upstream.get(id) || []) {
        if (runnableIds.has(sourceId)) {
          if (!dependencies.get(node.id).includes(sourceId)) dependencies.get(node.id).push(sourceId);
        } else if (batchIds.has(sourceId)) visit(sourceId, seen);
      }
    };
    visit(node.id);
  }
  return dependencies;
}

export function nodeRunPriority(node) {
  if (node?.type === "mograph") return 4;
  if (node?.type === "keyer") return 4;
  if (node?.type === "audioModel") return 1;
  if (node?.type === "text" || node?.type === "textAgent") return 0;
  if (node?.type === "skillDirector") return 0;
  if (node?.type === "imageModel" || node?.type === "explore") return 2;
  if (node?.type === "autoAspect") return 2;
  if (node?.type === "coverage") return 2;
  if (node?.type === "storyboard") return 2;
  if (node?.type === "model3d") return 3;
  if (node?.type === "utility") return 4;
  if (node?.type === "edit") return 4;
  if (node?.type === "assembly") return 4;
  if (node?.type === "videoModel") return 4;
  if (node?.type === "output") return 5;
  return 3;
}

export function runStageLabel(type) {
  if (type === "mograph") return "MoGraph";
  if (type === "keyer") return "keyer";
  if (type === "audioModel") return "audio";
  if (type === "text") return "text model";
  if (type === "textAgent") return "text agent";
  if (type === "skillDirector") return "film director";
  if (type === "explore") return "explore";
  if (type === "imageModel") return "image";
  if (type === "autoAspect") return "auto aspect";
  if (type === "coverage") return "coverage";
  if (type === "storyboard") return "storyboard";
  if (type === "model3d") return "3D";
  if (type === "utility") return "utility";
  if (type === "edit") return "edit";
  if (type === "assembly") return "assembly";
  if (type === "videoModel") return "video";
  if (type === "output") return "output";
  return "selected";
}

export function nodeTitle(node) {
  return node?.data?.title || node?.type || "a dependency";
}

export async function runRunnableNodesByDependencyOrder(
  runnableNodes,
  edges,
  { runNode, onStatus, onNodeSkipped, delayMs = 0, maxConcurrent = 4, providerLimits = {}, resourceKey = () => "other", signal } = {}
) {
  if (typeof runNode !== "function") {
    throw new Error("runRunnableNodesByDependencyOrder requires a runNode callback.");
  }

  const nodeMap = new Map(runnableNodes.map((node) => [node.id, node]));
  const pending = new Set(nodeMap.keys());
  const completed = new Set();
  const failed = new Map();
  const skipped = new Map();
  const dependencies = buildSelectedRunnableDependencies(runnableNodes, edges);
  const scheduler = createWorkScheduler({ maxConcurrent, limits: { localGpu: 1, localMedia: 2, ...providerLimits } });

  while (pending.size) {
    if (signal?.aborted) {
      for (const nodeId of pending) { const message = "Stopped at user request."; skipped.set(nodeId, message); onNodeSkipped?.(nodeId, message); }
      pending.clear(); break;
    }
    const blocked = [...pending].filter((nodeId) =>
      (dependencies.get(nodeId) || []).some((dependencyId) => failed.has(dependencyId) || skipped.has(dependencyId))
    );

    blocked.forEach((nodeId) => {
      const failedDependencyId = (dependencies.get(nodeId) || []).find((dependencyId) => failed.has(dependencyId) || skipped.has(dependencyId));
      const message = `Skipped because ${nodeTitle(nodeMap.get(failedDependencyId))} did not complete.`;
      pending.delete(nodeId);
      skipped.set(nodeId, message);
      onNodeSkipped?.(nodeId, message);
    });

    const ready = [...pending].filter((nodeId) => (dependencies.get(nodeId) || []).every((dependencyId) => completed.has(dependencyId)));

    if (!ready.length) {
      [...pending].forEach((nodeId) => {
        const message = "Skipped because selected node dependencies could not be resolved.";
        pending.delete(nodeId);
        skipped.set(nodeId, message);
        onNodeSkipped?.(nodeId, message);
      });
      break;
    }

    const nextPriority = Math.min(...ready.map((nodeId) => nodeRunPriority(nodeMap.get(nodeId))));
    const batchIds = ready.filter((nodeId) => nodeRunPriority(nodeMap.get(nodeId)) === nextPriority);
    const batchNodes = batchIds.map((nodeId) => nodeMap.get(nodeId));
    const concurrency = scheduler.snapshot().maxConcurrent;
    const stage = `${runStageLabel(batchNodes[0]?.type)} node${batchNodes.length === 1 ? "" : "s"}`;
    onStatus?.(
      batchNodes.length > concurrency
        ? `Queued ${batchNodes.length} ${stage}; running up to ${concurrency} at a time...`
        : `Running ${batchNodes.length} ${stage}...`
    );

    const results = await Promise.all(batchNodes.map((node) => scheduler.run(() => runNode(node), { key: resourceKey(node), signal })
      .catch((error) => ({ status: "error", error }))));
    results.forEach((result, index) => {
      const nodeId = batchIds[index];
      pending.delete(nodeId);

      if (result?.status === "error") {
        failed.set(nodeId, result.error || new Error("Node failed."));
        return;
      }

      completed.add(nodeId);
    });

    await wait(delayMs);
  }

  return {
    completed: completed.size,
    failed: failed.size,
    skipped: skipped.size,
    ...(signal?.aborted ? { cancelled: true } : {})
  };
}

export async function settleSequential(items, run, delayMs = 0) {
  const results = [];

  for (const [index, item] of items.entries()) {
    if (index > 0 && delayMs > 0) await wait(delayMs);

    try {
      results.push({ status: "fulfilled", value: await run(item, index) });
    } catch (reason) {
      results.push({ status: "rejected", reason });
    }
  }

  return results;
}

export function wait(ms) {
  const timer = globalThis.window?.setTimeout || globalThis.setTimeout;
  return new Promise((resolve) => timer(resolve, ms));
}
