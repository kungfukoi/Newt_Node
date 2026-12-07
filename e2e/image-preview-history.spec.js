import { test, expect } from "@playwright/test";
import { openFixture } from "./helpers.mjs";

for (const mode of ["regular", "multiple", "Batch"]) {
  test(`connected Preview follows new images and keeps its gallery for ${mode} generations`, async ({ page }) => {
    const batch = mode === "Batch";
    const previous = ["old-1", "old-2"].map(name => ({ url: `/outputs/e2e/${name}.png`, type: "image" }));
    const nodes = [
      { id: "model", type: "imageModel", x: 390, y: 70, data: { model: "Nano Banana Pro", prompt: "A house on a hill", aspectRatio: "1:1", resolution: "1K", batchCount: mode === "multiple" ? "2" : "1", settingsOpen: false,
        resultItems: previous, resultUrl: previous[0].url, selectedResultIndex: 0 } },
      { id: "other", type: "image", x: 20, y: 540, data: { resultUrl: "/outputs/e2e/other.png" } },
      { id: "preview", type: "preview", x: 790, y: 70, data: { previewSourceId: "model:imageOut" } }
    ];
    const edges = [{ id: "viewer", from: { nodeId: "model", port: "imageOut" }, to: { nodeId: "preview", port: "sourceIn" } }];
    edges.push({ id: "other-view", from: { nodeId: "other", port: "imageOut" }, to: { nodeId: "preview", port: "sourceIn" } });
    if (batch) {
      nodes.push({ id: "batch", type: "batch", x: 20, y: 70, data: { batchMediaType: "image", batchFiles: [1, 2].map(id => ({ id: String(id), url: `/outputs/e2e/ref-${id}.png`, type: "image" })) } });
      edges.push({ id: "input", from: { nodeId: "batch", port: "batchOut" }, to: { nodeId: "model", port: "imagePromptIn" } });
    }
    await page.addInitScript(({ nodes, edges }) => {
      const key = "seedance-node-editor-draft-v1";
      if (!sessionStorage.getItem(key)) sessionStorage.setItem(key, JSON.stringify({ nodes, edges, groups: [], viewport: { x: 20, y: 20, scale: .8 } }));
    }, { nodes, edges });
    await openFixture(page, { count: nodes.length, settings: { falKeyConfigured: true, modelProviderPreferences: { imageGeneration: "fal" } } });
    const preview = page.locator('[data-node-card-id="preview"]');
    const viewer = preview.getByRole("group", { name: "Preview image viewer" }).locator("img");
    const thumbnails = preview.locator(".preview-thumb-select");
    const run = page.locator('[data-node-card-id="model"]').getByRole("button", { name: /^Run/ });
    const modelImage = page.locator('[data-node-card-id="model"] .result-item img');
    const pending = [Promise.withResolvers(), Promise.withResolvers()];
    let calls = 0;
    await page.route("**/api/node/generate-image", async route => {
      const index = ++calls;
      await pending[index - 1].promise;
      await route.fulfill({ json: { images: [{ localUrl: `/outputs/e2e/new-${index}.png`, mimeType: "image/png" }] } });
    });
    try {
      await expect(thumbnails).toHaveCount(2);
      await run.click();
      await expect.poll(() => calls).toBe(batch ? 2 : 1);
      await expect(viewer).toHaveAttribute("data-full-resolution-url", previous[0].url);
      await expect(thumbnails).toHaveCount(2);
      await preview.getByRole("button", { name: "Select preview 2", exact: true }).click();
      await expect(viewer).toHaveAttribute("data-full-resolution-url", previous[1].url);
      await preview.locator("select.connected-field").selectOption("other:imageOut");
      await expect(viewer).toHaveAttribute("data-full-resolution-url", "/outputs/e2e/other.png");
      await preview.getByRole("tab", { name: "Layout" }).click();
      if (batch) {
        pending[1].resolve();
        await expect(viewer).toHaveAttribute("data-full-resolution-url", "/outputs/e2e/new-2.png");
        await expect(modelImage).toHaveAttribute("data-full-resolution-url", "/outputs/e2e/new-2.png");
        await preview.getByRole("button", { name: "Select preview 1", exact: true }).click();
      } else if (mode === "multiple") {
        pending[0].resolve();
        await expect(viewer).toHaveAttribute("data-full-resolution-url", "/outputs/e2e/new-1.png");
        await expect(modelImage).toHaveAttribute("data-full-resolution-url", "/outputs/e2e/new-1.png");
        await preview.getByRole("button", { name: "Select preview 2", exact: true }).click();
        await expect.poll(() => calls).toBe(2);
      }
    } finally {
      pending.forEach(request => request.resolve());
    }
    await expect(run).toBeEnabled();
    const latest = mode === "multiple" ? "/outputs/e2e/new-2.png" : "/outputs/e2e/new-1.png";
    const count = mode === "regular" ? 3 : 4;
    await expect(modelImage).toHaveAttribute("data-full-resolution-url", latest);
    await expect(thumbnails).toHaveCount(count);
    await expect(viewer).toHaveAttribute("data-full-resolution-url", latest);
    await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem("seedance-node-editor-draft-v1")).nodes
      .find(node => node.id === "preview").data.previewResultUrl)).toBe(latest);
    await page.reload();
    await page.getByRole("button", { name: "Nodes", exact: true }).click();
    await expect(modelImage).toHaveAttribute("data-full-resolution-url", latest);
    await expect(thumbnails).toHaveCount(count);
    await expect(viewer).toHaveAttribute("data-full-resolution-url", latest);
    await preview.getByRole("button", { name: "Select preview 2", exact: true }).click();
    await expect(viewer).toHaveAttribute("data-full-resolution-url", previous[1].url);
    await expect(modelImage).toHaveAttribute("data-full-resolution-url", previous[1].url);
  });
}
