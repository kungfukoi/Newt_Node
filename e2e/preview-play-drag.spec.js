import { test, expect } from "@playwright/test";
import { openFixture } from "./helpers.mjs";

test("Preview switches from a playing clip to each newly completed take", async ({ page }) => {
  await openFixture(page, {
    fixture: {
      nodes: [
        { id: "image", type: "image", x: 20, y: 20, data: { resultUrl: "/outputs/e2e/landscape.png", status: "complete" } },
        { id: "model", type: "videoModel", x: 420, y: 20, data: {
          model: "Kling 4.0 Image-to-Video", prompt: "A bird flies", batchCount: "2",
          resultUrl: "/outputs/e2e/motion.mp4", status: "complete",
          resultItems: ["motion", "old-2", "old-3", "old-4", "old-5"].map(name => ({ url: `/outputs/e2e/${name}.mp4`, type: "video" }))
        } },
        { id: "viewer", type: "preview", x: 900, y: 20, data: {} }
      ],
      edges: [
        { id: "start-frame", from: { nodeId: "image", port: "imageOut" }, to: { nodeId: "model", port: "startFrameIn" } },
        { id: "video-viewer", from: { nodeId: "model", port: "videoOut" }, to: { nodeId: "viewer", port: "sourceIn" } }
      ],
      groups: [], viewport: { x: 20, y: 20, scale: 0.8 }
    },
    settings: { falKeyConfigured: true, modelProviderPreferences: { veo: "fal" } }
  });
  const requests = [];
  await page.route("**/api/node/generate-video", route => {
    requests.push(route);
  });
  const card = page.locator('[data-node-card-id="viewer"]');
  const video = card.locator(".preview-stage video");
  const modelVideo = page.locator('[data-node-card-id="model"] .result-item video');
  const rail = card.locator(".preview-thumb-strip");
  const leftmost = rail.locator(".preview-thumb-select").first();
  await expect(leftmost).toHaveAttribute("aria-label", "Select preview 5");
  expect(await rail.evaluate(strip => { strip.scrollLeft = strip.scrollWidth; return strip.scrollLeft; })).toBeGreaterThan(0);
  await expect.poll(() => video.evaluate(v => v.readyState)).toBeGreaterThanOrEqual(2);
  await video.evaluate(v => { v.muted = true; return v.play(); });
  await page.locator('[data-node-card-id="model"]').getByRole("button", { name: /^Run Video/ }).click();
  await expect.poll(() => requests.length).toBe(2);
  await requests[1].fulfill({ json: { video: { localUrl: "/outputs/e2e/new-take.mp4" } } });
  await expect(leftmost).toHaveAttribute("aria-label", "Select preview 6");
  await expect.poll(() => rail.evaluate(strip => strip.scrollLeft)).toBe(0);
  await expect(video).toHaveAttribute("src", /new-take\.mp4$/);
  await expect(modelVideo).toHaveAttribute("src", /new-take\.mp4$/);
  await expect(leftmost).toHaveAttribute("aria-pressed", "true");
  await video.evaluate(v => v.pause());
  const box = await video.boundingBox();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2);
  await expect.poll(() => video.evaluate(v => v.currentTime)).toBeCloseTo(1.2, 1);
  await requests[0].fulfill({ json: { video: { localUrl: "/outputs/e2e/last-take.mp4" } } });
  await expect(video).toHaveAttribute("src", /last-take\.mp4$/);
  await expect(modelVideo).toHaveAttribute("src", /last-take\.mp4$/);
  await expect(leftmost).toHaveAttribute("aria-label", "Select preview 6");
  await expect(leftmost).toHaveAttribute("aria-pressed", "true");
});

test("a resized Preview plays and hover scrubs at reduced canvas zoom", async ({ page }) => {
  const scale = 0.32;
  await openFixture(page, { fixture: {
    nodes: [
      { id: "video", type: "video", x: 20, y: 20, data: { resultUrl: "/outputs/e2e/motion.mp4", status: "complete" } },
      { id: "viewer", type: "preview", x: 550, y: 20, data: { nodeWidth: 1236, nodeHeight: 720 } }
    ],
    edges: [{ id: "video-viewer", from: { nodeId: "video", port: "videoOut" }, to: { nodeId: "viewer", port: "sourceIn" } }],
    groups: [], viewport: { x: 20, y: 20, scale }
  } });
  const video = page.locator('[data-node-card-id="viewer"] .preview-stage video');
  await expect.poll(() => video.evaluate(v => v.readyState)).toBeGreaterThanOrEqual(2);
  const box = await video.boundingBox();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2);
  await expect.poll(() => video.evaluate(v => v.currentTime)).toBeCloseTo(1.2, 1);
  await page.mouse.click(box.x + 24 * scale, box.y + box.height - 48 * scale);
  await expect.poll(() => video.evaluate(v => v.paused)).toBe(false);
});

