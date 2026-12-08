import { gzipSync } from "node:zlib";
import { test, expect } from "@playwright/test";
import { canvasFixture } from "./fixtures.mjs";
import { openFixture } from "./helpers.mjs";

function watchThree(page) {
  const requests = [];
  page.on("request", (request) => {
    if (/\/assets\/vendor-three-[^/]+\.js$/.test(new URL(request.url()).pathname)) requests.push(request.url());
  });
  return requests;
}

test("a legacy compressed draft reopens without loading the 3D engine", async ({ page }) => {
  const fixture = canvasFixture({ count: 1 });
  fixture.nodes[0].data.referenceNotes = "legacy backup ".repeat(85_000);
  const legacy = { newtDraftGzipV1: gzipSync(JSON.stringify(fixture)).toString("base64") };
  const threeRequests = watchThree(page);
  await page.addInitScript((draft) => {
    const key = "seedance-node-editor-draft-v1";
    if (!sessionStorage.getItem(key)) sessionStorage.setItem(key, JSON.stringify(draft));
  }, legacy);

  const { errors } = await openFixture(page, { fixture, restoreWorkspace: true });
  await expect(page.locator(`.react-flow__node[data-id="${fixture.nodes[0].id}"]`)).toBeVisible();
  expect(threeRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test("opening a saved Frame It node loads the 3D engine on demand", async ({ page }) => {
  const fixture = canvasFixture({ count: 1, scale: 0.8 });
  fixture.nodes[0] = { ...fixture.nodes[0], type: "frameIt", data: { title: "Frame It" } };
  const threeRequests = watchThree(page);
  const response = page.waitForResponse((entry) => /\/assets\/vendor-three-[^/]+\.js$/.test(new URL(entry.url()).pathname));
  const { errors } = await openFixture(page, { fixture });

  expect((await response).ok()).toBe(true);
  await expect(page.getByRole("button", { name: "Shot View", exact: true })).toBeVisible();
  await expect(page.locator(".frame-it-stage canvas")).toBeVisible();
  expect(threeRequests).toHaveLength(1);
  expect(errors).toEqual([]);
});
