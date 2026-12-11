import { test, expect } from "@playwright/test";
import { openFixture } from "./helpers.mjs";

const connect = (from, to, port = "promptIn") => ({ id: from + "-" + to, from: { nodeId: from, port: "promptOut" }, to: { nodeId: to, port } });
const viewport = { x: 25, y: 80, scale: .8 };

test("Text Agent revises the pinned image using the original take prompt", async ({ page }) => {
  const first = { url: "/outputs/e2e/one.png", type: "image", prompt: "Front view, morning light." };
  const second = { url: "/outputs/e2e/two.png", type: "image", prompt: "Rear view, moonlight." };
  const { errors } = await openFixture(page, { fixture: { nodes: [
    { id: "agent", type: "textAgent", x: 20, y: 20, data: { resultText: "Some other branch." } },
    { id: "render", type: "imageModel", x: 650, y: 20, data: { title: "Portrait", resultItems: [first, second], resultUrl: second.url, selectedResultIndex: 1 } }
  ], edges: [connect("agent", "render")], groups: [], viewport } });
  const calls = [];
  await page.route("**/api/node/process-text", route => {
    calls.push(route.request().postDataJSON());
    return route.fulfill({ json: { text: "Front view, warmer morning light.", model: "fixture" } });
  });
  const agent = page.locator('[data-node-card-id="agent"]');
  await agent.getByLabel("Review image take").selectOption(first.url);
  await agent.getByLabel("Message Text Agent", { exact: true }).fill("Make it warmer.");
  await agent.getByRole("button", { name: "Send message", exact: true }).click();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0].messages.at(-1).text).toBe(first.prompt);
  expect(calls[0].imageInputs.map(item => item.url)).toEqual([first.url]);
  await expect(agent.getByLabel("Text Agent response", { exact: true })).toHaveValue("Front view, warmer morning light.");
  expect(errors).toEqual([]);
});

test("Audio Model accepts separate Text nodes and sends the selected voices in wire order", async ({ page }) => {
  const { errors } = await openFixture(page, { fixture: { nodes: [
    { id: "first", type: "plainText", x: 20, y: 20, data: { title: "Ada", text: "Ready?" } },
    { id: "second", type: "plainText", x: 20, y: 350, data: { title: "Ben", text: "Ready." } },
    { id: "audio", type: "audioModel", x: 530, y: 20, data: { audioMode: "dialogue", settingsOpen: true } }
  ], edges: [connect("first","audio"), connect("second","audio")], groups: [], viewport } });
  const voices = [{ id: "v1", name: "Ada", group: "Default" }, { id: "v2", name: "Ben", group: "Default" }, { id: "v3", name: "Other", group: "Default" }];
  await page.route("**/api/elevenlabs/voices*", route => route.fulfill({ json: { voices } }));
  await page.evaluate(() => window.dispatchEvent(new Event("newtnode:model-provider-settings-updated")));
  const calls = [];
  await page.route("**/api/node/prepare-character-dialogue", route => {
    calls.push(route.request().postDataJSON());
    return route.fulfill({ json: { directorDialogueAudio: { url: "/outputs/e2e/dialogue.wav" } } });
  });
  const audio = page.locator('[data-node-card-id="audio"]');
  await audio.getByLabel("Voice for Ben").selectOption("v3");
  await audio.getByRole("button", { name: /^Run Audio/ }).click();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0].characterDialogue.lines.map(line => [line.text, line.voiceId])).toEqual([["Ready?", "v1"], ["Ready.", "v3"]]);
  expect(errors).toEqual([]);
});
