import sharp from "sharp";
import { test, expect } from "@playwright/test";
import { openFixture } from "./helpers.mjs";
import { initializeCanvas, readPsd } from "ag-psd";
import { readFile } from "node:fs/promises";

initializeCanvas(() => { throw new Error("Read PSD as image data"); },
  (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }));

async function openEditor(page, portrait = false) {
  const { errors } = await openFixture(page, {
    settings: { userPreferences: { imageEditorModel: "Seedream 5.5" }, kreaApiKeyConfigured: true },
    fixture: { nodes: [{ id: "source", type: "image", x: 30, y: 30, data: { resultUrl: "/outputs/e2e/landscape.png", status: "complete" } }], edges: [], groups: [], viewport: { x: 20, y: 20, scale: .8 } }
  });
  if (portrait) await page.route("**/outputs/e2e/landscape.png", route => route.fulfill({ path: "public/mograph/Mara.png", contentType: "image/png" }));
  const assets = [];
  await page.route("**/api/node/upload-asset", async route => {
    const request = route.request();
    const form = await new Response(request.postDataBuffer(), { headers: { "content-type": request.headers()["content-type"] } }).formData();
    assets.push(Buffer.from(await form.get("asset").arrayBuffer()));
    await route.fulfill({ json: { asset: { localUrl: "/outputs/e2e/brush-" + assets.length + ".png", fileName: "brush.png" } } });
  });
  await page.route(/\/outputs\/e2e\/brush-(\d+)\.png$/, route => {
    const index = Number(route.request().url().match(/brush-(\d+)/)[1]) - 1;
    return route.fulfill({ body: assets[index], contentType: "image/png" });
  });
  await page.locator('[data-node-card-id="source"] img').first().dblclick();
  const editor = page.getByRole("dialog", { name: "Image Edit", exact: true });
  return { editor, errors, assets };
}

