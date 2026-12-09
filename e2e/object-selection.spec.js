import { test, expect } from "@playwright/test";
import sharp from "sharp";
import { openFixture, selectSourceDraft } from "./helpers.mjs";

const masks = [
  { id: "left", width: 10, height: 10, runs: [21, 2, 31, 2], area: 4 },
  { id: "right", width: 10, height: 10, runs: [26, 2, 36, 2], area: 4 }
];
async function openEditor(page, falKeyConfigured = true, model = "Flux 3", settings = {}) {
  await page.addInitScript(() => sessionStorage.setItem("seedance-node-editor-draft-v1", JSON.stringify({
    nodes: [{ id: "edit-source", type: "image", x: 30, y: 30, data: { title: "Edit source", resultUrl: "/outputs/e2e/landscape.png", fileName: "landscape.png", status: "complete" } }],
    edges: [], groups: [], viewport: { x: 20, y: 20, scale: .8 }
  })));
  const fixture = await openFixture(page, { count: 1, settings: { falKeyConfigured, ...settings, userPreferences: { imageEditorModel: model } } });
  await page.locator('[data-node-card-id="edit-source"] img').first().dblclick();
  await page.getByRole("button", { name: `Draw and edit with ${model}`, exact: true }).click();
  await selectSourceDraft(page);
  return { ...fixture, editor: page.getByRole("dialog", { name: "Image Edit", exact: true }) };
}
const alpha = (canvas, x, y) => canvas.evaluate((element, p) => element.getContext("2d").getImageData(Math.floor(element.width * p.x), Math.floor(element.height * p.y), 1, 1).data[3], { x, y });
async function move(page, editor, x, y, click = false, modifier) {
  const box = await editor.locator(".ies-surface").boundingBox();
  if (modifier) await page.keyboard.down(modifier);
  await page.mouse.move(box.x + box.width * x, box.y + box.height * y);
  if (click) await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
  if (modifier) await page.keyboard.up(modifier);
}

