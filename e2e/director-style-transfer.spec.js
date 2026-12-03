import { test, expect } from "@playwright/test";
import { openFixture } from "./helpers.mjs";

test("locking StyleTransfer cannot replace it with a cinematic backend response", async ({ page }) => {
  const fixture = {
    projectId: "director-style-lock", projectName: "Style lock", groups: [], viewport: { x: 0, y: 0, scale: 0.8 },
    nodes: [
      { id: "board", type: "transfer", x: 2200, y: 0, data: { title: "Board", locked: true, activated: true, resultUrl: "/outputs/e2e/board.png" } },
      { id: "director", type: "skillDirector", x: 20, y: 20, data: { title: "Director", sceneName: "Ink scene", skillApproach: "cinematic", styleDirection: "Existing editable style." } }
    ],
    edges: [{ id: "board-director", from: { nodeId: "board", port: "transferOut" }, to: { nodeId: "director", port: "styleIn" } }]
  };
  const { errors } = await openFixture(page, { fixture });
  let request;
  await page.route("**/api/node/run-skill-director", async route => {
    request = route.request().postDataJSON();
    await route.fulfill({ json: { action: "style", approach: "cinematic", styleDirection: "Wrong live-action style." } });
  });
  const director = page.locator('[data-node-card-id="director"]');
  const approach = director.getByRole("combobox", { name: "Approach", exact: true });
  await approach.selectOption("style-transfer");
  await director.getByRole("button", { name: "Lock scene setup", exact: true }).click();
  await expect.poll(() => request?.approach).toBe("style-transfer");
  await expect(director.getByText(/Director returned a different approach/).first()).toBeVisible();
  await expect(approach).toHaveValue("style-transfer");
  await expect(director.locator("textarea").filter({ hasText: "Wrong live-action style." })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("StyleTransfer forwards the board separately from subjects and keeps selects readable after reopen", async ({ page }) => {
  const fixture = {
    projectId: "director-style-transfer", projectName: "StyleTransfer", groups: [], viewport: { x: 0, y: 0, scale: 0.8 },
    nodes: [
      { id: "board", type: "transfer", x: 2500, y: 0, data: { title: "Ink board", locked: true, activated: true, resultUrl: "/outputs/e2e/board.png", transferImages: [{ localUrl: "/outputs/e2e/ink-1.png" }, { localUrl: "/outputs/e2e/ink-2.png" }] } },
      { id: "hero", type: "image", x: 2500, y: 500, data: { title: "Fox", resultUrl: "/outputs/e2e/fox.png" } },
      { id: "director", type: "skillDirector", x: 520, y: 20, data: { title: "Director", skillApproach: "style-transfer", skillDirectorBuilt: true, resultText: "@Fox carries a cup through a garden.", styleDirection: "Ink illustration.", skillDurationSeconds: "5", skillVideoModel: "Seedance 2.5", lastRunReferenceTags: ["@Fox"] } },
      { id: "video", type: "videoModel", x: 20, y: 20, data: { title: "Video", model: "Seedance 2.5", prompt: "Keep the fox and cup.", duration: "5 seconds", settingsOpen: false, batchCount: "1" } }
    ],
    edges: [
      { id: "board-director", from: { nodeId: "board", port: "transferOut" }, to: { nodeId: "director", port: "styleIn" } },
      { id: "hero-director", from: { nodeId: "hero", port: "imageOut" }, to: { nodeId: "director", port: "imageIn" } },
      { id: "director-video", from: { nodeId: "director", port: "directorOut" }, to: { nodeId: "video", port: "directorIn" } }
    ]
  };
  const { errors } = await openFixture(page, { fixture });
  const director = page.locator('[data-node-card-id="director"]');
  const approach = director.getByRole("combobox", { name: "Approach", exact: true });
  await expect(approach).toHaveValue("style-transfer");
  await expect(approach.locator('option[value="style-transfer"]')).toHaveText("StyleTransfer");
  for (const select of await director.locator("select").all()) {
    expect(await select.evaluate(el => getComputedStyle(el).colorScheme)).toBe("dark");
    const option = select.locator("option").first();
    if (await option.count()) {
      expect(await option.evaluate(el => getComputedStyle(el).color)).toBe("rgb(246, 241, 232)");
      expect(await option.evaluate(el => getComputedStyle(el).backgroundColor)).toBe("rgb(32, 32, 32)");
    }
  }
  let request;
  await page.route("**/api/node/generate-video", async route => {
    request = route.request().postDataJSON();
    await route.fulfill({ json: { video: { localUrl: "/outputs/e2e/motion.mp4", mimeType: "video/mp4" } } });
  });
  await page.locator('[data-node-card-id="video"]').getByRole("button", { name: /^Run Video/ }).click();
  await expect.poll(() => request).toBeTruthy();
  expect(request.filmDirector.references).toContainEqual({ type: "style", tag: "@DirectorStyle1", url: "/outputs/e2e/ink-1.png" });
  expect(request.filmDirector.references).toContainEqual({ type: "style", tag: "@DirectorStyle2", url: "/outputs/e2e/ink-2.png" });
  expect(request.referenceImageUrls || []).not.toContain("/outputs/e2e/board.png");
  expect(request.filmDirector.references).toContainEqual({ type: "prop", tag: "Fox", url: "/outputs/e2e/fox.png" });
  expect(request.prompt).toContain("STYLETRANSFER OVERRIDE");
  expect(request.prompt).toContain("Never copy the board's subjects");
  expect(request.startFrameUrls || []).not.toContain("/outputs/e2e/board.png");
  await page.reload();
  await page.getByRole("button", { name: "Nodes", exact: true }).click();
  await expect(approach).toHaveValue("style-transfer");
  expect(errors).toEqual([]);
});