test("mask strokes, PSD mask channels and Clone Stamp work in the Image Editor", async ({ page }, testInfo) => {
  const { editor, errors, assets } = await openEditor(page);
  await editor.getByRole("button", { name: "Add layer mask" }).click();
  const brush = editor.getByLabel("Layer mask canvas");
  await expect(brush).toHaveAttribute("data-ready", "true");
  await expect(page.getByRole("dialog", { name: "Layer mask" })).toHaveCount(0);
  const maskThumb = editor.getByRole("button", { name: /^Mask for / });
  await expect(maskThumb).toHaveAttribute("aria-pressed", "true");
  const rect = await brush.boundingBox();
  await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await expect.poll(() => assets.length).toBe(1);
  await expect(maskThumb.locator("img")).toHaveAttribute("src", /brush-1/);
  await editor.getByRole("button", { name: "Undo stroke" }).click();
  await expect(maskThumb.locator("img")).toHaveAttribute("src", /^data:/);
  await editor.getByRole("button", { name: "Redo stroke" }).click();
  async function exportStack() {
    const download = page.waitForEvent("download");
    await editor.getByRole("button", { name: "Export PSD" }).click();
    return readPsd(await readFile(await (await download).path()), { useImageData: true });
  }
  await editor.screenshot({ path: testInfo.outputPath("inline-mask-workspace.png") });
  const psd = await exportStack();
  const center = (psd.width * (psd.height / 2) + psd.width / 2) * 4;
  expect(psd.children[0].mask.imageData.data[center]).toBe(0);
  expect(psd.children[0].imageData.data[center + 3]).toBe(255);
  expect(psd.imageData.data[center + 3]).toBe(0);
  await editor.getByRole("checkbox", { name: "Enable mask" }).uncheck();
  const disabled = await exportStack();
  expect(disabled.children[0].mask.disabled).toBe(true);
  expect(disabled.imageData.data[center + 3]).toBe(255);

  await editor.getByRole("button", { name: "Clone Stamp", exact: true }).click();
  const stamp = editor.getByLabel("Clone Stamp canvas");
  await expect(stamp).toHaveAttribute("data-ready", "true");
  await editor.getByRole("checkbox", { name: "Aligned sample" }).check();
  const box = await stamp.boundingBox();
  const pos = (x,y) => [box.x + x * box.width / 640, box.y + y * box.height / 360];
  const before = await stamp.evaluate(c => Array.from(c.getContext("2d").getImageData(530,280,1,1).data));
  await page.keyboard.down("Alt");
  await page.mouse.click(...pos(80,80));
  await page.keyboard.up("Alt");
  await expect(editor.getByLabel("Clone sample point")).toBeVisible();
  await page.mouse.click(...pos(530,280));
  await expect.poll(() => assets.length).toBe(2);
  const stamped = await exportStack();
  expect(Array.from(stamped.children[0].imageData.data.slice((280*640+530)*4,(280*640+530)*4+4))).not.toEqual(before);

  await editor.getByRole("button", { name: "Add layer", exact:true }).click();
  const list = editor.getByLabel("Layer stack", { exact:true });
  await expect(list.getByRole("button", { name:"Layer 1",exact:true })).toHaveAttribute("aria-pressed","true");
  await editor.getByRole("button", { name: "Rectangle", exact:true }).click({button:"right"});
  await editor.getByRole("menuitemradio", { name: "Circle" }).click();
  await expect(editor.getByRole("button", { name: "Circle", exact:true })).toHaveAttribute("aria-pressed","true");
  // Exercise secondary-button release separately from native context-menu delivery.
  const circleTool = editor.getByRole("button", { name: "Circle", exact:true });
  await circleTool.evaluate(button => button.addEventListener("contextmenu", event => {
    event.preventDefault();
    event.stopPropagation();
  }, { once:true }));
  await circleTool.click({button:"right"});
  await expect(editor.getByRole("menu", {name:"Shape tools"})).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(circleTool).toBeFocused();
  const drawing = editor.getByLabel("Drawing canvas");
  const bounds = await drawing.boundingBox();
  await page.mouse.move(bounds.x + bounds.width*.3, bounds.y + bounds.height*.3);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width*.65, bounds.y + bounds.height*.65);
  await page.mouse.up();
  await editor.getByRole("button", { name:"Move",exact:true }).click();
  await expect(editor.getByLabel("Move target")).toHaveValue("drawing");
  await page.mouse.move(bounds.x + bounds.width * .475, bounds.y + bounds.height * .3);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width * .55, bounds.y + bounds.height * .4, { steps: 5 });
  await page.mouse.up();
  await editor.getByLabel("Move target").selectOption("layer");
  await expect(editor.getByRole("group", { name:"Layer transform" })).toBeVisible();
  await editor.locator("summary").filter({ hasText: /^Layer properties$/ }).click();
  await editor.getByLabel("Layer blend mode").selectOption("multiply");
  const layers = await exportStack();
  expect(layers.children.map(l => l.name)).toContain("Layer 1");
  const foreground = layers.children.find(l => l.name === "Layer 1");
  expect(foreground.blendMode).toBe("multiply");
  const bg = layers.children[0].imageData.data;
  const fg = foreground.imageData;
  const i = fg.data.findIndex((value, channel) => channel % 4 === 3 && value === 255);
  expect(i).toBeGreaterThan(0);
  const x = (i >> 2) % fg.width + foreground.left, y = Math.floor((i >> 2) / fg.width) + foreground.top;
  const dst = (y * layers.width + x) * 4;
  for (let c = 0; c < 3; c++) expect(Math.abs(layers.imageData.data[dst + c] - Math.round(bg[dst + c] * fg.data[i - 3 + c] / 255))).toBeLessThanOrEqual(2);
  const alpha = layers.children.find(l => l.name === "Layer 1").imageData.data.filter((_,i) => i % 4 === 3);
  expect(alpha.some(value => value > 0)).toBe(true);
  expect(alpha.some(value => !value)).toBe(true);
  expect(errors).toEqual([]);
});

test("Move lifts selected pixels and repositions them while preserving the opening in the original layer", async ({ page }) => {
  const { editor, errors } = await openEditor(page);
  await editor.getByRole("button", { name: "Selection layer", exact:true }).click();
  await editor.getByRole("button", { name: "Rectangle", exact:true }).click();
  const bounds = await editor.getByLabel("Drawing canvas").boundingBox();
  await page.mouse.move(bounds.x + bounds.width*.2, bounds.y + bounds.height*.2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width*.4, bounds.y + bounds.height*.4);
  await page.mouse.up();
  await editor.getByRole("button", { name:"Move",exact:true }).click();
  const frame = editor.getByRole("group", { name:"Layer transform" });
  await expect(frame).toBeVisible();
  const box = await frame.boundingBox();
  await page.mouse.move(box.x + box.width/2, box.y + box.height/2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width*2, box.y + box.height/2, { steps:4 });
  await page.mouse.up();
  const pending = page.waitForEvent("download");
  await editor.getByRole("button", { name:"Export PSD" }).click();
  const psd = readPsd(await readFile(await (await pending).path()), { useImageData:true });
  expect(psd.children.length).toBe(2);
  expect(psd.children[1].left).toBeGreaterThan(psd.width*.4);
  expect(psd.children[1].imageData.data.some((v,i) => i % 4 === 3 && v === 255)).toBe(true);
  const middle = (Math.floor(psd.height*.3) * psd.width + Math.floor(psd.width*.3)) * 4 + 3;
  expect(psd.children[0].imageData.data[middle]).toBe(0);
  expect(psd.imageData.data[middle]).toBe(0);
  expect(errors).toEqual([]);
});

