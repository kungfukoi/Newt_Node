import { nodeApi } from "../api/newtApi.js";
import { workflowContextPayload } from "../workflowContext.js";
import { runTrackedGeneration } from "../generationProgressStore.js";
import { textAgentMessagesForPrompt, textAgentRequestMessages } from "../textAgent.js";
import { remoteVideoScope } from "../remoteVideoJobs.js";
import { textAgentGenerationContext } from "../textAgentGenerationContext.js";

export async function runTextNodeProcessing({
  node,
  incoming,
  workflowContext,
  sourceLabel,
  promptPiecesForSource,
  storyboardOutputItem,
  text,
  nodeReferences = {},
  generationGroupId = "",
  mode = "process",
  messages = [],
  graphNodes = [],
  reviewTake = null,
  graphEdges = []
}) {
  const agentMode = mode === "agent";
  const startingReview = reviewTake && node.data.agentLastReviewUrl !== reviewTake.url;
  let history = messages;
  if (reviewTake && !startingReview) {
    const lastDifferent = messages.findLastIndex(message => message.role === "user" && message.reviewTake?.url !== reviewTake.url);
    history = messages.slice(messages.findIndex((message, index) => index > lastDifferent && message.reviewTake?.url === reviewTake.url));
  }
  const conversation = startingReview ? textAgentMessagesForPrompt({ resultText: reviewTake.prompt }, [])
    : textAgentMessagesForPrompt(node.data, history);
  const generationContext = agentMode ? textAgentGenerationContext(node.id, graphNodes, graphEdges, reviewTake) : {};
  const { response, data } = await runTrackedGeneration({
    scope: remoteVideoScope(workflowContext),
    nodeId: node.id,
    nodeTitle: node.data.title,
    kind: "text",
    label: agentMode ? "Text Agent" : "Text Model",
    groupId: generationGroupId,
    batchIndex: 1,
    batchTotal: 1
  }, (progress) => nodeApi.processText({
    mode: agentMode ? "agent" : "process",
    messages: agentMode ? textAgentRequestMessages(conversation) : [],
    text: text ?? node.data.text,
    textInputs: [
      ...(generationContext.textInputs || []),
      ...normalizedReferenceInputs(nodeReferences.textInputs),
      ...connectedTextInputItems(incoming.textIn, sourceLabel),
      ...connectedStyleInputItems(incoming.styleIn, sourceLabel, promptPiecesForSource)
    ],
    imageInputs: [
      ...connectedMediaInputItems(incoming.imageIn, "image", sourceLabel, storyboardOutputItem),
      ...normalizedReferenceInputs(nodeReferences.imageInputs),
      ...(generationContext.imageInputs || [])
    ],
    videoInputs: [
      ...connectedMediaInputItems(incoming.videoIn, "video", sourceLabel),
      ...normalizedReferenceInputs(nodeReferences.videoInputs),
      ...(generationContext.videoInputs || [])
    ],
    ...workflowContextPayload(workflowContext),
    nodeId: node.id,
    nodeTitle: node.data.title,
    ...progress
  }));
  if (!response.ok) throw new Error(data.error || "Text processing failed.");

  return {
    text: data.text || "",
    model: data.model || ""
  };
}

function normalizedReferenceInputs(items = []) {
  return Array.isArray(items) ? items.filter((item) => item && (item.text || item.url)) : [];
}

function connectedTextInputItems(items = [], sourceLabel) {
  return items
    .map(({ source }) => ({
      label: sourceLabel(source),
      text: ["plainText", "text", "textAgent"].includes(source.type) ? source.data.resultText || source.data.text || source.data.agentDraft : source.data.resultText || source.data.prompt || source.data.title
    }))
    .filter((item) => item.text);
}

function connectedStyleInputItems(items = [], sourceLabel, promptPiecesForSource) {
  return items
    .map(({ source }) => ({
      label: `Style: ${sourceLabel(source)}`,
      text: promptPiecesForSource(source).join("\n\n")
    }))
    .filter((item) => item.text);
}

function connectedMediaInputItems(items = [], mediaType, sourceLabel, storyboardOutputItem) {
  return items
    .map(({ source, edge }) => {
      if (mediaType === "image" && source.type === "storyboard") {
        const item = storyboardOutputItem(source, edge);
        if (!item?.url) throw new Error("The connected Storyboard image is not ready. Generate the panel or wait for the board to finish assembling, then retry.");
        return { url: item.url, label: `Storyboard: ${item.label}`, type: "image" };
      }
      if (!source.data.resultUrl) return null;
      return {
        url: source.data.resultUrl,
        label: sourceLabel(source),
        type: mediaType
      };
    })
    .filter(Boolean);
}
