export const textAgentHistoryLimit = 80;
export const textAgentRequestMessageLimit = 40;

export function textAgentInstructions() {
  return "You are NewtNode's Text Agent, an image and video prompt editor. By default, turn every user input into a descriptive prompt ready for image or video generation; the user does not need to say 'write a prompt'. When a current prompt exists, treat subsequent user input as an instruction to modify that prompt, even if it does not say 'edit' or 'update'. Use the saved conversation to retain earlier decisions and constraints. The current prompt is the authoritative editing baseline, including manual edits. Preserve all existing subjects, scene details, style, composition, camera, motion, timing, and constraints unless the user asks to change or remove them. Apply the requested changes and return the entire complete revised prompt, never only the changed fragment or a summary. Start a different prompt only when the user explicitly requests a new prompt or a fresh start. Use connected text, style, image, and video context when relevant. Include motion and temporal detail when video is requested or implied. Return only the final prompt text, without explanations, introductions, markdown fences, or conversational replies.";
}

export function textAgentMessagesForPrompt(data = {}, messages = data.agentMessages) {
  const normalized = normalizeTextAgentMessages(messages);
  const currentPrompt = String(data.resultText || "").trim();
  return currentPrompt ? replaceLatestTextAgentAssistantMessage(normalized, currentPrompt) : normalized;
}

export function buildTextAgentPrompt({ messages = [], text = "", context = [] } = {}) {
  const normalized = normalizeTextAgentMessages(messages);
  const currentPrompt = normalized.findLast((message) => message.role === "assistant")?.text || "";
  const conversation = normalized
    .map((message) => `${message.role === "assistant" ? "Assistant" : "User"}:\n${message.text}`)
    .join("\n\n");
  return [
    textAgentInstructions(),
    conversation ? `Conversation history:\n${conversation}` : "",
    ...context,
    currentPrompt ? `Current prompt (authoritative editing baseline):\n${currentPrompt}` : "",
    `Current user instruction:\n${text}`,
    currentPrompt
      ? "Apply this instruction to the current prompt. Return the complete revised prompt, preserving all details not changed by the instruction."
      : "Return the complete descriptive image or video generation prompt."
  ].filter(Boolean).join("\n\n");
}

export function normalizeTextAgentMessages(messages = [], limit = textAgentHistoryLimit) {
  if (!Array.isArray(messages)) return [];
  const normalized = messages
    .map((message, index) => {
      const role = message?.role === "assistant" ? "assistant" : message?.role === "user" ? "user" : "";
      const text = String(message?.text ?? message?.content ?? "").trim();
      if (!role || !text) return null;
      return {
        ...(typeof message.reviewTake?.url === "string" ? { reviewTake: {
          url: message.reviewTake.url, label: String(message.reviewTake.label || ""), prompt: String(message.reviewTake.prompt || "")
        } } : {}),
        id: String(message?.id || `agent-message-${index}`),
        role,
        text,
        createdAt: String(message?.createdAt || "")
      };
    })
    .filter(Boolean);
  return normalized.slice(-Math.max(1, Number(limit) || textAgentHistoryLimit));
}

export function createTextAgentMessage(role, text, options = {}) {
  const normalizedRole = role === "assistant" ? "assistant" : "user";
  const value = String(text || "").trim();
  if (!value) return null;
  return {
    id: String(options.id || createMessageId()),
    role: normalizedRole,
    text: value,
    createdAt: String(options.createdAt || new Date().toISOString())
  };
}

export function appendTextAgentMessage(messages, message) {
  if (!message) return normalizeTextAgentMessages(messages);
  return normalizeTextAgentMessages([...normalizeTextAgentMessages(messages), message]);
}

export function replaceLatestTextAgentAssistantMessage(messages, text) {
  const normalized = normalizeTextAgentMessages(messages);
  const value = String(text || "").trim();
  let assistantIndex = -1;
  for (let index = normalized.length - 1; index >= 0; index -= 1) {
    if (normalized[index].role === "assistant") {
      assistantIndex = index;
      break;
    }
  }

  if (assistantIndex < 0) {
    return value ? appendTextAgentMessage(normalized, createTextAgentMessage("assistant", value)) : normalized;
  }
  if (!value) return normalized.filter((_message, index) => index !== assistantIndex);
  return normalized.map((message, index) => index === assistantIndex ? { ...message, text: value } : message);
}

export function textAgentRequestMessages(messages = []) {
  return normalizeTextAgentMessages(messages, textAgentRequestMessageLimit).map(({ role, text }) => ({ role, text }));
}

export function textAgentReferenceText(data = {}, pendingMessage = "") {
  return [
    ...normalizeTextAgentMessages(data.agentMessages).filter((message) => message.role === "user").map((message) => message.text),
    String(pendingMessage || data.agentDraft || "")
  ]
    .filter(Boolean)
    .join("\n");
}

function createMessageId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `agent-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function textAgentSplitRatio(data = {}) {
  const stored = Number(data.agentSplitRatio);
  if (data.agentSplitRatio != null && Number.isFinite(stored)) return Math.min(.9, Math.max(.1, stored));
  const response = Number(data.textareaHeights?.["0:Text Agent response"]);
  const prompt = Number(data.textareaHeights?.["1:Message Text Agent"]);
  return data.textareaResizeMode && response > 0 && prompt > 0 ? Math.min(.9, Math.max(.1, response / (response + prompt))) : 2 / 3;
}