test("the editor keeps compact controls and visible comparison tools at laptop and desktop sizes", async ({ page }, testInfo) => {
  await page.setViewportSize({ width:1366, height:768 });
  const { editor, errors } = await openEditor(page, true);
  const inspector = editor.getByLabel("Image inspector");
  const titles = inspector.locator(".ies-sidebar-scroll").locator("h3, summary");
  await expect(titles.first()).toContainText("Layer stack");
  await expect(titles.nth(1)).toHaveText("Generation");
  expect((await titles.allTextContents()).slice(-2)).toEqual(["Layer properties", "Output settings"]);
  for (const title of await titles.all()) await expect(title).toHaveCSS("color", "rgb(221, 198, 49)");
  const options = editor.getByRole("group", { name:"Drawing tool options" });
  await expect(options.getByLabel("Brush size")).toBeVisible();
  await expect(options.getByLabel("Drawing opacity")).toBeVisible();
  const run = editor.getByRole("button", { name:"Generate Edit", exact:true });
  await expect(run).toBeDisabled();
  await editor.getByLabel("Edit prompt").fill("Warm the background");
  await expect(run).toBeEnabled();
  await expect(run).toHaveCSS("background-color", "rgb(221, 198, 49)");
  expect((await editor.locator(".ies-contextbar").boundingBox()).height).toBeLessThanOrEqual(38);
  await editor.screenshot({ path:testInfo.outputPath("image-editor-drawing-options.png") });
  await editor.getByLabel("Edit prompt").fill("");
  await editor.getByRole("button", { name:"Add layer mask" }).click();
  await expect(editor.getByLabel("Layer mask canvas")).toHaveAttribute("data-ready","true");
  for (const [name, width, height] of [["laptop",1366,768], ["desktop",1600,1000]]) {
    await page.setViewportSize({ width, height });
    const toolbar = editor.getByRole("toolbar", { name:"Drawing tools" });
    const move = await toolbar.getByRole("button", { name:"Move",exact:true }).boundingBox();
    expect(move.height).toBeLessThanOrEqual(30);
    expect(move.width).toBeLessThanOrEqual(30);
    const compare = editor.getByRole("button", { name:"Compare",exact:true });
    await expect(compare).toBeInViewport();
    await expect(options.getByLabel("Brush hardness")).toBeInViewport();
    expect((await editor.locator(".ies-contextbar").boundingBox()).height).toBeLessThanOrEqual(38);
    expect(await inspector.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await expect(editor.getByRole("button",{name:/Mask for /})).toBeInViewport();
    await editor.screenshot({ path:testInfo.outputPath("image-editor-" + name + ".png") });
  }
  expect(errors).toEqual([]);
});

test("rotating a masked layer preserves the mask and the size of the layered document", async ({ page }) => {
  const { editor, errors, assets } = await openEditor(page);
  const button = name => editor.getByRole("button", { name, exact:true });
  await button("Add layer").click();
  await button("Add layer mask").click();
  await expect(editor.locator(".ies-mask-thumb")).toHaveCount(1);
  const brush = editor.getByLabel("Layer mask canvas");
  await expect(brush).toHaveAttribute("data-ready", "true");
  const blankCount = assets.length;
  await brush.click();
  await expect.poll(() => assets.length).toBe(blankCount + 1);
  const originalCount = assets.length;
  await button("Rotate 90 degrees clockwise").click();
  await expect.poll(() => assets.length).toBe(originalCount + 2);
  for (const blob of assets.slice(-2)) {
    const { width, height } = await sharp(blob).metadata();
    expect([width, height]).toEqual([360,640]);
  }
  await expect(editor.locator(".ies-viewbar")).toContainText("640 x 360");
  await expect(editor.locator(".ies-layer-row")).toHaveCount(2);
  await expect(editor.locator(".ies-mask-thumb")).toHaveCount(1);
  expect(errors).toEqual([]);
});
