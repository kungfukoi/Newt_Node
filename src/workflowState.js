import { coverageJobState } from "./cameraCoverage.js";
import { remapDirectorDialogueData } from "./characterDialogue.js";
import { remapPreviewSources } from "./previewSelection.js";

export function cloneGraphState(state, copyNode = cloneNode) {
  return {
    nodes: (state.nodes || []).map(copyNode),
    edges: (state.edges || []).map(cloneEdge),
    groups: (state.groups || []).map(cloneGroup),
    viewport: { ...(state.viewport || { x: 0, y: 0, scale: 1 }) },
    selectedNodeIds: [...(state.selectedNodeIds || [])],
    selectedEdgeId: state.selectedEdgeId || null
  };
}

// History can span many tabs and up to 40 edits per tab. Store unchanged node
// versions once, and materialize their historical data only when undo needs it.
export function createHistoryNodeSnapshotter() {
  const versions = new WeakMap();
  return node => {
    let snapshot = versions.get(node);
    if (!snapshot) {
      const raw = JSON.stringify(persistedNodeData(node));
      snapshot = { ...node, get data() { return JSON.parse(raw); } };
      versions.set(node, snapshot);
    }
    return snapshot;
  };
}

export function restoreGraphHistorySnapshot(snapshot, currentState, { nodeDataIds = [], restoreStructure = true } = {}) {
  const restored = cloneGraphState(snapshot || {});
  const current = currentState || {};
  const currentNodesById = new Map((current.nodes || []).map((node) => [node.id, node]));
  const restoredNodeDataIds = new Set(nodeDataIds);

  if (!restoreStructure) {
    const snapshotNodesById = new Map(restored.nodes.map((node) => [node.id, node]));
    return {
      nodes: (current.nodes || []).map((node) => {
        const snapshotNode = snapshotNodesById.get(node.id);
        return snapshotNode && restoredNodeDataIds.has(node.id)
          ? { ...node, data: snapshotNode.data }
          : node;
      }),
      edges: current.edges || [],
      groups: current.groups || [],
      viewport: { ...(current.viewport || restored.viewport) },
      selectedNodeIds: [...(current.selectedNodeIds || [])],
      selectedEdgeId: current.selectedEdgeId || null
    };
  }

  return {
    ...restored,
    nodes: restored.nodes.map((node) => {
      const currentNode = currentNodesById.get(node.id);
      if (!currentNode || restoredNodeDataIds.has(node.id)) return node;
      return { ...node, data: currentNode.data };
    }),
    // Canvas navigation is view state, not an undoable workflow edit.
    viewport: { ...(current.viewport || restored.viewport) }
  };
}

export function createWorkflowFingerprint() {
  function serializeList(prepare) {
    const itemCache = new WeakMap();
    let previousItems = [];
    let previousJson = "";
    return (items = []) => {
      if (items.length === previousItems.length && items.every((item, index) => item === previousItems[index])) {
        return previousJson;
      }
      const json = items.map((item) => {
        if (!itemCache.has(item)) itemCache.set(item, JSON.stringify(prepare(item)));
        return itemCache.get(item);
      }).join(",");
      previousItems = [...items];
      previousJson = json;
      return json;
    };
  }
  const serializeNodes = serializeList((node) => ({ ...node, data: persistedNodeData(node) }));
  const serializeEdges = serializeList(cloneEdge);
  const serializeGroups = serializeList(cloneGroup);
  return (state = {}) => {
    const nodes = serializeNodes(state.nodes || undefined);
    const edges = serializeEdges(state.edges || undefined);
    const groups = serializeGroups(state.groups || undefined);
    const projectName = JSON.stringify(String(state.projectName || "Untitled node project").trim() || "Untitled node project");
    const projectPackagePath = JSON.stringify(state.projectPackagePath || "");
    // Exact JSON equality, not a lossy hash; immutable graph objects reuse their serialization.
    return `{"nodes":[${nodes}],"edges":[${edges}],"groups":[${groups}],"canvases":${JSON.stringify((state.canvases || []).map(({id,name})=>({id,name})))},"projectName":${projectName},"projectPackagePath":${projectPackagePath}}`;
  };
}

