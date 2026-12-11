import { resolveAudioSpeakers } from "../audioSpeakers.js";
import { directorDialoguePackage, validateDirectorDialogue } from "../characterDialogue.js";
import { runTrackedGeneration } from "../generationProgressStore.js";
import { remoteVideoScope } from "../remoteVideoJobs.js";
import { workflowContextPayload } from "../workflowContext.js";
import { audioModelApi } from "../api/newtApi.js";
import { audioModelDefaults, buildAudioRequest, normalizeAudioModelData } from "../audioModel.js";

export async function runAudioModelGeneration({ node, prompt, sourceAudioUrl, workflowContext, index = 0, generationGroupId, batchTotal = 1, incoming = {}, speechInputs = [] }) {
  const useSpeakers = speechInputs.length > 0 && (node.data.audioMode === "dialogue" || (node.data.audioMode === "tts" && speechInputs.some(input => input.name)));
  if (useSpeakers) {
    const { voices } = await audioModelApi.voices(false);
    const resolved = resolveAudioSpeakers({ ...node.data, speechInputs }, voices);
    const lines = resolved.speakers.map((speaker, i) => ({
      id: "text-line-" + (i + 1), speakerName: speaker.name || "Speaker " + (i + 1),
      voiceId: speaker.voice.id, voiceName: speaker.voice.name, text: speaker.text, pauseAfter: .3
    }));
    node = { ...node, data: { ...resolved.data, directorDialogue: lines } };
    prompt = resolved.data.prompt;
  }
  if (node.data.audioMode === "dialogue") {
    const characterDialogue = directorDialoguePackage(node.data, incoming.characterIn || [], node.id);
    validateDirectorDialogue(characterDialogue, { audioOnly: true });
    const result = await runTrackedGeneration({ scope: remoteVideoScope(workflowContext), nodeId: node.id, nodeTitle: node.data.title, kind: "audio", label: "Dialogue generation", groupId: generationGroupId, batchIndex: index + 1, batchTotal }, progress => audioModelApi.prepareDialogue({ ...workflowContextPayload(workflowContext), ...progress, audioMode: "dialogue", characterDialogue, nodeId: node.id, nodeTitle: node.data.title, outputTargetIndex: String(index + 1) }));
    const audio = result.directorDialogueAudio;
    if (!audio?.url) throw new Error("Dialogue generation returned no audio.");
    return { url: audio.url, type: "audio", label: node.data.title || "Dialogue", fileName: audio.fileName, durationSeconds: audio.durationSeconds, warning: audio.clips?.map(clip => clip.historyWarning).filter(Boolean).join(" ") || "" };
  }
  const normalized = normalizeAudioModelData(node.data);
  const data = { ...Object.fromEntries(Object.keys(audioModelDefaults).map((key) => [key, normalized[key]])), prompt, sourceAudioUrl };
  buildAudioRequest(data);
  const result = await runTrackedGeneration({ scope: remoteVideoScope(workflowContext), nodeId: node.id, nodeTitle: node.data.title, kind: "audio", label: "Audio generation", groupId: generationGroupId, batchIndex: index + 1, batchTotal }, progress => audioModelApi.generate({
    ...data, ...workflowContextPayload(workflowContext), ...progress, outputTargetIndex: String(index + 1), nodeId: node.id, nodeTitle: node.data.title, runIndex: index
  }));
  if (!result.audio) throw new Error("ElevenLabs returned no audio.");
  return { url: result.audio, type: "audio", label: `${node.data.title || "Audio"} ${index + 1}`,
    fileName: result.fileName, mimeType: "audio/mpeg", durationSeconds: result.durationSeconds,
    cost: result.cost, createdAt: result.createdAt, warning: result.warning || "" };
}
