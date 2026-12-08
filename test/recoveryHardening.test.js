import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { registerUiStateRoutes } from "../server/ui-state.js";
import { createRemoteVideoJobs } from "../server/remote-video-jobs.js";
import { createHistoryStore } from "../server/history-store.js";
import { createProjectOutputStore } from "../server/project-output-store.js";
import { readPackageOutputItems, writePackageOutputRecord } from "../server/project-output-package.js";
import { remoteVideoScope } from "../src/remoteVideoJobs.js";

async function fixture(t) {
  const directory = await mkdtemp(path.join(tmpdir(), "newt-recovery-hardening-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

function response() {
  return { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
}

test("workspace recovery preserves a corrupt primary and a healthy last-known-good copy", async t => {
  const dataDir = await fixture(t);
  const routes = {};
  registerUiStateRoutes({ get: (_path, fn) => routes.get = fn, put: (_path, fn) => routes.put = fn }, { dataDir });
  const put = async (sessionId, revision, state) => {
    const result = response();
    await routes.put({ body: { sessionId, revision, state } }, result);
    return result;
  };
  await put("saved-window", 1, { workspaceMode: "nodes" });
  await put("saved-window", 2, { workspaceMode: "video" });
  const file = path.join(dataDir, "ui-state.json");
  const damaged = '{"version":1,"sessions":';
  await writeFile(file, damaged);
  const result = await put("new-window", 1, { workspaceMode: "image" });
  assert.equal(result.code, 503);
  assert.equal(await readFile(file, "utf8"), damaged);
  assert.equal(JSON.parse(await readFile(file + ".bak", "utf8")).sessions["saved-window"].revision, 1);
  const get = response(); await routes.get({ query: { sessionId: "saved-window" } }, get);
  assert.equal(get.code, 503);
});

test("one broken durable checkpoint leaves healthy provider tracking intact and blocks new submission", async t => {
  const filePath = path.join(await fixture(t), "jobs.json");
  const spec = { provider: "atlas", modelName: "Seedance 2.5", body: { projectId: "fixture", nodeId: "video" } };
  let submits = 0, polls = 0;
  const opts = { filePath, autoStart: false, onError: () => {},
    adapter: async () => ({ submit: async () => ({ requestId: "original-" + (++submits) }), poll: async () => { polls++; return { state: "running" }; } }) };
  let service = await createRemoteVideoJobs(opts);
  for (const id of ["healthy", "damaged", "unsubmitted"]) await service.create(id, spec);
  await service.step("healthy");
  await service.close();
  const key = createHash("sha256").update("damaged").digest("hex");
  const broken = path.join(filePath + ".d", key + ".state.json");
  await writeFile(broken, "{");
  service = await createRemoteVideoJobs(opts);
  assert.equal(service.storageStatus().submissionBlocked, true);
  assert.equal(service.changes(remoteVideoScope(spec.body)).storageStatus.unavailableRecords, 1);
  assert.equal(service.get("healthy").requestId, "original-1");
  assert.equal(service.get("damaged"), null);
  await assert.rejects(service.create("new", spec), { statusCode: 503 });
  await service.step("unsubmitted");
  await service.step("healthy");
  assert.equal(submits, 1);
  assert.equal(polls, 2);
  await service.close();
  assert.equal(await readFile(broken, "utf8"), "{");
});

const record = n => ({ id: "gen-" + n, project: { id: "fixture", name: "Fixture" },
  localVideo: "/outputs/fixture/" + n + ".mp4", createdAt: new Date(1700000000000 + n * 1000).toISOString() });

test("History commits before derived writes and does not report a paid run as failed if they break", async t => {
  const dir = await fixture(t);
  const historyFile = path.join(dir, "history.json");
  const notices = [];
  let calls = 0;
  const store = createHistoryStore({ filePath: historyFile, onProjectionError: () => notices.push("pending"),
    onAppend: async item => {
      calls++;
      assert.equal(JSON.parse(await readFile(historyFile, "utf8"))[0].id, item.id);
      if (calls === 1) throw new Error("package unavailable");
    } });
  const original = { ...record(1), generationRunId: "original" };
  await store.append(original, { deduplicate: true });
  await store.append({ ...original, id: "duplicate" }, { deduplicate: true });
  assert.equal(calls, 2);
  assert.deepEqual(notices, ["pending"]);
  assert.deepEqual(await store.read(), [original]);
});

test("damaged catalog records do not hide healthy outputs or block new receipts", async t => {
  const directory = await fixture(t);
  const initial = createProjectOutputStore({ directory });
  await initial.append(record(1));
  await initial.append(record(2));
  const [folder] = await readdir(directory);
  const key = createHash("sha256").update("gen-1").digest("hex");
  const damaged = path.join(directory, folder, key + ".json");
  await writeFile(damaged, "{");
  const store = createProjectOutputStore({ directory, onRecovery: () => {} });
  const history = createHistoryStore({ filePath: path.join(directory, "history.json"), onAppend: (item, previous) => store.append(item, previous) });
  await history.append(record(3));
  assert.deepEqual((await store.list({ projectId: "fixture" })).items.map(x => x.url), ["/outputs/fixture/3.mp4", "/outputs/fixture/2.mp4"]);
  assert.deepEqual(await history.read(), [record(3)]);
  assert.equal(await readFile(damaged, "utf8"), "{");
});

test("portable package reads keep healthy outputs without touching a broken record", async t => {
  const directory = await fixture(t);
  await writePackageOutputRecord(directory, record(1));
  await writePackageOutputRecord(directory, record(2));
  const key = createHash("sha256").update("gen-1").digest("hex");
  const damaged = path.join(directory, ".newtnode", "output-records", key + ".json");
  await writeFile(damaged, "{");
  assert.deepEqual((await readPackageOutputItems(directory, { onRecovery: () => {} })).map(x => x.url), ["/outputs/fixture/2.mp4"]);
  assert.equal(await readFile(damaged, "utf8"), "{");
});

test("workspace recovery reads a backup if the primary is missing, but does not ignore permission errors", async t => {
  const dataDir = await fixture(t);
  const routes = {};
  const primary = path.join(dataDir, "ui-state.json");
  const backup = { version: 1, sessions: { previous: { revision: 3, updatedAt: 33, state: { workspaceMode: "nodes" } } }, lastSessionId: "previous" };
  await writeFile(primary + ".bak", JSON.stringify(backup));
  const app = { get: (_p, fn) => routes.get = fn, put: (_p, fn) => routes.put = fn };
  registerUiStateRoutes(app, { dataDir });
  const res = response(); await routes.get({ query: { sessionId: "previous" } }, res);
  assert.equal(res.body.revision, 3);
  const req = { body: { sessionId: "new-window", revision: 1, state: {} } };
  const saved = response(); await routes.put(req, saved);
  assert.equal(saved.code, 200);
  assert.equal(JSON.parse(await readFile(primary, "utf8")).sessions.previous.revision, 3);
  let writes = 0;
  registerUiStateRoutes(app, { dataDir, read: async () => { throw Object.assign(new Error("locked"), { code: "EACCES" }); }, write: async () => { writes++; } });
  const blocked = response(); await routes.put(req, blocked);
  assert.equal(blocked.code, 503);
  assert.equal(writes, 0);
});

test("rebuilding a derived row from History does not overwrite unreadable catalog bytes", async t => {
  const directory = await fixture(t);
  await createProjectOutputStore({ directory }).append(record(1));
  const [folder] = await readdir(directory);
  const [row] = await readdir(path.join(directory, folder));
  const file = path.join(directory, folder, row);
  await writeFile(file, "{bad");
  const store = createProjectOutputStore({ directory, onRecovery: () => {} });
  const page = await store.list({ projectId: "fixture" }, [record(1)]);
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0].url, record(1).localVideo);
  assert.equal(await readFile(file, "utf8"), "{bad");
});
