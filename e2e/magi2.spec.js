import { test, expect } from "@playwright/test";
import { openFixture } from "./helpers.mjs";

test("MAGI-2 video node exposes Atlas settings and runs with saved values", async ({ page }) => {
  const videoNode = { id: "magi", type: "videoModel", x: 10, y: 0, data: {
    title: "Video", model: "MAGI-2", prompt: "A pendulum swings.", duration: "5 seconds",
    resolution: "1080p", aspectRatio: "16:9", generateAudio: true, settingsOpen: true
  } };
  const { errors } = await openFixture(page, {
    fixture: { nodes: [videoNode], edges: [], groups: [], viewport: { x: 0, y: 0, scale: 0.8 } },
    settings: { apiKeysFound: true, atlasApiKeyConfigured: true, modelProviderPreferences: { veo: "atlas" } }
  });
  await page.route("**/api/health", route => route.fulfill({ json: { ok: true, routes: { magi2: true } } }));
  let request;
  await page.route("**/api/node/generate-video", route => {
    request = route.request().postDataJSON();
    return route.fulfill({ json: { endpoint: "sand-ai/magi-2/text-to-video", provider: "Atlas Cloud", cost: { amountUsd: 0.8 }, video: { localUrl: "/outputs/e2e/magi.mp4" } } });
  });
  const card = page.locator('[data-node-card-id="magi"]');
  await expect(card.getByText("Atlas Cloud · text to video · native audio", { exact: true })).toBeVisible();
  await card.getByLabel("MAGI-2 duration").selectOption("10 seconds");
  await card.getByLabel("MAGI-2 aspect ratio").selectOption("9:16");
  await card.getByRole("button", { name: "Keep generated audio" }).click();
  await card.locator(".run-node-button").first().click();
  await expect.poll(() => request?.model).toBe("MAGI-2");
  expect(request).toMatchObject({ duration: "10 seconds", resolution: "1080p", aspectRatio: "9:16", generateAudio: false });
  await expect(card.locator('video')).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Nodes", exact: true }).click();
  await expect(card.getByLabel("MAGI-2 duration")).toHaveValue("10 seconds");
  expect(errors).toEqual([]);
});
