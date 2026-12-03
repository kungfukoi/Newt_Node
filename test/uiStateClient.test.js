import test from "node:test";
import assert from "node:assert/strict";

test("workspace recovery preserves the current window draft, serializes saves and surfaces failures", async t => {
  const previous = { window: globalThis.window, fetch: globalThis.fetch };
  t.after(() => { globalThis.window = previous.window; globalThis.fetch = previous.fetch; });
  const store = new Map();
  const memory = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  globalThis.window = { location: { hostname: "localhost", port: "3336" }, sessionStorage: memory, localStorage: { getItem: () => null, setItem() {} } };
  const puts = []; let fail = false;
  globalThis.fetch = async (url, opts = {}) => {
    if (opts.method === "PUT") { if (fail) throw new Error("offline"); puts.push(JSON.parse(opts.body)); return Response.json({ ok: true }); }
    return Response.json({ revision: 0, state: { workspaceMode: "nodes", draft: { nodes: [], edges: [], projectName: "Demo" } } });
  };
  const ui = await import("../src/uiState.js");
  await ui.loadUiState();
  assert.equal(ui.uiGet("workspaceMode"), "nodes");
  assert.equal(JSON.parse(store.get("seedance-node-editor-draft-v1")).projectName, "Demo");
  store.set("seedance-node-editor-draft-v1", JSON.stringify({ nodes: [], edges: [], projectName: "Mine" }));
  await ui.loadUiState();
  ui.uiSet("workspaceMode", "video");
  await ui.saveNow();
  assert.equal(puts.at(-1).state.draft.projectName, "Mine");
  const firstRevision = puts.at(-1).revision;
  await Promise.all([ui.saveNow(), ui.saveNow()]);
  assert.ok(puts.at(-1).revision > firstRevision);
  fail = true; await ui.saveNow(); assert.match(ui.uiSaveStatus(), /could not be saved/);
  fail = false; await ui.saveNow(); assert.equal(ui.uiSaveStatus(), "");
});

function quotaStorage(limit) {
  const entries = new Map();
  return {
    getItem: key => entries.get(key) ?? null,
    setItem(key, value) {
      const others = [...entries].reduce((sum, [name, raw]) => sum + (name === key ? 0 : raw.length), 0);
      if (others + value.length > limit) throw new Error("QuotaExceededError");
      entries.set(key, value);
    }
  };
}

test("a multi-megabyte graph restores from either compressed browser copy while offline", async t => {
  const originalWindow = globalThis.window, originalFetch = globalThis.fetch;
  t.after(() => { globalThis.window = originalWindow; globalThis.fetch = originalFetch; });
  const sessionStorage = quotaStorage(100000), localStorage = quotaStorage(100000);
  globalThis.window = { location: { hostname: "localhost", port: "3336" }, sessionStorage, localStorage };
  let request;
  globalThis.fetch = async (url, opts = {}) => {
    if (opts.method === "PUT") request = JSON.parse(opts.body);
    return Response.json({ state: {} });
  };
  const ui = await import("../src/uiState.js?compressed");
  const draft = { nodes: [{ id: "panel", data: { prompt: "wide shot 🎬 ".repeat(400000) } }], edges: [] };
  ui.uiMirrorDraft(JSON.stringify(draft));
  assert.equal(ui.uiSaveStatus(), "");
  assert.ok(JSON.parse(sessionStorage.getItem("seedance-node-editor-draft-v1")).newtDraftGzipV1);
  assert.ok(JSON.parse(localStorage.getItem("newt.workspace-recovery")).state.draft.newtDraftGzipV1);
  assert.equal(await ui.saveNow(), true);
  assert.deepEqual(request.state.draft, draft);
  globalThis.fetch = async () => { throw new Error("offline"); };
  globalThis.window.localStorage = quotaStorage(0);
  const sameTab = await import("../src/uiState.js?compressed-tab");
  await sameTab.loadUiState();
  assert.deepEqual(sameTab.uiGet("draft"), draft);
  globalThis.window.localStorage = localStorage;
  globalThis.window.sessionStorage = quotaStorage(0);
  const newTab = await import("../src/uiState.js?compressed-shared");
  await newTab.loadUiState();
  assert.deepEqual(newTab.uiGet("draft"), draft);
});

test("large drafts use one tab copy and recover from the correct server slot after exceeding browser quota", async t => {
  const originalWindow = globalThis.window, originalFetch = globalThis.fetch;
  t.after(() => { globalThis.window = originalWindow; globalThis.fetch = originalFetch; });
  const sessionStorage = quotaStorage(5000), localStorage = quotaStorage(5000);
  globalThis.window = { location: { hostname: "localhost", port: "3336" }, sessionStorage, localStorage };
  const slots = new Map();
  let requestedId;
  globalThis.fetch = async (url, opts = {}) => {
    if (opts.method === "PUT") {
      const body = JSON.parse(opts.body);
      slots.set(body.sessionId, { ...body, updatedAt: Date.now() });
      return Response.json({ ok: true });
    }
    requestedId = new URL(url, "http://localhost").searchParams.get("sessionId");
    return Response.json(slots.get(requestedId) || { state: {} });
  };
  const ui = await import("../src/uiState.js?quota");
  await ui.loadUiState();
  const draft = { nodes: [], edges: [], projectName: "a".repeat(3000) };
  ui.uiMirrorDraft(JSON.stringify(draft));
  assert.equal(ui.uiSaveStatus(), "");
  assert.deepEqual(JSON.parse(sessionStorage.getItem("seedance-node-editor-draft-v1")), draft);
  assert.ok(sessionStorage.getItem("newt.workspace-recovery").length < 300);
  assert.deepEqual(JSON.parse(localStorage.getItem("newt.workspace-recovery")).state.draft, draft);
  const oversized = { ...draft, projectName: "b".repeat(6000) };
  ui.uiMirrorDraft(JSON.stringify(oversized));
  assert.match(ui.uiSaveStatus(), /browser backup/);
  assert.equal(await ui.saveNow(), true);
  assert.equal(ui.uiSaveStatus(), "");
  const tabId = JSON.parse(sessionStorage.getItem("newt.workspace-recovery")).sessionId;
  const nextWindow = await import("../src/uiState.js?reload");
  await nextWindow.loadUiState();
  assert.equal(requestedId, tabId);
  assert.deepEqual(nextWindow.uiGet("draft"), oversized);
  await nextWindow.saveNow();
  assert.equal(slots.size, 2);
});

test("a blocked tab store still permits shared browser backup and server recovery", async t => {
  const originalWindow = globalThis.window, originalFetch = globalThis.fetch;
  t.after(() => { globalThis.window = originalWindow; globalThis.fetch = originalFetch; });
  const localStorage = quotaStorage(5000);
  globalThis.window = { location: { hostname: "localhost", port: "3336" }, sessionStorage: quotaStorage(0), localStorage };
  globalThis.fetch = async () => Response.json({ ok: true });
  const ui = await import("../src/uiState.js?blocked-tab");
  await ui.loadUiState();
  const draft = { nodes: [], edges: [], projectName: "Latest" };
  ui.uiMirrorDraft(JSON.stringify(draft));
  assert.equal(ui.uiSaveStatus(), "");
  assert.deepEqual(JSON.parse(localStorage.getItem("newt.workspace-recovery")).state.draft, draft);
  assert.equal(await ui.saveNow(), true);
});