export const workflowStateFingerprint = createWorkflowFingerprint();

function persistedNodeData(node) {
  const { remoteVideoAttention, ...data } = node?.data || {};
  if (node?.type === "assembly") return { ...data, assemblyFrameUrl: "", assemblyFrameTime: 0 };
  if (node?.type === "skillDirector") {
    return {
      ...data,
      skillDirectorAction: "",
      skillDirectorQueuedAction: "",
      skillDirectorQueueId: ""
    };
  }
  return data;
}

export function cloneNode(node) {
  return {
    ...node,
    data: JSON.parse(JSON.stringify(persistedNodeData(node)))
  };
}

export function createNodeId(type, suffix = "") {
  const randomPart = Math.random().toString(36).slice(2, 8);
  return [type, Date.now(), suffix, randomPart].filter(Boolean).join("-");
}

export function resetCopiedNodeRuntime(data = {}) {
  if (data.outputSettings) data = { ...data, outputSettings: { ...data.outputSettings, autoExport:false }, outputJob:null, outputReceipts:[] };
  if (data.vectorJob) data = { ...data, vectorJob:null, status:data.resultUrl ? "complete":"ready", error:"" };
  if (data.coverageJob || data.coverageEnhancing || data.coverageShotJobs?.length) data = { ...data, coverageJob: null, coverageEnhancing: null, coverageShotJobs: [], status: data.resultUrl ? "complete" : "ready", error: "" };
  if (data.batchRunActive || data.batchFailedEntries?.length) data = { ...data, batchRunActive: false, batchProgress: "", batchFailedEntries: [], batchRetryEntry: null };
  if (data.seedanceFinishing) return { ...data, seedanceFinishing: "", status: data.resultUrl ? "complete" : "ready", error: "", remoteVideoRunIds: [] };
  if (data.storyboardRevisionActive) return clearStaleRunningState({ type: "storyboard", data }).data;
  if (Array.isArray(data.exploreQueue)) return clearStaleRunningState({ type: "explore", data }).data;
  if (!["running", "uploading"].includes(data.status)) return data;

  return {
    ...data,
    status: "ready",
    error: "",
    resultUrl: "",
    resultItems: [],
    selectedResultIndex: 0,
    resultText: ""
  };
}

export function sameStringList(first = [], second = []) {
  if (first.length !== second.length) return false;
  return first.every((value, index) => value === second[index]);
}

export function sameEdgeList(first = [], second = []) {
  if (first.length !== second.length) return false;
  return first.every((edge, index) => {
    const nextEdge = second[index];
    return (
      edge.id === nextEdge?.id &&
      edge.from?.nodeId === nextEdge.from?.nodeId &&
      edge.from?.port === nextEdge.from?.port &&
      edge.to?.nodeId === nextEdge.to?.nodeId &&
      edge.to?.port === nextEdge.to?.port &&
      edge.color === nextEdge.color
    );
  });
}

