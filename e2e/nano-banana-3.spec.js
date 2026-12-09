import { test, expect } from "@playwright/test";
import { openFixture, selectSourceDraft } from "./helpers.mjs";

const model = "Nano Banana 3";
const providerSettings = { falKeyConfigured: true, googleApiKeyConfigured: true, kreaApiKeyConfigured: true, modelProviderPreferences: { imageGeneration: "krea" } };

for (const type of ["imageModel", "character", "coverage", "autoAspect", "storyboard", "explore"]) {
  test(`Nano Banana 3 stays selected in ${type}`, async ({ page }) => {
    const { errors } = await openFixture(page, {
      fixture: { nodes: [{ id: "new-model", type, x: 20, y: 20, data: {
        title: "New model", model, characterSheetModel: model, resolution: "4K", settingsOpen: true, advancedOpen: true
      } }], edges: [], groups: [], viewport: { x: 20, y: 20, scale: 0.8 } },
      settings: providerSettings
    });
    if (type === "storyboard") await page.getByRole("tab", { name: "Advanced", exact: true }).click();
    const picker = page.locator('[data-node-card-id="new-model"] select').filter({ has: page.locator('option[value="Nano Banana 3"]') }).first();
    await expect(picker).toHaveValue(model);
    await expect(picker.locator('option[value="Nano Banana 3"]')).toBeEnabled();
    await page.reload();
    await page.getByRole("button", { name: "Nodes", exact: true }).click();
    if (type === "storyboard") await page.getByRole("tab", { name: "Advanced", exact: true }).click();
    await expect(picker).toHaveValue(model);
    expect(errors).toEqual([]);
  });
}

for (const provider of ["google", "krea"]) {
  test(`Nano Banana 3 edits through the selected ${provider} provider even with Fal configured`, async ({ page }) => {
    const { errors } = await openFixture(page, {
      fixture: { nodes: [{ id: "edit-source", type: "image", x: 30, y: 30, data: {
        title: "Edit source", resultUrl: "/outputs/e2e/landscape.png", fileName: "landscape.png", status: "complete"
      } }], edges: [], groups: [], viewport: { x: 20, y: 20, scale: 0.8 } },
      settings: { ...providerSettings, modelProviderPreferences: { imageGeneration: provider }, userPreferences: { imageEditorModel: model } }
    });
    await page.route("**/api/health", route => route.fulfill({ json: { ok: true, routes: { nanoBanana3: true } } }));
    let payload;
    await page.route("**/api/node/edit-image", async route => {
      const request = route.request();
      payload = await new Response(request.postDataBuffer(), { headers: { "content-type": request.headers()["content-type"] } }).formData();
      await route.fulfill({ json: { item: { url: "/outputs/e2e/edited.png", fileName: "edited.png", type: "image", provider, width: 640, height: 360 } } });
    });
    await page.locator('[data-node-card-id="edit-source"] img').first().dblclick();
    await page.getByRole("button", { name: `Draw and edit with ${model}`, exact: true }).click();
    await selectSourceDraft(page);
    const editor = page.getByRole("dialog", { name: "Image Edit", exact: true });
    await expect(editor.getByRole("combobox", { name: "Image Editor Model", exact: true })).toHaveValue(model);
    await editor.getByLabel("Edit prompt").fill("Make the sky blue");
    await editor.getByLabel("Edit resolution").selectOption("4K");
    await editor.getByRole("button", { name: "Generate Edit", exact: true }).click();
    await expect.poll(() => payload?.get("model")).toBe(model);
    expect(payload.get("provider")).toBe(provider);
    await expect(editor.getByRole("button", { name: "Add Image to Canvas", exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  });
}


test("Nano Banana 3 separates layers through Krea and opens an editable stack", async ({ page }) => {
  const { errors } = await openFixture(page, {
    fixture: { nodes: [{ id: "layer-source", type: "image", x: 30, y: 30, data: {
      title: "Layer source", resultUrl: "/outputs/e2e/landscape.png", fileName: "landscape.png", status: "complete"
    } }], edges: [], groups: [], viewport: { x: 20, y: 20, scale: 0.8 } },
    settings: { ...providerSettings, userPreferences: { imageEditorModel: model } }
  });
  await page.route("**/api/health", route => route.fulfill({ json: { ok: true, routes: { nanoBanana3: true, nanoBanana3Layers: true } } }));
  const names = ["Background", "Layer 1", "Layer 2"];
  await page.route(/\/outputs\/e2e\/nano-layer-[0-2]\.png$/, route => route.fulfill({ path: "e2e/.generated/landscape.png", contentType: "image/png" }));
  let payload;
  await page.route("**/api/node/edit-image", async route => {
    const request = route.request();
    payload = await new Response(request.postDataBuffer(), { headers: { "content-type": request.headers()["content-type"] } }).formData();
    const items = names.map((label, index) => ({ label, fileName: "nano-layer-" + index + ".png", url: "/outputs/e2e/nano-layer-" + index + ".png",
      type: "image", modelName: model, mimeType: "image/png", provider: "Krea", layer: { index }, width: 640, height: 360 }));
    await route.fulfill({ json: { items } });
  });
  await page.locator('[data-node-card-id="layer-source"] img').first().dblclick();
  await page.getByRole("button", { name: "Draw and edit with Nano Banana 3", exact: true }).click();
  await selectSourceDraft(page);
  const editor = page.getByRole("dialog", { name: "Image Edit", exact: true });
  await editor.getByRole("group", { name: "Edit method" }).getByRole("button", { name: "Separate layers", exact: true }).click();
  await editor.getByLabel("Requested layers").selectOption("3");
  await editor.getByLabel("Layer resolution").selectOption("1K");
  await editor.getByRole("button", { name: "Separate Layers", exact: true }).click();
  await expect.poll(() => payload?.get("provider")).toBe("krea");
  assertLayerForm(payload, model);
  const layers = editor.getByLabel("Layer stack", { exact: true });
  await expect(layers.locator("img")).toHaveCount(3);
  for (const name of names) await expect(layers.getByText(name, { exact: true }).first()).toBeVisible();
  const exportPsd = page.waitForEvent("download");
  await editor.locator("header").getByRole("button", { name: "Export PSD" }).click();
  expect((await exportPsd).suggestedFilename()).toBe("nano-banana-3-layers.psd");
  expect(errors).toEqual([]);
});

function assertLayerForm(payload, model) {
  expect(payload.get("model")).toBe(model);
  expect(payload.get("mode")).toBe("layers");
  expect(payload.get("resolution")).toBe("1K");
  expect(payload.get("numLayers")).toBe("3");
  expect(payload.has("textRecognition")).toBe(false);
}