test("object hover, modifiers, undo, prompt selection and exported edit mask", async ({ page }, testInfo) => {
  const { editor, errors } = await openEditor(page);
  const calls = []; let editForm;
  await page.route("**/api/node/image-objects", async route => {
    const body = route.request().postDataJSON(); calls.push(body);
    await route.fulfill({ json: { masks: body.point ? [{ id: "missed", width: 10, height: 10, runs: [75, 1], area: 1 }] : body.prompt ? [masks[1]] : masks } });
  });
  await page.route("**/api/node/edit-image", async route => {
    const req = route.request();
    editForm = await new Response(req.postDataBuffer(), { headers: { "content-type": req.headers()["content-type"] } }).formData();
    await route.fulfill({ json: { item: { url: "/outputs/e2e/edited.png", fileName: "edited.png", type: "image", provider: "fal.ai" } } });
  });
  await expect(editor.getByRole("group", { name: "SAM 2 settings" })).toHaveCount(0);
  await editor.getByRole("button", { name: "Object Selection", exact: true }).click();
  expect(calls).toHaveLength(0);
  await expect(editor.getByLabel("Sampling density", { exact: true })).not.toBeVisible();
  await expandSection(editor, "Detection settings");
  await expect(editor.getByLabel("Sampling density", { exact: true })).toHaveValue("32");
  await expect(editor.getByLabel("Confidence threshold", { exact: true })).toHaveValue("0.75");
  await editor.getByRole("button", { name: "Scan image for objects", exact: true }).click();
  await expect(editor.getByText("2 objects ready.", { exact: false })).toBeVisible();
  await expect(editor.getByRole("group", { name: "SAM 2 settings" })).toBeVisible();
  const selection = editor.getByLabel("Selection canvas"), hover = editor.getByLabel("Object hover preview");
  await move(page, editor, .2, .3);
  await expect.poll(() => alpha(hover, .2, .3)).toBe(255);
  expect(await alpha(selection, .2, .3)).toBe(0);
  await move(page, editor, .2, .3, true);
  await expect.poll(() => alpha(selection, .2, .3)).toBe(255);
  await move(page, editor, .7, .3, true, "Shift");
  await expect.poll(() => alpha(selection, .7, .3)).toBe(255);
  expect(await alpha(selection, .2, .3)).toBe(255);
  await move(page, editor, .2, .3, true, "Alt");
  await expect.poll(() => alpha(selection, .2, .3)).toBe(0);
  await editor.getByRole("button", { name: "Undo stroke", exact: true }).click();
  await expect.poll(() => alpha(selection, .2, .3)).toBe(255);
  await editor.getByRole("button", { name: "Redo stroke", exact: true }).click();
  await expect.poll(() => alpha(selection, .2, .3)).toBe(0);
  await editor.getByRole("button", { name: "Object Selection", exact: true }).click();
  expect(calls).toHaveLength(1);
  const previewMode = editor.getByRole("group", { name: "Preview mode", exact: true });
  await previewMode.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(editor.getByAltText("Original comparison image")).toBeVisible();
  await expect(editor.getByRole("slider", { name: "Compare divider", exact: true })).toBeVisible();
  await previewMode.getByRole("button", { name: "Edit", exact: true }).click();
  expect(await alpha(selection, .7, .3)).toBe(255);
  const surface = editor.locator(".ies-surface");
  const beforeZoom = await surface.boundingBox();
  await move(page, editor, .55, .75);
  await page.mouse.wheel(0, -110);
  await expect.poll(async () => (await surface.boundingBox()).width).toBeGreaterThan(beforeZoom.width);
  const zoomed = await surface.boundingBox();
  expect(Math.abs(zoomed.x + zoomed.width * .55 - beforeZoom.x - beforeZoom.width * .55)).toBeLessThan(2);
  expect(Math.abs(zoomed.y + zoomed.height * .75 - beforeZoom.y - beforeZoom.height * .75)).toBeLessThan(2);
  await page.mouse.wheel(0, 110);
  await expect.poll(async () => (await surface.boundingBox()).width).toBeCloseTo(beforeZoom.width, 1);
  await page.mouse.wheel(0, -110);
  await expect.poll(async () => (await surface.boundingBox()).width).toBeGreaterThan(beforeZoom.width);
  await move(page, editor, .55, .75, true, "Shift");
  await expect.poll(() => calls.length).toBe(2);
  await expect.poll(() => alpha(selection, .55, .75)).toBe(255);
  expect(calls[1].point.x).toBeCloseTo(.55, 2);
  if (!await editor.getByLabel("Object selection prompt").isVisible()) await editor.getByRole("button", { name: "Object Selection", exact: true }).click();
  await editor.getByLabel("Object selection prompt").fill("the jacket");
  await editor.getByRole("button", { name: "Select", exact: true }).click();
  await expect(editor.getByText("Selected 1 matching regions.", { exact: false })).toBeVisible();
  expect(calls[2].prompt).toBe("the jacket");
  await expect.poll(() => alpha(selection, .55, .75)).toBe(0);
  expect(await alpha(selection, .7, .3)).toBe(255);
  await page.screenshot({ path: testInfo.outputPath("object-selection.png") });
  await editor.getByLabel("Edit prompt").fill("Make it blue");
  await editor.getByRole("button", { name: "Generate Edit", exact: true }).click();
  await expect.poll(() => Boolean(editForm)).toBe(true);
  const { data, info } = await sharp(Buffer.from(await editForm.get("selection").arrayBuffer())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixel = (x, y) => data[(Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) * 4 + 3];
  expect(pixel(.7, .3)).toBe(255); expect(pixel(.2, .3)).toBe(0);
  expect(calls).toHaveLength(3);
  expect(errors).toEqual([]);
});

test("saved selection and moved box restore after closing without rescanning", async ({ page }) => {
  const { editor } = await openEditor(page);
  let state = null, paid = 0;
  await page.route("**/api/node/image-object-cache", async route => {
    const body = route.request().postDataJSON();
    if (body.draftState) { state = body.draftState; return route.fulfill({ json: { saved: true } }); }
    return route.fulfill({ json: { entries: [], draftState: state } });
  });
  await page.route("**/api/node/image-objects", async route => { paid++; await route.fulfill({ json: { masks: [masks[0]] } }); });
  if (!await editor.getByLabel("Object selection prompt").isVisible()) await editor.getByRole("button", { name: "Object Selection", exact: true }).click();
  await editor.getByLabel("Object selection prompt").fill("red jacket");
  await editor.getByLabel("Edit prompt").fill("Make the jacket green");
  await editor.getByRole("button", { name: "Select", exact: true }).click();
  await expect.poll(() => alpha(editor.getByLabel("Selection canvas"), .2, .3)).toBe(255);
  await editor.getByRole("button", { name: "Done", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await page.getByRole("button", { name: "Draw and edit with Flux 3", exact: true }).click();
  await selectSourceDraft(page);
  await expect(editor.getByText("Saved selections and boxes restored.")).toBeVisible();
  await expect(editor.getByLabel("Edit prompt")).toHaveValue("Make the jacket green");
  await expect.poll(() => alpha(editor.getByLabel("Selection canvas"), .2, .3)).toBe(255);
  await editor.getByRole("button", { name: "Boxes", exact: true }).click();
  await expect(editor.getByLabel("Box description", { exact: true })).toHaveValue("red jacket");
  await expandSection(editor, "Transform");
  await editor.getByLabel("Translate X (%)", { exact: true }).fill("65");
  await editor.getByRole("button", { name: "Done", exact: true }).click();
  await expect.poll(() => state.marks.find(mark => mark.layer === "boxes")?.target.x).toBe(.65);
  await expect(editor).toHaveCount(0);
  await page.getByRole("button", { name: "Draw and edit with Flux 3", exact: true }).click();
  await selectSourceDraft(page);
  await expect(editor.getByText("Saved selections and boxes restored.")).toBeVisible();
  await editor.getByRole("button", { name: "Boxes", exact: true }).click();
  await expect(editor.getByLabel("Translate X (%)", { exact: true })).toHaveValue("65");
  expect(paid).toBe(1);
});

test("Image Editor drafts stay with the original node when it is copied", async ({ page }) => {
  const url = "/outputs/e2e/landscape.png";
  const { errors } = await openFixture(page, {
    fixture: {
      projectId: "draft-isolation",
      nodes: [{ id: "original", type: "image", x: 20, y: 20, data: { title: "Original", resultUrl: url, status: "complete" } }],
      edges: [], groups: [], viewport: { x: 20, y: 20, scale: .8 }
    },
    settings: { falKeyConfigured: true, userPreferences: { imageEditorModel: "Flux 3" } }
  });
  const drafts = new Map();
  await page.route("**/api/node/image-object-cache", async route => {
    const { draftScope, draftState, sourceUrl } = route.request().postDataJSON();
    expect(sourceUrl).toBe(url);
    if (draftState) {
      expect(draftScope).toBeTruthy();
      drafts.set(draftScope, draftState);
      await route.fulfill({ json: { saved: true } });
      return;
    }
    await route.fulfill({ json: { entries: [], draftState: drafts.get(draftScope) || null,
      selectionState: { editorDraft: { prompt: "Legacy shared prompt" }, marks: [] } } });
  });

  const original = page.locator('[data-node-card-id="original"]');
  const editor = page.getByRole("dialog", { name: "Image Edit", exact: true });
  const prompt = editor.getByLabel("Edit prompt");
  const folder = editor.locator(".ies-layer-folder");
  const open = async node => {
    await node.locator("img").first().dblclick();
    await page.getByRole("button", { name: "Draw and edit with Flux 3", exact: true }).click();
    await expect(editor.getByRole("button", { name: "Done", exact: true })).toBeEnabled();
  };
  const done = async () => {
    await editor.getByRole("button", { name: "Done", exact: true }).click();
    await expect(editor).toHaveCount(0);
    await page.getByRole("button", { name: "Close preview", exact: true }).click();
  };

  await open(original);
  await expect(prompt).toHaveValue("");
  await editor.getByRole("button", { name: "New layer folder", exact: true }).click();
  await expect(folder).toHaveCount(1);
  await prompt.fill("Original node prompt");
  await done();

  await original.locator(".node-title").click();
  await page.mouse.move(950, 520);
  await page.evaluate(() => {
    const clipboardData = new DataTransfer();
    window.dispatchEvent(new ClipboardEvent("copy", { clipboardData, cancelable: true }));
    window.dispatchEvent(new ClipboardEvent("paste", { clipboardData, cancelable: true }));
  });
  const copy = page.locator('.node-card.image:not([data-node-card-id="original"])');
  await expect(copy).toHaveCount(1);
  await expect(copy.locator("img").first()).toHaveAttribute("data-full-resolution-url", url);
  await open(copy);
  await expect(prompt).toHaveValue("");
  await expect(folder).toHaveCount(0);
  await prompt.fill("Copied node prompt");
  await done();

  await open(original);
  await expect(prompt).toHaveValue("Original node prompt");
  await expect(folder).toHaveCount(1);
  await done();
  await open(copy);
  await expect(prompt).toHaveValue("Copied node prompt");
  await expect(folder).toHaveCount(0);
  expect(drafts.size).toBe(2);
  expect(errors).toEqual([]);
});

test("Save selections and boxes exports selected objects as a tagged Image node", async ({ page }) => {
  const { editor } = await openEditor(page);
  let document;
  await page.route("**/api/node/image-object-cache", route => route.fulfill({ json: { entries: [], saved: true } }));
  await page.route("**/api/node/image-objects", route => route.fulfill({ json: { masks: [masks[0]] } }));
  await page.route("**/api/node/save-image-selection", async route => {
    const req = route.request();
    const form = await new Response(req.postDataBuffer(), { headers: { "content-type": req.headers()["content-type"] } }).formData();
    const { readSelectionMetadata } = await import("../src/imageEditBoxExport.js");
    document = readSelectionMetadata(await form.get("selection").arrayBuffer());
    await route.fulfill({ json: { item: { url: "/outputs/e2e/landscape.png", label: "Image Selection", fileName: "selection.png", type: "image", selectionMetadata: document } } });
  });
  if (!await editor.getByLabel("Object selection prompt").isVisible()) await editor.getByRole("button", { name: "Object Selection", exact: true }).click();
  await editor.getByLabel("Object selection prompt").fill("red jacket");
  await editor.getByRole("button", { name: "Select", exact: true }).click();
  await expect.poll(() => alpha(editor.getByLabel("Selection canvas"), .2, .3)).toBe(255);
  await expandSection(editor, "Save selection draft");
  await editor.getByRole("button", { name: "Save selections and boxes", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(page.locator('[data-node-card-id]')).toHaveCount(2);
  expect(document.boxes[0].tag).toBe("@red-jacket");
  expect(document.boxes[0].sourceMask.area).toBeGreaterThan(0);
});

test("selection failure is visible, preserves draft, and never automatically retries", async ({ page }) => {
  const { editor } = await openEditor(page);
  let calls = 0;
  await page.route("**/api/node/image-objects", async route => { calls++; await route.fulfill({ status: 502, json: { error: "SAM 2 unavailable. Check Fal history." } }); });
  await editor.getByRole("button", { name: "Object Selection", exact: true }).click();
  await editor.getByRole("button", { name: "Scan image for objects", exact: true }).click();
  await expect(editor.getByRole("alert")).toContainText("SAM 2 unavailable");
  await move(page, editor, .2, .3);
  await move(page, editor, .7, .3);
  expect(calls).toBe(1);
});

test("SAM 2 controls only appear in object mode and apply on explicit rescan", async ({ page }) => {
  const { editor } = await openEditor(page);
  const calls = [];
  await page.route("**/api/node/image-objects", async route => { calls.push(route.request().postDataJSON()); await route.fulfill({ json: { masks } }); });
  await editor.getByRole("button", { name: "Object Selection", exact: true }).click();
  await editor.getByRole("button", { name: "Scan image for objects", exact: true }).click();
  await expect(editor.getByText("2 objects ready.", { exact: false })).toBeVisible();
  await expandSection(editor, "Detection settings");
  for (const [label, value] of [["Sampling density", "64"], ["Confidence threshold", "0.70"], ["Stability threshold", "0.80"], ["Minimum region area", "20"]]) {
    await editor.getByLabel(label, { exact: true }).evaluate((element, next) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(element, next);
      element.dispatchEvent(new Event("input", { bubbles: true }));
    }, value);
  }
  expect(calls).toHaveLength(1);
  await editor.getByRole("button", { name: "Scan image for objects", exact: true }).click();
  await expect.poll(() => calls.length).toBe(2);
  expect(calls[1].sam2).toEqual({ pointsPerSide: 64, confidence: .7, stability: .8, minRegionArea: 20 });
  await expect(editor.getByRole("button", { name: "Scan image for objects", exact: true })).toBeEnabled();
  await editor.getByRole("button", { name: "Draw", exact: true }).click();
  await expect(editor.getByRole("group", { name: "SAM 2 settings" })).toHaveCount(0);
});


test("Object Selection converts to a named Move box with its exact mask and no extra SAM call", async ({ page }) => {
  const { editor } = await openEditor(page); let selections = 0, form;
  await page.route("**/api/node/image-objects", async route => { selections++; await route.fulfill({ json: { masks: [masks[0]] } }); });
  await page.route("**/api/node/edit-image", async route => {
    const request = route.request();
    form = await new Response(request.postDataBuffer(), { headers: { "content-type": request.headers()["content-type"] } }).formData();
    await route.fulfill({ json: { item: { url: "/outputs/e2e/edited.png", fileName: "edited.png", type: "image" } } });
  });
  if (!await editor.getByLabel("Object selection prompt").isVisible()) await editor.getByRole("button", { name: "Object Selection", exact: true }).click();
  await editor.getByLabel("Object selection prompt").fill("the red jacket");
  await editor.getByRole("button", { name: "Select", exact: true }).click();
  await expect(editor.getByText("Selected 1 matching regions.", { exact: false })).toBeVisible();
  await editor.getByRole("button", { name: "Boxes", exact: true }).click();
  await expect(editor.getByLabel("Box description", { exact: true })).toHaveValue("the red jacket");
  await expect(editor.getByText("Object selected. Check", { exact: false })).toBeVisible();
  expect(selections).toBe(1);
  await editor.getByRole("button", { name: "Undo stroke" }).click();
  await expect(editor.getByLabel("Box description", { exact: true })).toHaveCount(0);
  await expect.poll(() => alpha(editor.getByLabel("Selection canvas"), .2, .3)).toBe(255);
  await editor.getByRole("button", { name: "Redo stroke" }).click();
  await expandSection(editor, "Transform");
  await editor.getByLabel("Translate X (%)", { exact: true }).fill("65");
  await editor.getByRole("button", { name: "Generate Edit", exact: true }).click();
  await expect.poll(() => Boolean(form)).toBe(true);
  expect(form.get("selection")).toBeNull();
  const objects = JSON.parse(await form.get("boxObjects").text());
  expect(Object.values(objects)[0].area).toBeGreaterThan(0);
  expect(form.get("model")).toBe("Flux 3");
  expect(selections).toBe(1);
});

test("Shift-selected objects stay one named selection through rename, undo and transforms", async ({ page }, testInfo) => {
  const { editor, errors } = await openEditor(page); let selections = 0, form;
  await page.route("**/api/node/image-objects", async route => { selections++; await route.fulfill({ json: { masks } }); });
  await page.route("**/api/node/edit-image", async route => {
    const request = route.request();
    form = await new Response(request.postDataBuffer(), { headers: { "content-type": request.headers()["content-type"] } }).formData();
    await route.fulfill({ json: { item: { url: "/outputs/e2e/edited.png", type: "image" } } });
  });
  await editor.getByRole("button", { name: "Object Selection", exact: true }).click();
  await editor.getByRole("button", { name: "Scan image for objects", exact: true }).click();
  await expect(editor.getByText("2 objects ready.", { exact: false })).toBeVisible();
  await move(page, editor, .2, .3, true);
  await move(page, editor, .7, .3, true, "Shift");
  await editor.getByRole("button", { name: "Boxes", exact: true }).click();
  await expect(editor.getByLabel("Active box").locator("option")).toHaveCount(2);
  await editor.getByRole("button", { name: "Undo stroke" }).click();
  await expect.poll(() => alpha(editor.getByLabel("Selection canvas"), .2, .3)).toBe(255);
  expect(await alpha(editor.getByLabel("Selection canvas"), .7, .3)).toBe(255);
  await editor.getByRole("button", { name: "Redo stroke" }).click();
  await editor.getByLabel("Box description", { exact: true }).fill("People");
  await expect(editor.getByText("Selected regions move together", { exact: false })).toBeVisible();
  await expandSection(editor, "Transform");
  await editor.getByLabel("Translate X (%)", { exact: true }).fill("55");
  await editor.getByLabel("Width (%)", { exact: true }).fill("60");
  await editor.getByLabel(/^Rotation /).fill("20");
  await page.screenshot({ path: testInfo.outputPath("combined-selection.png") });
  await editor.getByRole("button", { name: "Generate Edit", exact: true }).click();
  await expect.poll(() => Boolean(form)).toBe(true);
  const boxes = JSON.parse(form.get("boxes"));
  expect(boxes).toHaveLength(1);
  expect(boxes[0].label).toBe("People");
  expect(boxes[0].target).toMatchObject({ x: .55, w: .6, rotation: 20 });
  const objects = JSON.parse(await form.get("boxObjects").text());
  expect(Object.keys(objects)).toEqual([boxes[0].id]);
  const mask = objects[boxes[0].id];
  const selected = (x, y) => {
    const pixel = Math.floor(y * mask.height) * mask.width + Math.floor(x * mask.width);
    return mask.runs.some((start, i) => i % 2 === 0 && pixel >= start && pixel < start + mask.runs[i + 1]);
  };
  expect(selected(.2, .3)).toBe(true);
  expect(selected(.7, .3)).toBe(true);
  expect(selected(.45, .3)).toBe(false);
  expect(form.get("selection")).toBeNull();
  expect(selections).toBe(1);
  expect(errors).toEqual([]);
});

test("native Flux boxes identify by description without a segmentation request", async ({ page }) => {
  const { editor } = await openEditor(page); let selections = 0, form;
  await page.route("**/api/node/image-objects", route => { selections++; return route.fulfill({ json: { masks: [] } }); });
  await page.route("**/api/node/edit-image", async route => {
    const request = route.request();
    form = await new Response(request.postDataBuffer(), { headers: { "content-type": request.headers()["content-type"] } }).formData();
    await route.fulfill({ json: { item: { url: "/outputs/e2e/edited.png", type: "image" } } });
  });
  await editor.getByRole("button", { name: "Boxes", exact: true }).click();
  await move(page, editor, .2, .2); await page.mouse.down(); await move(page, editor, .4, .4); await page.mouse.up();
  await editor.getByLabel("Box description", { exact: true }).fill("Cat");
  await expandSection(editor, "Transform");
  await editor.getByLabel("Translate X (%)", { exact: true }).fill("65");
  await editor.getByRole("button", { name: "Generate Edit", exact: true }).click();
  await expect.poll(() => Boolean(form)).toBe(true);
  expect(selections).toBe(0);
  expect(form.get("boxObjects")).toBeNull();
  expect(JSON.parse(form.get("boxes"))[0].label).toBe("Cat");
});

test("saved objects survive Continue Editing, reopen, and explicit rescan without losing the selection", async ({ page }, testInfo) => {
  const { editor, errors } = await openEditor(page);
  const saved = new Map(), scans = [], links = [];
  await page.route("**/api/node/image-object-cache", async route => {
    const body = route.request().postDataJSON();
    if (body.targetUrl) {
      links.push(body);
      saved.set(body.targetUrl, (saved.get(body.sourceUrl) || []).map(entry => ({ ...entry, data: { ...entry.data, inherited: true } })));
      return route.fulfill({ json: { inherited: true } });
    }
    return route.fulfill({ json: { entries: saved.get(body.sourceUrl) || [] } });
  });
  await page.route("**/api/node/image-objects", async route => {
    const body = route.request().postDataJSON(); scans.push(body);
    const options = { sam2: body.sam2 };
    const data = { masks: scans.length > 1 ? [masks[1]] : masks, inherited: false };
    saved.set(body.sourceUrl, [{ key: JSON.stringify(options), options, data }]);
    await route.fulfill({ json: data });
  });
  await page.route("**/api/node/edit-image", route => route.fulfill({ json: { item: { url: "/outputs/e2e/edited.png", type: "image" } } }));
  await editor.getByRole("button", { name: "Object Selection", exact: true }).click();
  await editor.getByRole("button", { name: "Scan image for objects", exact: true }).click();
  await expect(editor.getByText("2 objects ready.", { exact: false })).toBeVisible();
  await editor.getByLabel("Edit prompt").fill("Change the colors");
  await editor.getByRole("button", { name: "Generate Edit", exact: true }).click();
  await expect(editor.getByRole("button", { name: "Continue Editing", exact: true })).toBeVisible();
  expect(links).toEqual([{ sourceUrl: "/outputs/e2e/landscape.png", targetUrl: "/outputs/e2e/edited.png" }]);
  await editor.getByRole("button", { name: "Continue Editing", exact: true }).click();
  await expect(editor.getByText("Using scan from before this edit.", { exact: false })).toBeVisible();
  await move(page, editor, .2, .3, true);
  const selection = editor.getByLabel("Selection canvas");
  await expect.poll(() => alpha(selection, .2, .3)).toBe(255);
  await editor.getByRole("button", { name: "Undo stroke", exact: true }).click();
  await expect.poll(() => alpha(selection, .2, .3)).toBe(0);
  await editor.getByRole("button", { name: "Redo stroke", exact: true }).click();
  await expect.poll(() => alpha(selection, .2, .3)).toBe(255);
  expect(scans).toHaveLength(1);
  await page.screenshot({ path: testInfo.outputPath("object-scan-inherited.png") });
  await editor.getByRole("button", { name: "Scan image for objects", exact: true }).click();
  await expect(editor.getByText("1 objects ready.", { exact: false })).toBeVisible();
  await expect(editor.getByText("Using scan from before this edit.", { exact: false })).toHaveCount(0);
  expect(scans).toHaveLength(2); expect(scans[1].rescan).toBe(true);
  expect(await alpha(selection, .2, .3)).toBe(255);
  await editor.getByRole("button", { name: "Discard edits and close image editor", exact: true }).click();
  // Reopen the original: its saved map remains distinct from the edited scan.
  await page.getByRole("button", { name: "Draw and edit with Flux 3", exact: true }).click();
  await selectSourceDraft(page);
  await expect(editor.getByText("Saved scan restored", { exact: false })).toBeVisible();
  await editor.getByRole("button", { name: "Object Selection", exact: true }).click();
  await move(page, editor, .2, .3, true);
  await expect.poll(() => alpha(editor.getByLabel("Selection canvas"), .2, .3)).toBe(255);
  expect(scans).toHaveLength(2);
  expect(errors).toEqual([]);
});

test("a saved scan works without Fal credentials", async ({ page }) => {
  const { editor } = await openEditor(page, false);
  const options = { sam2: { pointsPerSide: 32, confidence: .88, stability: .95, minRegionArea: 100 } };
  let paid = 0;
  await page.route("**/api/node/image-object-cache", route => route.fulfill({ json: { entries: [{ key: JSON.stringify(options), options, data: { masks } }] } }));
  await page.route("**/api/node/image-objects", route => { paid++; return route.fulfill({ status: 400, json: { error: "No key" } }); });
  // Remount so restoration reads the persisted scan with no provider enabled.
  await editor.getByRole("button", { name: "Discard edits and close image editor", exact: true }).click();
  await page.getByRole("button", { name: "Draw and edit with Flux 3", exact: true }).click();
  await selectSourceDraft(page);
  await expect(editor.getByText("Saved scan restored", { exact: false })).toBeVisible();
  await editor.getByRole("button", { name: "Object Selection", exact: true }).click();
  await move(page, editor, .2, .3, true);
  await expect.poll(() => alpha(editor.getByLabel("Selection canvas"), .2, .3)).toBe(255);
  expect(paid).toBe(0);
});

test("box versions rerun their original setup, preserve masks after failure, and restore adjustable boxes", async ({ page }, testInfo) => {
  const { editor, errors } = await openEditor(page); let selections = 0;
  const forms = [];
  await page.route("**/api/node/image-objects", async route => { selections++; await route.fulfill({ json: { masks: [masks[0]] } }); });
  await page.route("**/api/node/edit-image", async route => {
    const request = route.request();
    forms.push(await new Response(request.postDataBuffer(), { headers: { "content-type": request.headers()["content-type"] } }).formData());
    if (forms.length === 2) return route.fulfill({ status: 503, json: { error: "Cleanup attempt failed" } });
    await route.fulfill({ json: { item: { url: `/outputs/e2e/edited-${forms.length}.png`, fileName: `edited-${forms.length}.png`, type: "image" } } });
  });
  if (!await editor.getByLabel("Object selection prompt").isVisible()) await editor.getByRole("button", { name: "Object Selection", exact: true }).click();
  await editor.getByLabel("Object selection prompt").fill("pizza box");
  await editor.getByRole("button", { name: "Select", exact: true }).click();
  await expect(editor.getByText("Selected 1 matching regions.", { exact: false })).toBeVisible();
  await editor.getByRole("button", { name: "Boxes", exact: true }).click();
  await expandSection(editor, "Transform");
  await editor.getByLabel("Translate X (%)", { exact: true }).fill("70");
  await editor.getByLabel("Edit resolution").selectOption("4K");
  await editor.getByLabel("Edit prompt").fill("Move the pizza box; repair the tabletop where it was.");
  await editor.getByRole("button", { name: "Generate Edit", exact: true }).click();
  await expect(editor.getByRole("button", { name: "Rerun Box Edit", exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("box-rerun.png") });
  await editor.getByRole("button", { name: "Rerun Box Edit", exact: true }).click();
  await expect(editor.getByRole("alert")).toContainText("Cleanup attempt failed");
  await expect(editor.getByLabel("Layers", { exact: true })).toHaveValue("0");
  expect(forms).toHaveLength(2);
  await editor.getByRole("button", { name: "Rerun Box Edit", exact: true }).click();
  await expect(editor.getByLabel("Layers", { exact: true })).toHaveValue("1");
  await editor.getByRole("button", { name: "Adjust Boxes", exact: true }).click();
  await expect(editor.getByLabel("Box description", { exact: true })).toHaveValue("pizza box");
  await expect(editor.getByLabel("Translate X (%)", { exact: true })).toHaveValue("70");
  await expect(editor.getByLabel("Edit resolution")).toHaveValue("4K");
  await expect(editor.getByLabel("Edit prompt")).toHaveValue(forms[0].get("prompt"));
  await expandSection(editor, "Transform");
  await editor.getByLabel("Translate X (%)", { exact: true }).fill("80");
  await editor.getByLabel("Edit prompt").fill("Move farther right.");
  await editor.getByRole("button", { name: "Generate Edit", exact: true }).click();
  await expect(editor.getByLabel("Layers", { exact: true })).toHaveValue("2");
  await editor.getByRole("button", { name: "Continue Editing", exact: true }).click();
  await expect(editor.getByLabel("Edit prompt")).toHaveValue("");
  await editor.getByLabel("Layers", { exact: true }).selectOption("0");
  await editor.getByRole("button", { name: "Rerun Box Edit", exact: true }).click();
  await expect(editor.getByLabel("Layers", { exact: true })).toHaveValue("3");
  expect(forms).toHaveLength(5);
  for (const form of [forms[1], forms[2], forms[4]]) {
    for (const key of ["sourceUrl", "boxes", "prompt", "resolution", "quality", "model", "provider"]) expect(form.get(key)).toBe(forms[0].get(key));
    expect(await form.get("boxObjects").text()).toBe(await forms[0].get("boxObjects").text());
  }
  expect(new Set(forms.map(form => form.get("requestId"))).size).toBe(5);
  expect(JSON.parse(forms[3].get("boxes"))[0].target.x).toBe(.8);
  expect(selections).toBe(1);
  await editor.getByLabel("Layers", { exact: true }).selectOption("-1");
  await expect(editor.getByAltText("Original image", { exact: true })).toHaveAttribute("src", "/outputs/e2e/edited-4.png");
  await expect(editor.getByLabel("Edit prompt")).toHaveValue("");
  expect(errors).toEqual([]);
});

async function expandSection(editor, title) {
  const summary = editor.locator("summary").filter({ hasText: new RegExp(`^${title}$`) });
  if (await summary.evaluate(element => !element.parentElement.open)) await summary.click();
}


test("Nano Banana 3 uses the selected provider for scans, prompted masks, boxes, and editing without Fal", async ({ page }) => {
  const model = "Nano Banana 3";
  const { editor, errors } = await openEditor(page, false, model, { kreaApiKeyConfigured: true, modelProviderPreferences: { imageGeneration: "krea" } });
  await page.route("**/api/health", route => route.fulfill({ json: { routes: { nanoBanana3: true, nanoBanana3ObjectSelection: true } } }));
  const calls = [];
  let boxNames = 0, form;
  await page.route("**/api/node/identify-image-box", route => { boxNames++; return route.fulfill({ json: { label: "Other model" } }); });
  await page.route("**/api/node/image-objects", async route => {
    const query = route.request().postDataJSON();
    calls.push(query);
    await route.fulfill({ json: { model, provider: "Krea", masks: query.point || query.prompt ? [masks[1]] : masks } });
  });
  await page.route("**/api/node/edit-image", async route => {
    const request = route.request();
    form = await new Response(request.postDataBuffer(), { headers: { "content-type": request.headers()["content-type"] } }).formData();
    await route.fulfill({ json: { item: { url: "/outputs/e2e/edited.png", type: "image", provider: "Krea" } } });
  });
  await editor.getByRole("button", { name: "Object Selection", exact: true }).click();
  expect(calls).toHaveLength(0);
  await expect(editor.getByText("Object selection uses Nano Banana 3 through Krea.")).toBeVisible();
  await editor.getByRole("combobox", { name: "Full-image scan model", exact: true }).selectOption("Nano Banana 3");
  await expect(editor.getByText("Detection settings")).toHaveCount(0);
  await editor.getByRole("button", { name: "Scan image for objects", exact: true }).click();
  await expect(editor.getByText("2 objects ready.", { exact: false })).toBeVisible();
  await move(page, editor, .5, .5, true);
  await expect.poll(() => calls.length).toBe(2);
  await expect(editor.getByText("No object found here.", { exact: false })).toBeVisible();
  await editor.getByLabel("Object selection prompt").fill("lamp");
  await editor.getByRole("button", { name: "Select", exact: true }).click();
  await expect(editor.getByText("Selected 1 matching regions.", { exact: false })).toBeVisible();
  await editor.getByRole("button", { name: "Undo stroke", exact: true }).click();
  await editor.getByRole("button", { name: "Boxes", exact: true }).click();
  await move(page, editor, .05, .1); await page.mouse.down(); await move(page, editor, .36, .47); await page.mouse.up();
  await editor.getByRole("button", { name: "Select object", exact: true }).click();
  await expect(editor.getByText("Object selected. Check the highlighted shape.")).toBeVisible();
  expect(calls).toHaveLength(3);
  await editor.getByRole("button", { name: "Reselect object", exact: true }).click();
  await expect.poll(() => calls.length).toBe(4);
  await expect(editor.getByRole("button", { name: "Reselect object", exact: true })).toBeVisible();
  await editor.getByLabel("Edit prompt").fill("Move the selected object and repair the background");
  await editor.getByRole("button", { name: "Generate Edit", exact: true }).click();
  await expect.poll(() => form?.get("model")).toBe(model);
  expect(form.get("provider")).toBe("krea");
  expect(form.get("boxObjects")).not.toBeNull();
  expect(calls[0].rescan).toBe(true);
  expect(calls[1].point.x).toBeCloseTo(.5, 1);
  expect(calls[2].prompt).toBe("lamp");
  expect(calls[3].box.x).toBeCloseTo(.2, 1);
  expect(calls[3].rescan).toBe(true);
  for (const call of calls) expect(call).toMatchObject({ scanModel: model, scanProvider: "krea" });
  expect(calls.every(call => call.sam2 === undefined)).toBe(true);
  expect(boxNames).toBe(0);
  expect(errors).toEqual([]);
});


test("the segmentation picker keeps SAM scans and Boxes independent of the edit model", async ({ page }) => {
  const { editor, errors } = await openEditor(page, true, "Nano Banana 3", {
    kreaApiKeyConfigured: true, modelProviderPreferences: { imageGeneration: "krea" }
  });
  await page.route("**/api/health", route => route.fulfill({ json: { routes: { nanoBanana3: true, nanoBanana3ObjectSelection: true } } }));
  const calls = [];
  let editForm;
  await page.route("**/api/node/image-objects", async route => {
    const query = route.request().postDataJSON();
    calls.push(query);
    await route.fulfill({ json: { masks: query.scanModel ? [masks[0]] : [masks[1]] } });
  });
  await page.route("**/api/node/edit-image", async route => {
    const request = route.request();
    editForm = await new Response(request.postDataBuffer(), { headers: { "content-type": request.headers()["content-type"] } }).formData();
    await route.fulfill({ json: { item: { url: "/outputs/e2e/edited.png", type: "image", provider: "Krea" } } });
  });
  const activateSelection = () => editor.getByRole("button", { name: "Object Selection", exact: true }).click();
  const scan = editor.getByRole("button", { name: "Scan image for objects", exact: true });
  const picker = editor.getByRole("combobox", { name: "Segmentation model", exact: true });
  const scanPicker = editor.getByRole("combobox", { name: "Full-image scan model", exact: true });
  const selection = editor.getByLabel("Selection canvas");
  const hover = editor.getByLabel("Object hover preview");
  await activateSelection();
  await expect(picker).toHaveValue("Nano Banana 3");
  await expect(scanPicker.locator("option")).toHaveText(["SAM 2", "Nano Banana 3"]);
  await expect(scanPicker).toHaveValue("SAM 2");
  await scan.click();
  await expect(editor.getByText("1 objects ready.", { exact: false })).toBeVisible();
  expect(calls[0]).toMatchObject({ sam2: { pointsPerSide: 32 }, rescan: true });
  expect(calls[0].scanModel).toBeUndefined();
  await move(page, editor, .7, .3, true);
  await expect.poll(() => alpha(selection, .7, .3)).toBe(255);

  await picker.selectOption("SAM 3.1");
  await expect(scanPicker).toHaveValue("SAM 2");
  expect(calls).toHaveLength(1);
  await scanPicker.selectOption("Nano Banana 3");
  await expect(editor.getByText("Detection settings")).toHaveCount(0);
  await move(page, editor, .7, .3);
  await expect.poll(() => alpha(hover, .7, .3)).toBe(0);
  expect(await alpha(selection, .7, .3)).toBe(255);
  await scan.click();
  await expect.poll(() => calls[1]).toMatchObject({ scanModel: "Nano Banana 3", scanProvider: "krea", rescan: true });
  await expect(editor.getByText("1 objects ready.", { exact: false })).toBeVisible();
  expect(calls[1].sam2).toBeUndefined();

  await scanPicker.selectOption("SAM 2");
  await expect(editor.getByText("Saved scan restored", { exact: false })).toBeVisible();
  await move(page, editor, .7, .3);
  await expect.poll(() => alpha(hover, .7, .3)).toBe(255);
  await scanPicker.selectOption("Nano Banana 3");
  await move(page, editor, .2, .3);
  await expect.poll(() => alpha(hover, .2, .3)).toBe(255);
  expect(calls).toHaveLength(2);
  expect(await alpha(selection, .7, .3)).toBe(255);
  await editor.getByRole("button", { name: "Undo stroke", exact: true }).click();

  await editor.getByRole("button", { name: "Boxes", exact: true }).click();
  await move(page, editor, .55, .1); await page.mouse.down(); await move(page, editor, .85, .48); await page.mouse.up();
  await editor.getByLabel("Box description", { exact: true }).fill("Lamp");
  await editor.getByRole("button", { name: "Select object", exact: true }).click();
  await expect(editor.getByText("Object selected. Check the highlighted shape.")).toBeVisible();
  expect(calls[2].prompt).toBe("Lamp");
  expect(calls[2].scanModel).toBeUndefined();
  await editor.getByLabel("Edit prompt").fill("Relight the object");
  await editor.getByRole("button", { name: "Generate Edit", exact: true }).click();
  await expect.poll(() => editForm?.get("model")).toBe("Nano Banana 3");
  expect(editForm.get("provider")).toBe("krea");
  expect(editForm.get("boxObjects")).not.toBeNull();
  await expect(editor.getByRole("button", { name: "Continue Editing", exact: true })).toBeVisible();

  await editor.getByRole("button", { name: "Discard edits and close image editor", exact: true }).click();
  await page.getByRole("button", { name: "Draw and edit with Nano Banana 3", exact: true }).click();
  await selectSourceDraft(page);
  await activateSelection();
  await expect(picker).toHaveValue("SAM 3.1");
  await expect(scanPicker).toHaveValue("Nano Banana 3");
  expect(calls).toHaveLength(3);
  expect(errors).toEqual([]);
});


test("a saved SAM 3.1 grid scan preference opens with SAM 2", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("newtnode-image-editor-scan-model", "SAM 3.1"));
  const { editor } = await openEditor(page, true, "Nano Banana 3", { modelProviderPreferences: { imageGeneration: "fal" } });
  await editor.getByRole("button", { name: "Object Selection", exact: true }).click();
  await expect(editor.getByRole("combobox", { name: "Segmentation model", exact: true })).toHaveValue("Nano Banana 3");
  await expect(editor.getByRole("combobox", { name: "Full-image scan model", exact: true })).toHaveValue("SAM 2");
});
