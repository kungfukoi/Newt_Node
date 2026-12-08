import { test, expect } from "@playwright/test";
import { openFixture } from "./helpers.mjs";

test("a timed-out Save As picker preserves the draft and allows a retry", async ({ page }) => {
  const fixture = {
    viewport: { x: 280, y: 100, scale: 0.9 },
    nodes: [{ id: "picker-draft", type: "plainText", x: 40, y: 60, data: { title: "Notes", text: "Keep this edit" } }],
    edges: [], groups: []
  };
  const { errors, requests } = await openFixture(page, { fixture, uiState: { nodePaletteCollapsed: false } });
  const file = page.getByRole("toolbar", { name: "Project controls" }).getByRole("button", { name: "File", exact: true });
  const openSaveAs = async () => {
    await file.click();
    await page.getByRole("menuitem", { name: /^Save As/ }).click({ timeout: 10_000 });
  };
  let pickerStarted = false;
  let releasePicker;
  const releaseTimeout = new Promise(resolve => { releasePicker = resolve; });
  await page.route("**/api/system/select-folder", async route => {
    pickerStarted = true;
    await releaseTimeout;
    await route.fulfill({ status: 500, json: { error: "Windows file dialog timed out." } });
  }, { times: 1 });
  await openSaveAs();
  try {
    await expect.poll(() => pickerStarted).toBe(true);
    await expect(page.getByText(/Waiting for the folder picker/)).toBeVisible();
    await expect(page.locator('[data-node-card-id="picker-draft"]')).toBeVisible();
    expect(requests.some(({ path, method }) => path === "/api/saved-workflows" && method === "POST")).toBe(false);
  } finally {
    releasePicker();
  }
  await expect(page.getByText(/The folder picker timed out/)).toBeVisible();
  const draft = await page.evaluate(() => JSON.parse(sessionStorage.getItem("seedance-node-editor-draft-v1")));
  expect(draft.nodes.find(node => node.id === "picker-draft").data.text).toBe("Keep this edit");

  const save = page.waitForRequest(request => request.url().endsWith("/api/saved-workflows") && request.method() === "POST", { timeout: 15_000 });
  await openSaveAs();
  expect((await save).postDataJSON().nodes.find(node => node.id === "picker-draft").data.text).toBe("Keep this edit");
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem("seedance-node-editor-draft-v1"))?.projectId)).toBe("fixture-clone");
  await expect(page.getByText(/The folder picker timed out/)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("opt-in diagnostics show a waiting picker and its eventual timeout", async ({ page }) => {
  await openFixture(page, { count: 1 });
  let enabled = false;
  let windowsPicker = { active: { mode: "folder", elapsedMs: 2_000 }, last: null };
  await page.route("**/api/system/performance-diagnostics", async route => {
    if (route.request().method() === "POST") enabled = route.request().postDataJSON().enabled;
    await route.fulfill({ json: { enabled, ...(enabled ? { work: { windowsPicker } } : {}) } });
  });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Diagnostics", exact: true }).click();
  const optIn = page.getByRole("checkbox", { name: "Collect diagnostics (10 minutes)" });
  await expect(page.getByText("Windows file picker", { exact: true })).toHaveCount(0);
  await optIn.click();
  await expect(page.getByText("Waiting 2 s", { exact: true })).toBeVisible();
  windowsPicker = { active: null, last: { mode: "folder", outcome: "timed-out", elapsedMs: 120_000 } };
  await page.getByRole("button", { name: "Refresh diagnostics" }).click();
  await expect(page.getByText("Last: timed out (120 s)", { exact: true })).toBeVisible();
  await optIn.click();
  await expect(page.getByText("Windows file picker", { exact: true })).toHaveCount(0);
});
