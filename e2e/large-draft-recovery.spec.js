import { test, expect } from "@playwright/test";
import { canvasFixture } from "./fixtures.mjs";
import { openFixture } from "./helpers.mjs";

test("a large canvas reopens from the browser database with server recovery offline", async ({ page }) => {
  const fixture = canvasFixture({ count: 256 });
  for (const node of fixture.nodes) node.data.referenceNotes = node.id + "x".repeat(72 * 1024);
  const uiState = { workspaceMode: "nodes", draft: fixture };
  await openFixture(page, { fixture, restoreWorkspace: true, uiState });
  const pointer = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("newt.workspace-recovery")));
  await expect.poll(async () => (await pointer())?.indexedDraft).toBe(true);
  const first = await pointer();
  expect(JSON.stringify(first).length).toBeLessThan(10000);
  await page.route("**/api/ui-state**", route => route.abort());
  await page.reload();
  await expect(page.locator(".react-flow__node")).toHaveCount(256);
  await expect.poll(async () => (await pointer())?.sessionId).not.toBe(first.sessionId);
  const restored = await page.evaluate(async () => {
    const id = JSON.parse(sessionStorage.getItem("newt.workspace-recovery")).sessionId;
    const db = await new Promise(resolve => {
      const req = indexedDB.open("newt-workspace-drafts");
      req.onsuccess = () => resolve(req.result);
    });
    const row = await new Promise(resolve => {
      const req = db.transaction("drafts").objectStore("drafts").get(id);
      req.onsuccess = () => resolve(req.result);
    });
    db.close();
    const draft = JSON.parse(row.raw);
    return { nodes: draft.nodes.length, edges: draft.edges.length, intact: draft.nodes.every(n => n.data.referenceNotes === n.id + "x".repeat(72 * 1024)) };
  });
  expect(restored).toEqual({ nodes: 256, edges: fixture.edges.length, intact: true });
});
