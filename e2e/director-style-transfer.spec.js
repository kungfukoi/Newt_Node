import { test, expect } from "@playwright/test";
import sharp from "sharp";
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

test("StyleTransfer requires a current approved frame and forwards it with the original board and scene references", async ({ page }) => {
  const fixture = {
    projectId: "director-style-transfer", projectName: "StyleTransfer", groups: [], viewport: { x: 0, y: 0, scale: 0.8 },
    nodes: [
      { id: "board", type: "transfer", x: 2500, y: 0, data: { title: "Ink board", locked: true, activated: true, resultUrl: "/outputs/e2e/board.png", libraryBoardPrompt: "Saturated red and blue ink against deep shadows.", transferImages: [{ localUrl: "/outputs/e2e/ink-1.png" }, { localUrl: "/outputs/e2e/ink-2.png" }] } },
      { id: "hero", type: "image", x: 2500, y: 500, data: { title: "Fox", resultUrl: "/outputs/e2e/fox.png" } },
      { id: "location", type: "image", x: 2500, y: 780, data: { title: "Garden", resultUrl: "/outputs/e2e/garden.png" } },
      { id: "director", type: "skillDirector", x: 520, y: 20, data: { title: "Director", skillApproach: "style-transfer", skillDirectorBuilt: true, resultText: "@Fox carries a cup through @Garden.", styleDirection: "Use a dull gray grade.", skillDurationSeconds: "5", skillVideoModel: "Seedance 2.5", lastRunReferenceTags: ["@Fox", "@Garden"] } },
      { id: "video", type: "videoModel", x: 20, y: 20, data: { title: "Video", model: "Seedance 2.5", prompt: "Keep the fox and cup.", duration: "5 seconds", settingsOpen: false, batchCount: "1" } }
    ],
    edges: [
      { id: "board-director", from: { nodeId: "board", port: "transferOut" }, to: { nodeId: "director", port: "styleIn" } },
      { id: "hero-director", from: { nodeId: "hero", port: "imageOut" }, to: { nodeId: "director", port: "imageIn" } },
      { id: "location-director", from: { nodeId: "location", port: "imageOut" }, to: { nodeId: "director", port: "locationIn" } },
      { id: "director-video", from: { nodeId: "director", port: "directorOut" }, to: { nodeId: "video", port: "directorIn" } }
    ]
  };
  const { errors } = await openFixture(page, { fixture, settings: { falKeyConfigured: true, kreaApiKeyConfigured: true, modelProviderPreferences: { seedance: "fal", imageGeneration: "fal" } } });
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
  let stillRequest;
  let request;
  const paletteFixtures = { "board.png": "#222222", "ink-1.png": "#193350", "ink-2.png": "#BF3B56", "fox.png": "#EBAB20" };
  for (const [file, background] of Object.entries(paletteFixtures)) {
    const body = await sharp({ create: { width: 16, height: 16, channels: 3, background } }).png().toBuffer();
    await page.route(`**/outputs/e2e/${file}`, route => route.fulfill({ contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" }, body }));
  }
  await page.route("**/api/node/generate-image", async route => {
    stillRequest = route.request().postDataJSON();
    await route.fulfill({ json: { images: [{ localUrl: "/outputs/e2e/style-frame.png", mimeType: "image/png" }] } });
  });
  await page.route("**/api/node/generate-video", async route => {
    request = route.request().postDataJSON();
    await route.fulfill({ json: { video: { localUrl: "/outputs/e2e/motion.mp4", mimeType: "video/mp4" } } });
  });
  const video = page.locator('[data-node-card-id="video"]');
  const runVideo = video.getByRole("button", { name: /^Run Video/ });
  const lockFrame = director.getByRole("button", { name: "Lock Style Frame", exact: true });
  const unlockFrame = director.getByRole("button", { name: "Unlock Style Frame", exact: true });
  await expect(lockFrame).toBeDisabled();
  await runVideo.click();
  await expect(video.getByText(/Render and approve a Style Frame/).first()).toBeVisible();
  expect(request).toBeUndefined();
  await director.getByRole("button", { name: "Render Style Frame · Seedream 5.5", exact: true }).click();
  await expect(lockFrame).toBeEnabled();
  await expect(lockFrame).not.toHaveClass(/\blocked\b/);
  expect(stillRequest).toMatchObject({ model: "Seedream 5.5", directorStyleFrame: true, directorStyleFrameSceneSlots: [0, 1],
    directorStyleFrameLightingSlots: [0], directorStyleFramePaletteUrls: ["/outputs/e2e/ink-1.png", "/outputs/e2e/ink-2.png"], resolution: "2K", imageBackground: "opaque" });
  expect(stillRequest.imagePromptUrls).toEqual(["/outputs/e2e/garden.png", "/outputs/e2e/fox.png", "/outputs/e2e/board.png"]);
  expect(stillRequest.prompt).toContain("Image 1 (Garden): moodboard-lit location guide");
  expect(stillRequest.prompt).toContain("Image 3 (MOOD_BOARD.png): visual authority");
  expect(stillRequest.prompt).toContain("Saturated red and blue ink against deep shadows.");
  expect(stillRequest.prompt).toContain("Palette HEX values:");
  expect(stillRequest.prompt).toContain("Sampled chromatic anchors: #BF3B56, #193350");
  expect(stillRequest.prompt).not.toMatch(/#EBAB20|dull gray grade/);
  expect(request).toBeUndefined();
  await lockFrame.click();
  await expect(unlockFrame).toHaveClass(/\blocked\b/);
  await expect(director.getByText("Approved for video.")).toBeVisible();
  await unlockFrame.click();
  await expect(lockFrame).toBeEnabled();
  await expect(director.getByText("Approved for video.")).toHaveCount(0);
  await lockFrame.click();
  await runVideo.click();
  await expect.poll(() => request).toBeTruthy();
  expect(request.filmDirector.references[0]).toEqual({ type: "style", tag: "@DirectorStyleFrame", url: "/outputs/e2e/style-frame.png" });
  expect(request.filmDirector.styleFrameUrl).toBe("/outputs/e2e/style-frame.png");
  expect(request.filmDirector.references).toContainEqual({ type: "style", tag: "@DirectorStyle1", url: "/outputs/e2e/ink-1.png", boardUrl: "/outputs/e2e/board.png" });
  expect(request.filmDirector.references).toContainEqual({ type: "style", tag: "@DirectorStyle2", url: "/outputs/e2e/ink-2.png", boardUrl: "/outputs/e2e/board.png" });
  expect(request.referenceImageUrls || []).not.toContain("/outputs/e2e/board.png");
  expect(request.filmDirector.references).toContainEqual({ type: "prop", tag: "Fox", url: "/outputs/e2e/fox.png" });
  expect(request.prompt).toContain("STYLETRANSFER OVERRIDE");
  expect(request.prompt).toContain("Never copy the board's subjects");
  expect(request.startFrameUrls || []).not.toContain("/outputs/e2e/board.png");
  await page.reload();
  await page.getByRole("button", { name: "Nodes", exact: true }).click();
  await expect(approach).toHaveValue("style-transfer");
  await expect(director.getByText("Approved for video.")).toBeVisible();
  await expect(unlockFrame).toHaveClass(/\blocked\b/);
  const output = director.locator(".skill-director-output");
  if (!(await output.getAttribute("open"))) await output.locator("summary").click();
  await output.locator("textarea").fill("@Fox enters from the other side.");
  await expect(director.getByText("Scene inputs changed. Render a new frame.")).toBeVisible();
  await expect(lockFrame).toBeDisabled();
  request = undefined;
  await runVideo.click();
  await expect(video.getByText(/Render and approve a Style Frame/).first()).toBeVisible();
  expect(request).toBeUndefined();
  expect(errors).toEqual([]);
});

