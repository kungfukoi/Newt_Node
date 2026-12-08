import { expect, test } from "@playwright/test";
import { openFixture } from "./helpers.mjs";

test("Tripo is selectable in the 3D node and sends its saved text and quality settings", async ({ page }) => {
  const { errors } = await openFixture(page, {
    fixture: { nodes: [{ id: "tripo", type: "model3d", x: 10, y: 10, data: {
      title: "3D", model: "Hunyuan 3D 3.1 Pro", settingsOpen: true
    } }], edges: [], groups: [], viewport: { x: 0, y: 0, scale: 0.8 } },
    settings: { apiKeysFound: true, falKeyConfigured: true, modelProviderPreferences: { model3d: "fal" } }
  });
  await page.route("**/api/health", route => route.fulfill({ json: { ok: true, routes: { tripoH35: true } } }));
  let request;
  await page.route("**/api/node/generate-3d", route => {
    request = route.request().postDataJSON();
    return route.fulfill({ status: 400, json: { error: "Test provider response" } });
  });
  const card = page.locator('[data-node-card-id="tripo"]');
  await expect(card.getByRole("option", { name: "Tripo H3.5" })).toHaveCount(1);
  await card.getByLabel("3D Model", { exact: true }).selectOption("Tripo H3.5");
  const run = card.getByRole("button", { name: "Run 3D" });
  await expect(run).toBeDisabled();
  await card.getByLabel("Tripo prompt").fill("A ceramic fox sculpture");
  await card.getByLabel("Tripo geometry quality").selectOption("detailed");
  await card.getByLabel("Tripo texture quality").selectOption("extreme");
  await card.getByLabel("Face limit").fill("3000000");
  await run.click();
  await expect.poll(() => request?.model).toBe("Tripo H3.5");
  expect(request).toMatchObject({
    prompt: "A ceramic fox sculpture", imageViewUrls: {}, faceCount: 3000000,
    geometryQuality: "detailed", textureQuality: "extreme", generateType: "Normal"
  });
  await expect(card.getByText("Test provider response", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Nodes", exact: true }).click();
  await expect(card.getByLabel("3D Model", { exact: true })).toHaveValue("Tripo H3.5");
  await expect(card.getByLabel("Tripo geometry quality")).toHaveValue("detailed");
  await expect(card.getByLabel("Face limit")).toHaveValue("3000000");
  expect(errors).toEqual([]);
});