export function dedupeEdges(edges) {
  const seen = new Set();
  return edges.filter((edge) => {
    const key = `${edge.from.nodeId}:${edge.from.port}->${edge.to.nodeId}:${edge.to.port}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function clearStaleRunningState(node) {
  if (node.type === "cameraCoverage" || node.data?.coverageJob || node.data?.coverageShotJobs?.length || node.data?.coverageEnhancing) return { ...node, data: { ...node.data, ...coverageJobState(node.data, true), coverageEnhancing: null, ...(node.data.coverageEnhancing ? { error: "Refinement interrupted. Check History before running again." } : {}) } };
  if (node.data?.batchRunActive) return { ...node, data: { ...node.data, batchRunActive: false, batchProgress: "", batchRetryEntry: null,
    status: "error", error: "Batch interrupted. Completed results were kept; check History and provider jobs before running again." } };
  if (node.data?.seedanceFinishing) node = { ...node, data: { ...node.data, seedanceFinishing: "" } };
  if (node.data?.characterVoiceBusy) node = { ...node, data: { ...node.data, characterVoiceBusy: false, characterVoiceError: "Speech preparation was interrupted. Check History before generating again." } };
  if (node.type === "storyboard" && node.data?.status === "reviewing-sequence") return { ...node, data: { ...node.data, status: "error", error: "Sequence review interrupted. Check History before submitting again." } };
  if (node.type === "storyboard" && node.data?.storyboardRevisionActive) return { ...node, data: { ...node.data, storyboardRevisionActive: false, status: "error", error: "Storyboard revision interrupted. Existing panels were preserved; check History before submitting again.", storyboardFrames: (node.data.storyboardFrames || []).map(frame => ["running", "queued", "reviewing"].includes(frame.status) ? { ...frame, status: "error", error: "Revision interrupted; check History before retrying." } : frame) } };
  if (node.type === "explore") {
    return { ...node, data: { ...node.data, exploreAction: "", exploreStopRequested: false,
      status: node.data?.status === "running" ? "paused" : node.data?.status,
      exploreQueue: (node.data?.exploreQueue || []).map(item => item.status === "running"
        ? { ...item, status: "uncertain", error: "Request interrupted. Check History and the provider before regenerating." } : item) } };
  }
  if (node.data?.status !== "running") return node;

  return {
    ...node,
    data: {
      ...node.data,
      status: node.data.resultUrl ? "complete" : "ready"
    }
  };
}

export function remapImportedGraph(graph = {}, offset = {}, stamp = Date.now()) {
  const idMap = new Map();
  const safeOffset = {
    x: Number(offset.x) || 0,
    y: Number(offset.y) || 0
  };
  const nodes = graph.nodes || [];
  const edges = graph.edges || [];
  const groups = graph.groups || [];

  nodes.forEach((node, index) => {
    idMap.set(node.id, createNodeId(node.type, `import-${stamp}-${index}`));
  });
  const remappedNodes = nodes.map((node) => {
    const nextId = idMap.get(node.id);
    const clonedNode = cloneNode(node);
    const bindings = clonedNode.data?.nodeReferenceBindings || {};
    const remappedBindings = Object.fromEntries(
      Object.entries(bindings).map(([name, nodeId]) => [name, idMap.get(nodeId) || nodeId])
    );
    return {
      ...clonedNode,
      id: nextId,
      x: Math.round(node.x + safeOffset.x),
      y: Math.round(node.y + safeOffset.y),
      data: {
        ...remapPreviewSources(remapDirectorDialogueData(["cameraCoverage", "vector"].includes(node.type) ? resetCopiedNodeRuntime(clonedNode.data || {}) : clonedNode.data || {}, idMap), idMap),
        ...(Object.keys(remappedBindings).length ? { nodeReferenceBindings: remappedBindings } : {})
      }
    };
  });

  const remappedEdges = edges
    .filter((edge) => idMap.has(edge.from.nodeId) && idMap.has(edge.to.nodeId))
    .map((edge, index) => ({
      ...cloneEdge(edge),
      id: `edge-import-${stamp}-${index}`,
      from: {
        ...edge.from,
        nodeId: idMap.get(edge.from.nodeId)
      },
      to: {
        ...edge.to,
        nodeId: idMap.get(edge.to.nodeId)
      }
    }));

  const remappedGroups = groups.map((group, index) => ({
    ...cloneGroup(group),
    id: `group-import-${stamp}-${index}`,
    x: Math.round(group.x + safeOffset.x),
    y: Math.round(group.y + safeOffset.y),
    nodeIds: (group.nodeIds || []).map((nodeId) => idMap.get(nodeId)).filter(Boolean)
  }));

  return {
    nodes: remappedNodes,
    edges: remappedEdges,
    groups: remappedGroups
  };
}

export function cloneEdge(edge) {
  return {
    ...edge,
    from: { ...edge.from },
    to: { ...edge.to }
  };
}

export function cloneGroup(group) {
  return {
    ...group,
    nodeIds: [...(group.nodeIds || [])]
  };
}