test("native Preview play controls never attach the node to the mouse", async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem("seedance-node-editor-draft-v1", JSON.stringify({
    nodes: [
      { id: "video", type: "video", x: 20, y: 20, data: { resultUrl: "/outputs/e2e/motion.mp4", status: "complete" } },
      { id: "viewer", type: "preview", x: 550, y: 20, data: {} }
    ],
    edges: [{ id: "video-viewer", from: { nodeId: "video", port: "videoOut" }, to: { nodeId: "viewer", port: "sourceIn" } }],
    groups: [], viewport: { x: 20, y: 20, scale: 1 }
  })));
  const { errors } = await openFixture(page, { count: 2, scale: 1 });
  const card = page.locator('[data-node-card-id="viewer"]');
  const video = card.locator(".preview-stage video");
  await expect.poll(() => video.evaluate(v => v.readyState)).toBeGreaterThanOrEqual(2);
  const position = () => page.locator('.react-flow__node[data-id="viewer"]').evaluate(el => el.style.transform);
  const before = await position();
  // Model React replacing classes added by the interaction observer. This must
  // be repaired in capture phase, before the native drag listener sees down.
  await video.evaluate(v => {
    v.classList.remove("nodrag");
    v.parentElement.classList.remove("nodrag");
  });
  const box = await video.boundingBox();
  await page.mouse.move(box.x + 24, box.y + box.height - 48);
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(() => video.evaluate(v => v.paused)).toBe(false);
  await page.mouse.move(box.x + 140, box.y + 40, { steps: 8 });
  expect(await position()).toBe(before);
  // Pause and play again after selection/render updates.
  await page.mouse.click(box.x + 24, box.y + box.height - 48);
  await expect.poll(() => video.evaluate(v => v.paused)).toBe(true);
  await page.mouse.click(box.x + 24, box.y + box.height - 48);
  await expect.poll(() => video.evaluate(v => v.paused)).toBe(false);
  await page.mouse.move(box.x + 200, box.y - 15, { steps: 8 });
  expect(await position()).toBe(before);
  const title = await card.locator(".node-title").boundingBox();
  await page.mouse.move(title.x + title.width / 2, title.y + title.height / 2);
  await page.mouse.down();
  await page.mouse.move(title.x + title.width / 2 + 60, title.y + 65, { steps: 8 });
  await page.mouse.up();
  await expect.poll(position).not.toBe(before);
  // Lose the native release after a real drag, as can happen over native media
  // controls. The next button-free movement must end D3 before it moves nodes.
  for (const recovery of ["move", "Escape", "blur"]) {
    const movedTitle = await card.locator(".node-title").boundingBox();
    await page.mouse.move(movedTitle.x + movedTitle.width / 2, movedTitle.y + 12);
    await page.mouse.down();
    await page.mouse.move(movedTitle.x + movedTitle.width / 2 + 30, movedTitle.y + 30, { steps: 5 });
    const atRelease = await position();
    await page.evaluate(() => {
      const consume = event => {
        if (!event.isTrusted) return;
        event.stopImmediatePropagation();
        window.removeEventListener(event.type, consume, true);
      };
      window.addEventListener("mouseup", consume, true);
      window.addEventListener("pointerup", consume, true);
    });
    await page.mouse.up();
    if (recovery === "Escape") await page.keyboard.press("Escape");
    if (recovery === "blur") await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await page.mouse.move(1200, 750, { steps: 8 });
    expect(await position()).toBe(atRelease);
    await expect(page.locator('.react-flow__node[data-id="viewer"]')).not.toHaveClass(/dragging/);
  }
  expect(errors).toEqual([]);
});


for (const scale of [0.0746, 0.13]) test(`hover scrubbing resumes at ${Math.round(scale * 100)}% after the canvas settles`, async ({ page }) => {
  const { errors } = await openFixture(page, { fixture: {
    nodes: [{ id: "video", type: "video", x: 20, y: 20, data: { resultUrl: "/outputs/e2e/motion.mp4", status: "complete" } },
      { id: "viewer", type: "preview", x: 550, y: 20, data: { nodeWidth: 1236, nodeHeight: 720 } }],
    edges: [{ id: "wire", from: { nodeId: "video", port: "videoOut" }, to: { nodeId: "viewer", port: "sourceIn" } }],
    viewport: { x: 60, y: 60, scale }
  } });
  const video = page.locator('[data-node-card-id="viewer"] .preview-stage video');
  const canvas = page.locator(".node-canvas");
  const stage = page.locator('[data-node-card-id="viewer"] .preview-stage');
  await expect(stage.locator("[data-video-poster]")).toBeVisible();
  const moveOverVideo = async fraction => {
    const { x, y, width, height } = await stage.locator("video:visible, [data-video-poster]:visible, .canvas-video-frame:visible").boundingBox();
    await page.mouse.move(x + width * fraction, y + height / 2);
  };
  const time = () => video.evaluate(element => element.currentTime);
  await moveOverVideo(0.25);
  await expect.poll(time).toBeCloseTo(0.5, 1);

  const sample = await video.evaluate(async element => {
    const canvas = element.closest(".node-canvas");
    const pane = canvas.querySelector(".react-flow__pane");
    pane.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: 8 }));
    for (let frame = 0; frame < 8 && !canvas.classList.contains("is-navigating"); frame++) {
      await new Promise(requestAnimationFrame);
    }
    const rect = element.getBoundingClientRect();
    const before = element.currentTime;
    element.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse",
      clientX: rect.x + rect.width * 0.75, clientY: rect.y + rect.height / 2 }));
    return { navigating: canvas.classList.contains("is-navigating"), before, after: element.currentTime };
  });
  expect(sample.navigating).toBe(true);
  expect(sample.after).toBe(sample.before);
  await expect(canvas).not.toHaveClass(/is-navigating/);
  await moveOverVideo(0.75);
  await expect.poll(time).toBeCloseTo(1.5, 1);
  expect(errors).toEqual([]);
});
