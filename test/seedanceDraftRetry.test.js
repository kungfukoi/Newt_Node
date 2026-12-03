import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createSeedanceDraftStore } from "../server/seedance-drafts.js";
import { providerKeyFingerprint } from "../server/seedance-job-provider.js";

test("explicit draft finish retries preserve failed attempts and deduplicate across restart", async t => {
  const directory = await mkdtemp(path.join(tmpdir(), "newt-draft-retry-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const runs = new Map(), specs = [];
  let key = "original-key", now = Date.now();
  const jobs = { get: id => runs.get(id), create: async (runId, spec) => {
    specs.push(spec);
    const job = { runId, state: "accepted", groupId: spec.body.generationGroupId, seedanceDraftResolution: spec.settings.resolution };
    runs.set(runId, job);
    return job;
  } };
  const open = () => createSeedanceDraftStore({ directory, jobs, getKey: () => key, now: () => now });
  let store = open();
  const draft = await store.recordDraft({ provider: "atlas", draftId: "original-preview",
    keyFingerprint: providerKeyFingerprint(key), original: { settings: {}, body: {} }, previewFileName: "shot_draft.mp4" });
  const request = { resolution: "4k", retryFailedFinish: true, generationGroupId: "first-click" };
  const first = await store.complete(draft.receiptId, request);
  first.state = "failed";
  assert.equal(await store.complete(draft.receiptId, request), first);
  assert.equal(await store.complete(draft.receiptId, { resolution: "4k" }), first);
  await assert.rejects(store.complete(draft.receiptId, { resolution: "4k", retryFailedFinish: true }), /operation ID/);
  const retry = { ...request, generationGroupId: "retry-click" };
  key = "wrong-key";
  await assert.rejects(store.complete(draft.receiptId, retry), /original Atlas Cloud/);
  key = "original-key";
  const [second, duplicate] = await Promise.all([store.complete(draft.receiptId, retry), store.complete(draft.receiptId, retry)]);
  assert.equal(second, duplicate);
  assert.notEqual(second.runId, first.runId);
  assert.equal(first.state, "failed");
  assert.deepEqual(specs[1].input, specs[0].input);
  assert.equal(specs[1].body.seedanceFinishedFileName, "shot.mp4");
  store = open();
  for (const state of ["accepted", "running", "uncertain", "recovering", "save_blocked", "completed"]) {
    second.state = state;
    assert.equal(await store.complete(draft.receiptId, { ...retry, generationGroupId: "another-click" }), second);
  }
  second.state = "failed";
  assert.equal(await store.complete(draft.receiptId, retry), second);
  now += 8 * 24 * 60 * 60 * 1000;
  await assert.rejects(store.complete(draft.receiptId, { ...retry, generationGroupId: "expired-click" }), /expired/);
  assert.equal(specs.length, 2);
});


test("Finish resumes a dismissed accepted job instead of creating another paid attempt", async t => {
  const directory = await mkdtemp(path.join(tmpdir(), "newt-draft-resume-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let existing, recovered = 0;
  const jobs = { get: () => existing, create: () => { throw Error("must not submit"); }, recover: async (id, input) => {
    recovered++; assert.equal(id, existing.runId); assert.deepEqual(input, { action: "resume", scope: "original-workflow", acknowledged: true }); return { ...existing, state: "queued" };
  } };
  const store = createSeedanceDraftStore({ directory, jobs, getKey: () => "key" });
  const draft = await store.recordDraft({ provider: "atlas", draftId: "draft", keyFingerprint: providerKeyFingerprint("key"), original: { settings: {}, body: {} } });
  existing = { runId: "seedance-finish-" + draft.receiptId, scope: "original-workflow", state: "dismissed", requestId: "paid-original", seedanceDraftResolution: "4k" };
  const request = { resolution: "4k", retryFailedFinish: true, generationGroupId: "new-click" };
  assert.equal((await store.complete(draft.receiptId, request)).state, "queued");
  assert.equal(recovered, 1);
  existing.requestId = "";
  await assert.rejects(store.complete(draft.receiptId, request), /no confirmed provider job ID/);
});
