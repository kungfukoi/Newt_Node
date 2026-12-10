import { test, expect } from "@playwright/test";
import { openFixture } from "./helpers.mjs";

test("distant video keeps playback and the paused playhead through navigation", async ({ page }) => {
  const { errors } = await openFixture(page, { count: 4, scale: .12 });
  const stage = page.locator('[data-node-card-id="fixture-2"] .preview-stage');
  const still = stage.locator('img[aria-label="Play video preview"]');
  const player = stage.locator("video");
  await expect(still).toBeVisible();
  await expect(player).toBeHidden();
  await player.evaluate(v => { v.muted = true; });
  await still.focus();
  await still.press("Enter");
  await expect(player).toBeVisible();
  await expect.poll(() => player.evaluate(v => !v.paused && v.currentTime > 0)).toBe(true);

  const zoom = (delta, steps) => page.locator(".react-flow__pane").evaluate((pane, { delta, steps }) => {
    const rect = pane.getBoundingClientRect();
    for (let i = 0; i < steps; i++) pane.dispatchEvent(new WheelEvent("wheel", {
      bubbles: true, cancelable: true, deltaY: delta,
      clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2
    }));
  }, { delta, steps });
  await zoom(100, 4);
  await expect(page.getByRole("button", { name: "Reset zoom", exact: true })).toHaveText("7%");
  await expect(player).toBeVisible();
  expect(await player.evaluate(v => v.paused)).toBe(false);
  await player.evaluate(v => v.blur());
  await stage.dispatchEvent("pointerleave");
  await player.evaluate(v => { v.pause(); v.currentTime = .9; });
  await expect(stage.locator("canvas.canvas-video-frame")).toBeVisible();
  await expect.poll(() => player.evaluate(v => v.seeking)).toBe(false);
  await zoom(-100, 10);
  await expect(player).toBeVisible();
  expect(await player.evaluate(v => v.currentTime)).toBeCloseTo(.9, 2);
  expect(errors).toEqual([]);
});

test("a missing distant poster leaves the native player usable", async ({ page }) => {
  // openFixture installs its general route later. Register the failure last
  // and reload so the media request exercises the browser error path.
  await openFixture(page, { count: 4, scale: .12 });
  await page.route("**/api/video-poster?**", route => route.fulfill({ status: 404, body: "" }));
  await page.reload();
  const stage = page.locator('[data-node-card-id="fixture-2"] .preview-stage');
  await expect(stage.locator('img[aria-label="Play video preview"]')).toHaveCount(0);
  const video = stage.locator("video");
  await video.evaluate(v => { v.muted = true; return v.play(); });
  await expect(video).toBeVisible();
  await expect.poll(() => video.evaluate(v => v.currentTime)).toBeGreaterThan(0);
});
