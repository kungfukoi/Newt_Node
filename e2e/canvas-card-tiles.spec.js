import { test, expect } from "@playwright/test";
import sharp from "sharp";
import { openFixture } from "./helpers.mjs";

test("distant cards retain color, hit targets and live playback with tile caching", async ({ page }) => {
  const { errors } = await openFixture(page, { count: 12, scale: .12 });
  const supported = await page.evaluate(() => typeof CanvasRenderingContext2D.prototype.drawElementImage === "function");
  if (!supported) {
    await expect(page.locator(".newt-card-tiles")).toHaveCount(0);
    await expect(page.locator(".react-flow__node")).toHaveCount(12);
    return;
  }
  const image = page.locator('.react-flow__node[data-id="fixture-5"]');
  const preview = image.locator(".media-preview img");
  await expect(image).toHaveAttribute("data-card-tiled", "");
  await expect(page.locator(".newt-card-tiles canvas").first()).toBeAttached();
  const box = await preview.boundingBox();
  const capture = async () => sharp(await page.screenshot({ clip:box })).removeAlpha().raw().toBuffer();
  const cached = await capture();
  const override = await page.addStyleTag({ content:".newt-card-tiles{display:none!important}.react-flow__node[data-card-tiled]{opacity:1!important}" });
  const live = await capture();
  await override.evaluate(el => el.remove());
  let difference = 0, colored = 0;
  for (let i=0; i<live.length; i+=3) {
    for (let c=0; c<3; c++) difference += Math.abs(cached[i+c] - live[i+c]);
    if (Math.max(...cached.subarray(i,i+3)) - Math.min(...cached.subarray(i,i+3)) > 35) colored++;
  }
  expect(colored).toBeGreaterThan(live.length / 30);
  expect(difference / live.length).toBeLessThan(30);

  await image.locator(".node-title").click();
  await expect(image).toHaveClass(/selected/);
  await expect(image).not.toHaveAttribute("data-card-tiled", "");
  const video = page.locator('.react-flow__node[data-id="fixture-1"] video');
  await video.evaluate(v => { v.muted = true; return v.play(); });
  await expect(video).toBeVisible();
  await expect(page.locator('.react-flow__node[data-id="fixture-1"]')).not.toHaveAttribute("data-card-tiled", "");
  await page.evaluate(() => {
    localStorage.setItem("newt.canvasTiles","off");
    window.dispatchEvent(new CustomEvent("newt-canvas-preference",{detail:{key:"canvasTiles"}}));
  });
  await expect(page.locator(".newt-card-tiles, [data-card-tiled]")).toHaveCount(0);
  expect(errors).toEqual([]);
});
