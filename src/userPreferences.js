import { defaultOpenAiTextModel } from "./textModelDefaults.js";
import { normalizeImageEditModel } from "./imageEdit.js";

export const defaultUserPreferences = Object.freeze({
  imageEditorModel: normalizeImageEditModel(),
  directorProcessingModel: "astra",
  textAgentModel: "astra"
});

export const directorProcessingModelOptions = Object.freeze([
  Object.freeze({ value: "astra", label: "GPT-6.2 Astra", model: defaultOpenAiTextModel }),
  Object.freeze({ value: "astra-6", label: "GPT-6 Astra", model: "gpt-6-astra" }),
  Object.freeze({ value: "sol", label: "GPT-5.6 Sol", model: "gpt-5.6-sol" })
]);

export const textAgentModelOptions = directorProcessingModelOptions;

export function normalizeUserPreferences(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    imageEditorModel: normalizeImageEditModel(source.imageEditorModel),
    directorProcessingModel: normalizeDirectorProcessingModel(source.directorProcessingModel),
    textAgentModel: normalizeTextAgentModel(source.textAgentModel)
  };
}

export function normalizeTextAgentModel(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return textAgentModelOptions.some((option) => option.value === normalized)
    ? normalized
    : defaultUserPreferences.textAgentModel;
}

export function textAgentModelIds(value) {
  return directorProcessingModelIds(normalizeTextAgentModel(value));
}

export function normalizeDirectorProcessingModel(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return directorProcessingModelOptions.some((option) => option.value === normalized)
    ? normalized
    : defaultUserPreferences.directorProcessingModel;
}

export function directorProcessingModelIds(value) {
  const preference = normalizeDirectorProcessingModel(value);
  const openAiModel = directorProcessingModelOptions.find(option => option.value === preference).model;
  return {
    preference,
    openAiModel,
    falModel: `openai/${openAiModel}`
  };
}
