import test from "node:test";
import assert from "node:assert/strict";
import { audioModelApi } from "../src/api/newtApi.js";
import { connectedAudioSpeechInputs, resolveAudioSpeakers } from "../src/audioSpeakers.js";
import { runAudioModelGeneration } from "../src/nodeRunners/audioModels.js";

const voices = [{ id: "a", name: "Ada" }, { id: "b", name: "Ben - calm" }];
const items = ["Ada", "Ben", "Ada"].map((title, i) => ({ source: { type: "plainText", data: { title, text: "Line " + (i + 1) } } }));
const speechInputs = connectedAudioSpeechInputs(items, ([item]) => item.source.data.text);

test("wired dialogue uses the existing dialogue runner and keeps ordered, repeated turns", async t => {
  t.mock.method(audioModelApi, "voices", async () => ({ voices }));
  let lines;
  t.mock.method(audioModelApi, "prepareDialogue", async body => {
    lines = body.characterDialogue.lines;
    return { directorDialogueAudio: { url: "/outputs/dialogue.wav" } };
  });
  const result = await runAudioModelGeneration({ node: { id: "audio", data: { audioMode: "dialogue" } }, speechInputs });
  assert.equal(result.url, "/outputs/dialogue.wav");
  assert.deepEqual(lines.map(({ text, voiceId }) => [text, voiceId]), [["Line 1","a"], ["Line 2","b"], ["Line 3","a"]]);
});

test("ambiguous names need an override and a disconnected voice cannot generate", () => {
  const data = { audioMode: "dialogue", speechInputs };
  const catalog = [...voices, { id: "c", name: "ADA" }];
  assert.throws(() => resolveAudioSpeakers(data, catalog), /More than one/);
  assert.deepEqual(resolveAudioSpeakers({ ...data, speakerVoices: { ada: "c" } }, catalog).speakers.map(s => s.voice.id), ["c","b","c"]);
  assert.throws(() => resolveAudioSpeakers({ ...data, speakerVoices: { ada: "missing" } }, voices), /Choose an available/);
});
