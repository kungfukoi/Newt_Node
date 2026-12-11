import { test, expect } from "@playwright/test";
import sharp from "sharp";
import { openFixture } from "./helpers.mjs";

test("image double-click opens one editor for transforms, text, adjustments and masked inpaint", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const original = "/outputs/e2e/landscape.png";
  await page.addInitScript(url => sessionStorage.setItem("seedance-node-editor-draft-v1", JSON.stringify({
    nodes: [{ id:"source", type:"image", x:30, y:30, data:{ resultUrl:url, status:"complete" } }],
    groups:[], edges:[], viewport:{ x:20, y:20, scale:0.8 }
  })), original);
  const { errors } = await openFixture(page, { count:1 });
  const uploads = new Map();
  await page.route("**/outputs/e2e/pixel-*.png", route => route.fulfill({
    contentType:"image/png", body:uploads.get(new URL(route.request().url()).pathname)
  }));
  await page.route("**/api/node/upload-asset", async route => {
    const request = route.request();
    const form = await new Response(request.postDataBuffer(), { headers:{ "content-type":request.headers()["content-type"] } }).formData();
    const url = "/outputs/e2e/pixel-" + uploads.size + ".png";
    uploads.set(url, Buffer.from(await form.get("asset").arrayBuffer()));
    await route.fulfill({ json:{ asset:{ localUrl:url, fileName:"edit.png", mimeType:"image/png" } } });
  });
  let inpaint;
  await page.route("**/api/node/preview-inpaint", async route => {
    inpaint = route.request().postDataJSON();
    await route.fulfill({ json:{ image:{ localUrl:original } } });
  });
  const card = page.locator('[data-node-card-id="source"] img').first();
  const editor = page.getByRole("dialog", { name:"Image Edit" });
  const button = name => editor.getByRole("button", { name, exact:true });
  const savedUrl = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("seedance-node-editor-draft-v1")).nodes[0].data.resultUrl);
  await card.dblclick();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await button("Flip horizontal").click();
  await button("Flip vertical").click();
  await button("Rotate 90 degrees clockwise").click();
  await expect(editor.locator(".ies-viewbar")).toContainText("360 x 640");
  await page.keyboard.press("Control+z");
  await expect(editor.locator(".ies-viewbar")).toContainText("640 x 360");
  await page.keyboard.press("Control+Shift+z");
  await expect(editor.locator(".ies-viewbar")).toContainText("360 x 640");
  await button("Zoom in").click();
  const originalBounds = await editor.getByAltText("Original image", { exact: true }).boundingBox();
  const checkBounds = async () => {
    const bounds = await editor.locator(".ies-layer-tool-preview .output-lightbox-image-editor").boundingBox();
    for (const key of ["x", "y", "width", "height"]) expect(bounds[key]).toBeCloseTo(originalBounds[key], 0);
  };
  const details = editor.getByLabel("Image inspector");
  await button("Text overlay").click();
  const properties = details.locator("details").filter({ has: page.locator("summary", { hasText: /^Tool Properties$/ }) });
  const propertyOrder = () => details.locator("summary").allTextContents().then(labels => labels.filter(label => ["Layer properties", "Tool Properties", "Output settings"].includes(label)));
  await expect.poll(propertyOrder).toEqual(["Layer properties", "Tool Properties", "Output settings"]);
  await expect(properties.getByPlaceholder("Type overlay text")).toBeInViewport();
  await properties.locator("summary").click();
  await expect(properties.getByPlaceholder("Type overlay text")).toBeHidden();
  await properties.locator("summary").click();
  await checkBounds();
  await editor.getByPlaceholder("Type overlay text").fill("Newt");
  await button("Apply text overlay").click();
  await button("Adjust brightness, contrast, saturation, and curves").click();
  await expect.poll(propertyOrder).toEqual(["Layer properties", "Tool Properties", "Output settings"]);
  await expect(properties.getByLabel("RGB curve editor")).toBeInViewport();
  const curves = await details.locator(".output-curves-panel").boundingBox();
  const adjustments = await details.locator(".output-tone-panel").boundingBox();
  expect(adjustments.y).toBeGreaterThanOrEqual(curves.y + curves.height - 1);
  await checkBounds();
  await editor.locator(".output-adjust-panel input[type=range]").first().press("ArrowRight");
  await button("Apply adjustments").click();
  await expect(properties).toHaveCount(0);
  await button("Inpaint with brush").click();
  await expect(editor.locator(".ies-contextbar").getByLabel("Inpaint brush size")).toBeVisible();
  await editor.locator(".ies-contextbar").getByLabel("Inpaint prompt").fill("Replace the mark");
  await checkBounds();
  await editor.getByLabel("Paint inpaint mask").click();
  await button("Apply inpaint edit").click();
  await expect.poll(() => inpaint?.prompt).toBe("Replace the mark");
  expect(inpaint.maskDataUrl).toMatch(/^data:image\/png/);
  await expect.poll(savedUrl).toBe(original);
  await button("Done").click();
  await expect(editor).toHaveCount(0);
  await expect.poll(savedUrl).toMatch(/pixel-/);
  const accepted = await savedUrl();
  const {width, height} = await sharp(uploads.get(accepted)).metadata();
  expect([width,height]).toEqual([360,640]);
  await card.dblclick();
  await button("Flip vertical").click();
  await button("Discard edits and close image editor").click();
  await expect(editor).toHaveCount(0);
  await expect.poll(savedUrl).toBe(accepted);
  expect(errors).toEqual([]);
});
