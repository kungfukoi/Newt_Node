import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { createRemoteVideoJobs } from "../server/remote-video-jobs.js";
import { confirmedProviderFailure, createSeedanceJobAdapter, providerKeyFingerprint } from "../server/seedance-job-provider.js";
import {
  kreaSeedance25WarningMs,
  remoteVideoScope,
  remoteVideoStalledMs,
  remoteVideoWarningMs
} from "../src/remoteVideoJobs.js";

const spec = {
  provider: "krea", modelName: "Seedance 2.5", endpoint: "/generate/video/example", input: { prompt: "private prompt" },
  credentialFingerprint: "fingerprint", body: {
    projectId: "p", nodeId: "n", generationGroupId: "g", generationBatchTotal: 2, generationBatchIndex: 1,
    generationSubmittedAt: "2026-09-02T23:59:58.000Z"
  }
};
const video = { video: { url: "https://example.test/video.mp4" } };

test("an Atlas HTTP 400 failed prediction releases tracking and stays terminal after restart", async t => {
  let posts = 0, gets = 0;
  const key = "test-atlas-key";
  const f = await fixture(t, { adapter: createSeedanceJobAdapter({ getKey: async () => key,
    fetchImpl: async (_url, options) => {
      if (options.method === "POST") {
        posts++;
        return new Response(JSON.stringify({ data: { id: "original", status: "created" } }));
      }
      gets++;
      return new Response(JSON.stringify({ code: 400, data: {
        id: "original", status: "failed", error: "omni_reference_task_type mismatch"
      } }), { status: 400 });
    }
  }) });
  let service = await f.open();
  await service.create("failed-atlas", { ...spec, provider: "atlas", credentialFingerprint: providerKeyFingerprint(key) });
  await service.step("failed-atlas");
  const failed = service.get("failed-atlas");
  assert.equal(failed.state, "failed");
  assert.match(failed.message, /Edit Existing Video/);
  const elapsed = failed.timings.totalMs;
  await service.close();
  f.advance(600000);
  service = await f.open();
  await service.step("failed-atlas");
  assert.equal(service.get("failed-atlas").timings.totalMs, elapsed);
  assert.equal(posts, 1);
  assert.equal(gets, 1);
});

test("output timing survives failed local save and restart independently of Atlas latency", async t => {
  const f = await fixture(t, {
    adapter: async () => ({ submit: async () => ({ requestId: "original" }),
      poll: async () => ({ remote: video, providerLatencyMs: 12345 }) }),
    finalize: async () => { throw new Error("disk temporarily unavailable"); }
  });
  let service = await f.open();
  await service.create("save-timing", spec);
  await service.step("save-timing");
  const tracking = service.get("save-timing").timings.providerTrackingMs;
  await service.close();
  f.advance(5000);
  service = await f.open({ finalize: async () => ({ video: { localUrl: "/outputs/done.mp4" } }) });
  await service.step("save-timing");
  const completed = service.get("save-timing");
  assert.equal(completed.timings.providerTrackingMs, tracking);
  assert.equal(completed.timings.localSaveMs, 5000);
  assert.equal(completed.timings.providerReportedLatencyMs, 12345);
});

test("two windows submit concurrently with isolated workflow progress and results", async t => {
  const submitted = [];
  const f = await fixture(t, { providerLimits: { krea: 2 },
    adapter: async jobSpec => ({ submit: async () => { submitted.push(jobSpec.body.projectId); return { requestId: `provider-${jobSpec.body.projectId}` }; }, poll: async () => ({ remote: video }) }),
    finalize: async job => ({ generationRunId: job.runId, video: { localUrl: `/outputs/${job.spec.body.projectId}.mp4` } }) });
  const service = await f.open();
  const a = { ...spec, body: { ...spec.body, projectId: "shot6", generationGroupId: "window-a" } };
  const b = { ...spec, body: { ...spec.body, projectId: "shot7", generationGroupId: "window-b" } };
  await Promise.all([service.create("run-a", a, "hash-a"), service.create("run-b", b, "hash-b")]);
  await Promise.all([service.step("run-a"), service.step("run-b")]);
  assert.deepEqual(submitted.sort(), ["shot6", "shot7"]);
  assert.deepEqual(service.list(remoteVideoScope(a.body)).map(job => job.runId), ["run-a"]);
  assert.deepEqual(service.list(remoteVideoScope(b.body)).map(job => job.runId), ["run-b"]);
  await Promise.all([service.step("run-a"), service.step("run-b")]);
  await Promise.all([service.step("run-a"), service.step("run-b")]);
  assert.equal(service.get("run-a").result.video.localUrl, "/outputs/shot6.mp4");
  assert.equal(service.get("run-b").result.video.localUrl, "/outputs/shot7.mp4");
});

test("Atlas HTTP 402 is a failed billing rejection, not uncertain acceptance, across restart", async (t) => {
  let submits = 0;
  const key = "test-atlas-key";
  const f = await fixture(t, {
    adapter: createSeedanceJobAdapter({ getKey: async () => key, fetchImpl: async () => {
      submits++;
      return new Response(JSON.stringify({ message: "Insufficient balance" }), { status: 402 });
    } })
  });
  const atlas = { ...spec, provider: "atlas", credentialFingerprint: providerKeyFingerprint(key) };
  let service = await f.open();
  await service.create("atlas-billing", atlas, "billing-hash");
  await service.step("atlas-billing");
  assert.equal(service.get("atlas-billing").state, "failed");
  assert.match(service.get("atlas-billing").message, /HTTP 402.*insufficient balance/);
  await service.close();
  service = await f.open();
  await service.step("atlas-billing");
  assert.equal(service.get("atlas-billing").state, "failed");
  assert.equal(submits, 1);
});

test("Atlas jobs retain their original ID and elapsed origin across restart and finalize once", async (t) => {
  let submits = 0, finishes = 0, complete = false;
  const key = "test-atlas-key";
  const f = await fixture(t, {
    adapter: createSeedanceJobAdapter({ getKey: async () => key, fetchImpl: async (_url, options) => {
      if (options.method === "POST") submits++;
      return new Response(JSON.stringify({ data: { id: "atlas-original", status: complete ? "completed" : "processing", outputs: complete ? ["https://example.test/out.mp4"] : [] } }));
    } }),
    finalize: async (job) => { finishes++; assert.equal(job.spec.provider, "atlas"); return { provider: "Atlas Cloud", video: { localUrl: "/outputs/atlas.mp4" } }; }
  });
  const atlas = { ...spec, provider: "atlas", credentialFingerprint: providerKeyFingerprint(key), endpoint: "bytedance/seedance-2.5/text-to-video", body: { ...spec.body, generationStartedAt: "2026-09-01T00:00:00Z" } };
  let service = await f.open();
  await service.create("atlas-run", atlas, "request-hash");
  await service.step("atlas-run");
  assert.equal(service.get("atlas-run").requestId, "atlas-original");
  await service.close();
  service = await f.open();
  f.advance(600000);
  await service.step("atlas-run");
  assert.equal(service.progress()[0].startedAt, atlas.body.generationStartedAt);
  assert.equal(service.get("atlas-run").state, "running");
  complete = true;
  await service.step("atlas-run");
  await service.step("atlas-run");
  assert.equal(service.get("atlas-run").result.provider, "Atlas Cloud");
  assert.equal(submits, 1);
  assert.equal(finishes, 1);
});

test("uncertain runs support verified ID attachment, local import and dismissal without another paid submission", async (t) => {
  let submits = 0;
  const f = await fixture(t, {
    adapter: async () => ({
      submit: async () => { submits++; throw new Error("lost acceptance"); },
      poll: async (job) => { assert.equal(job.requestId, "original-job-123"); return { state: "running" }; }
    }),
    importResult: async (_job, assetUrl) => { assert.equal(assetUrl, "/outputs/manual.mp4"); return { remote: video }; }
  });
  let service = await f.open();
  for (const id of ["attach", "import", "dismiss"]) { await service.create(id, spec, id); await service.step(id); }
  const context = { scope: remoteVideoScope(spec.body), acknowledged: true };
  await assert.rejects(service.recover("attach", { ...context, scope: "another-project", action: "attach", requestId: "original-job-123" }), /different workflow/);
  await assert.rejects(service.recover("attach", { ...context, action: "attach", requestId: "https://provider.test/jobs/123" }), /not a URL/);
  await service.recover("attach", { ...context, action: "attach", requestId: "original-job-123" });
  assert.equal(service.get("attach").requestId, "original-job-123");
  await assert.rejects(service.recover("dismiss", { ...context, action: "attach", requestId: "original-job-123" }), /already tracked/);
  await service.recover("import", { ...context, action: "import", assetUrl: "/outputs/manual.mp4" });
  await service.recover("dismiss", { ...context, action: "dismiss" });
  await service.close();
  service = await f.open();
  await service.step("import");
  await service.step("dismiss");
  assert.equal(service.get("import").state, "completed");
  assert.equal(service.get("dismiss").state, "dismissed");
  assert.match(service.get("dismiss").message, /does not cancel/);
  assert.equal(service.progress().find((entry) => entry.runId === "dismiss").phase, "failed");
  assert.equal(submits, 3);
});

test("concurrent recovery cannot attach one provider ID to two runs", async (t) => {
  const f = await fixture(t, { adapter: async () => ({
    submit: async () => { throw new Error("lost acceptance"); },
    poll: async () => { await new Promise((resolve) => setTimeout(resolve, 20)); return { state: "running" }; }
  }) });
  const service = await f.open();
  for (const id of ["one", "two"]) { await service.create(id, spec); await service.step(id); }
  const action = { scope: remoteVideoScope(spec.body), acknowledged: true, action: "attach", requestId: "original-job-123" };
  const results = await Promise.allSettled([service.recover("one", action), service.recover("two", action)]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.match(results.find((result) => result.status === "rejected").reason.message, /already tracked/);
});

test("durable provider admission is bounded across simultaneous batches and survives restart", async (t) => {
  const f = await fixture(t, { providerLimits: { krea: 1 } });
  let service = await f.open();
  await service.create("one", spec, "1");
  await service.create("two", spec, "2");
  await Promise.all([service.step("one"), service.step("two")]);
  assert.equal(f.counts().submits, 1);
  assert.equal(service.get("two").state, "accepted");
  assert.equal(service.progress().find((entry) => entry.runId === "two").phase, "queued");
  await service.close();
  service = await f.open();
  await service.step("two");
  assert.equal(f.counts().submits, 1);
  assert.match(service.get("two").message, /provider slot/);
});

async function fixture(t, overrides = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "newt-remote-jobs-"));
  const filePath = path.join(dir, "jobs.json");
  const services = [];
  t.after(async () => { for (const service of services) await service.close(); await rm(dir, { recursive: true, force: true }); });
  let clock = Date.parse("2026-09-03T00:00:00Z");
  let submits = 0;
  let polls = 0;
  let saves = 0;
  const options = {
    filePath, autoStart: false, now: () => clock,
    adapter: async () => ({ submit: async () => ({ requestId: `provider-${++submits}` }), poll: async () => { polls++; return { state: "running", providerStatus: "processing" }; } }),
    finalize: async (job) => { saves++; return { generationRunId: job.runId, video: { localUrl: "/outputs/video.mp4" } }; },
    ...overrides
  };
  async function open(extra = {}) { const service = await createRemoteVideoJobs({ ...options, ...extra }); services.push(service); return service; }
  return { filePath, open, advance: (ms) => { clock += ms; }, counts: () => ({ submits, polls, saves }) };
}

test("delayed and stalled health warnings keep tracking the accepted provider ID", async (t) => {
  const f = await fixture(t);
  let service = await f.open();
  await service.create("one", spec, "hash");
  await service.step("one");
  assert.equal(service.get("one").requestId, "provider-1");
  f.advance(kreaSeedance25WarningMs + 1);
  await service.step("one");
  assert.equal(service.get("one").state, "running");
  assert.equal(service.get("one").health, "delayed");
  assert.match(service.get("one").message, /longer than expected/);
  f.advance(remoteVideoStalledMs - kreaSeedance25WarningMs);
  await service.step("one");
  assert.equal(service.get("one").state, "running");
  assert.equal(service.get("one").health, "stalled");
  assert.match(service.get("one").message, /may be stalled/);
  await service.close();
  service = await f.open();
  await service.step("one");
  assert.equal(f.counts().submits, 1);
  assert.equal(f.counts().polls, 4);
  assert.equal(service.get("one").requestId, "provider-1");
});

test("each batch job can finish independently and old completed peers remain in progress", async (t) => {
  const f = await fixture(t);
  const service = await f.open({ adapter: async () => ({ submit: async (s) => ({ requestId: `id-${s.body.generationBatchIndex}` }), poll: async (job) => job.requestId === "id-1" ? { remote: video } : { state: "running" } }) });
  await service.create("one", spec);
  await service.create("two", { ...spec, body: { ...spec.body, generationBatchIndex: 2 } });
  await service.step("one");
  await service.step("two");
  f.advance(remoteVideoWarningMs * 3);
  await service.step("two");
  assert.equal(service.get("one").state, "completed");
  assert.equal(service.get("two").state, "running");
  assert.equal(service.progress().length, 2);
  assert.equal(service.progress()[0].percent, 100);
  assert.equal(service.progress()[0].startedAt, spec.body.generationSubmittedAt);
  assert.equal(service.progress()[0].finishedAt, "2026-09-03T00:00:00.000Z");
  assert.equal(f.counts().saves, 1);
});

test("concurrent duplicate creates and steps only submit once", async (t) => {
  const f = await fixture(t);
  const service = await f.open();
  await Promise.all([service.create("one", spec, "hash"), service.create("one", spec, "hash")]);
  await Promise.all([service.step("one"), service.step("one")]);
  assert.equal(f.counts().submits, 1);
  assert.equal(service.matches("one", "hash"), true);
  assert.equal(service.matches("one", "other"), false);
});

test("polling errors and expired downloads recover without a second submission", async (t) => {
  let submits = 0, polls = 0, saves = 0;
  const f = await fixture(t, {
    adapter: async () => ({
      submit: async () => ({ requestId: `id-${++submits}` }),
      poll: async () => { if (++polls === 1) throw new Error("network down"); return { remote: video }; }
    }),
    finalize: async () => { if (++saves === 1) throw Object.assign(new Error("expired URL"), { refreshRemote: true }); return { video: { localUrl: "/outputs/done.mp4" } }; }
  });
  const service = await f.open();
  await service.create("one", spec);
  await service.step("one");
  assert.equal(service.get("one").state, "recovering");
  await service.step("one");
  assert.equal(service.get("one").state, "recovering");
  await service.step("one");
  assert.equal(service.get("one").state, "completed");
  assert.equal(submits, 1);
  assert.equal(polls, 3);
});

test("download checkpoints survive restart and reuse reserved output", async (t) => {
  let saved = 0;
  const f = await fixture(t, {
    adapter: async () => ({ submit: async () => ({ requestId: "accepted" }), poll: async () => ({ remote: video }) }),
    finalize: async (job, checkpoint) => {
      if (!job.target) await checkpoint({ target: { filePath: "reserved-output" } });
      if (!job.savedOutput) { saved++; await checkpoint({ savedOutput: { filePath: "reserved-output" } }); throw new Error("history unavailable"); }
      assert.equal(job.target.filePath, "reserved-output");
      return { video: { localUrl: "/outputs/done.mp4" } };
    }
  });
  let service = await f.open();
  await service.create("one", spec);
  await service.step("one");
  await service.close();
  service = await f.open({ adapter: async () => { throw new Error("must not contact provider after download"); } });
  await service.step("one");
  assert.equal(service.get("one").state, "completed");
  assert.equal(saved, 1);
});

test("ambiguous POST remains uncertain after restart and is never resubmitted", async (t) => {
  let submits = 0;
  const f = await fixture(t, { adapter: async () => ({ submit: async () => { submits++; throw new Error("connection lost"); } }) });
  let service = await f.open();
  await service.create("one", spec);
  await service.step("one");
  assert.equal(service.get("one").state, "uncertain");
  await service.close();
  service = await f.open();
  await service.step("one");
  assert.equal(service.get("one").state, "uncertain");
  assert.equal(submits, 1);
});

test("confirmed rejection fails, but a missing original credential waits", async (t) => {
  let credentialReady = false;
  const f = await fixture(t, { adapter: async () => {
    if (!credentialReady) throw Object.assign(new Error("disabled"), { waitingForCredential: true });
    return { submit: async () => { throw confirmedProviderFailure("Invalid input"); } };
  } });
  const service = await f.open();
  await service.create("one", spec);
  await service.step("one");
  assert.equal(service.get("one").state, "recovering");
  assert.match(service.get("one").message, /original provider key/);
  credentialReady = true;
  await service.step("one");
  assert.equal(service.get("one").state, "failed");
  assert.equal(service.get("one").health, "failed");
  assert.equal(service.get("one").providerStatus, "failed");
  assert.equal(service.get("one").retryCount, 1);
  assert.equal(service.get("one").message, "Invalid input");
});

test("public progress excludes private inputs; lookup is scoped to workflow", async (t) => {
  const f = await fixture(t);
  const service = await f.open();
  await service.create("one", spec);
  assert.equal(service.list(remoteVideoScope(spec.body)).length, 1);
  assert.equal(service.list(remoteVideoScope({ projectId: "other" })).length, 0);
  assert.equal(service.progress()[0].scope, remoteVideoScope(spec.body));
  assert.doesNotMatch(JSON.stringify(service.progress()), /private prompt|fingerprint/);
  assert.doesNotMatch(JSON.stringify(service.get("one")), /private prompt|fingerprint/);
});

test("corrupt store fails closed instead of losing IDs and permitting resubmission", async (t) => {
  const f = await fixture(t);
  await writeFile(f.filePath, "broken json");
  const service = await f.open({ onError: () => {} });
  assert.equal(service.storageStatus().manifestUnavailable, true);
  await assert.rejects(service.create("new", spec), { statusCode: 503 });
  assert.equal(f.counts().submits, 0);
  assert.equal(await readFile(f.filePath, "utf8"), "broken json");
});

test("legacy jobs migrate with original IDs and a preserved backup", async (t) => {
  const f = await fixture(t);
  const legacy = { version: 1, jobs: [{ runId: "one", spec, requestHash: "hash", requestId: "original", state: "running", createdAt: "2026-09-03T00:00:00Z" }] };
  await writeFile(f.filePath, JSON.stringify(legacy));
  const service = await f.open();
  await service.step("one");
  assert.equal(f.counts().submits, 0);
  assert.equal(service.get("one").requestId, "original");
  assert.deepEqual(JSON.parse(await readFile(`${f.filePath}.legacy-backup`, "utf8")), legacy);
  assert.equal(JSON.parse(await readFile(f.filePath, "utf8")).version, 2);
});

test("unchanged heartbeats update memory but do not rewrite durable checkpoints", async (t) => {
  const f = await fixture(t);
  const service = await f.open();
  await service.create("one", spec);
  await service.step("one");
  const name = (await readdir(`${f.filePath}.d`)).find((name) => name.endsWith(".state.json"));
  const snapshot = await readFile(path.join(`${f.filePath}.d`, name), "utf8");
  f.advance(3000);
  await service.step("one");
  assert.equal(await readFile(path.join(`${f.filePath}.d`, name), "utf8"), snapshot);
  assert.notEqual(service.get("one").lastContactAt, JSON.parse(snapshot).lastContactAt);
  f.advance(30000);
  await service.step("one");
  assert.notEqual(await readFile(path.join(`${f.filePath}.d`, name), "utf8"), snapshot);
  assert.doesNotMatch(snapshot, /private prompt|fingerprint/);
});

test("Atlas 504 stays unconfirmed until recovery verifies the original failed prediction", async t => {
  const key = "atlas-test";
  const model = "bytedance/seedance-2.5/reference-to-video";
  let posts = 0;
  const f = await fixture(t, { adapter: createSeedanceJobAdapter({ getKey: async () => key, fetchImpl: async (url, options) => {
    if (options.method === "POST") {
      posts++;
      return new Response("Gateway timeout", { status: 504 });
    }
    const id = url.split("/").pop();
    return new Response(JSON.stringify({ data: { id, model: id === "wrong-task" ? "another-model" : model,
      status: "failed", error: "Upstream response timeout" } }));
  } }) });
  let service = await f.open();
  await service.create("atlas-timeout", { ...spec, provider: "atlas", input: { model }, endpoint: model, credentialFingerprint: providerKeyFingerprint(key) });
  await service.step("atlas-timeout");
  assert.match(service.get("atlas-timeout").message, /HTTP 504/);
  assert.equal(service.get("atlas-timeout").providerAcceptedAt, null);
  assert.ok(service.get("atlas-timeout").submissionStartedAt);
  const action = { action: "attach", acknowledged: true, scope: remoteVideoScope(spec.body) };
  await assert.rejects(service.recover("atlas-timeout", { ...action, requestId: "wrong-task" }), /mismatched/);
  await service.close();
  service = await f.open();
  assert.equal(service.get("atlas-timeout").lastError.httpStatus, 504);
  assert.ok(service.get("atlas-timeout").lastRecoveryError);
  assert.match(service.get("atlas-timeout").message, /HTTP 504.*Last recovery attempt failed/);
  assert.equal(service.get("atlas-timeout").state, "uncertain");
  await service.recover("atlas-timeout", { ...action, requestId: "correct-task" });
  await service.close();
  service = await f.open();
  assert.equal(service.get("atlas-timeout").state, "failed");
  assert.equal(service.get("atlas-timeout").submissionError.httpStatus, 504);
  assert.equal(service.get("atlas-timeout").lastRecoveryError, null);
  assert.equal(service.get("atlas-timeout").requestId, "correct-task");
  assert.match(service.get("atlas-timeout").message, /Upstream response timeout/);
  assert.equal(posts, 1);
});

test("uncertain progress is attention, with allowlisted diagnostic causes", async (t) => {
  const f = await fixture(t, { adapter: async () => ({ submit: async () => {
    throw Object.assign(new Error("https://secret.example/?token=secret private prompt"), { cause: { code: "ECONNRESET" } });
  } }) });
  const service = await f.open();
  await service.create("one", spec);
  await service.step("one");
  assert.equal(service.progress()[0].status, "attention");
  assert.equal(service.get("one").lastError.code, "ECONNRESET");
  assert.doesNotMatch(JSON.stringify(service.get("one")), /secret|private prompt|fingerprint/);
});

test("job change cursors return only new revisions and reset safely after restart", async (t) => {
  const f = await fixture(t);
  let service = await f.open();
  await service.create("one", spec);
  const scope = remoteVideoScope(spec.body);
  const first = service.changes(scope);
  assert.equal(first.reset, true);
  assert.equal(first.jobs.length, 1);
  assert.deepEqual(service.changes(scope, first.cursor).jobs, []);
  await service.step("one");
  assert.equal(service.changes(scope, first.cursor).jobs.length, 1);
  await service.close();
  service = await f.open();
  assert.equal(service.changes(scope, first.cursor).reset, true);
  assert.equal(service.changes(scope, first.cursor).jobs[0].requestId, "provider-1");
});


test("stop is workflow isolated, preserves completed results and survives restart", async t => {
  const f = await fixture(t);
  let service = await f.open();
  await service.create("active", spec);
  await service.create("other", { ...spec, body: { ...spec.body, projectId: "other" } });
  await service.step("active");
  await service.stopNode({ scope: remoteVideoScope(spec.body), nodeId: "n" });
  assert.equal(service.get("active").state, "dismissed");
  assert.equal(service.get("active").requestId, "provider-1");
  assert.equal(service.get("other").state, "accepted");
  await service.close();
  service = await f.open();
  await service.step("active");
  assert.equal(service.get("active").state, "dismissed");
  assert.equal(f.counts().submits, 1);
  await assert.rejects(service.stopNode({ scope: "", nodeId: "n" }), /workflow scope/);
});

test("stop during local saving cannot be overwritten by late success", async t => {
  let entered, finish;
  const started = new Promise(resolve => { entered = resolve; });
  const f = await fixture(t, {
    adapter: async () => ({ submit: async () => ({ requestId: "paid-once" }), poll: async () => ({ remote: video }) }),
    finalize: async () => { entered(); return new Promise(resolve => { finish = resolve; }); }
  });
  const service = await f.open();
  await service.create("one", spec);
  const worker = service.step("one");
  await started;
  await service.stopNode({ scope: remoteVideoScope(spec.body), nodeId: "n" });
  finish({ video: { localUrl: "/outputs/late.mp4" } });
  await worker;
  assert.equal(service.get("one").state, "dismissed");
  assert.equal(service.get("one").result, null);
});

test("stop before acceptance blocks delayed submission from the same group", async t => {
  const f = await fixture(t);
  const service = await f.open();
  await service.stopNode({ scope: remoteVideoScope(spec.body), nodeId: "n", groupIds: ["g"] });
  await service.create("late", spec);
  await service.step("late");
  assert.equal(service.get("late").state, "dismissed");
  assert.equal(f.counts().submits, 0);
  await service.create("new", { ...spec, body: { ...spec.body, generationGroupId: "new" } });
  await service.step("new");
  assert.equal(f.counts().submits, 1);
});


test("stop retains an acceptance ID arriving after ejection and skips polling", async t => {
  let entered, accept; let polls = 0;
  const started = new Promise(resolve => { entered = resolve; });
  const f = await fixture(t, { adapter: async () => ({
    submit: async () => { entered(); return new Promise(resolve => { accept = resolve; }); },
    poll: async () => { polls++; return { state: "running" }; }
  }) });
  const service = await f.open();
  await service.create("late-id", spec);
  const worker = service.step("late-id"); await started;
  await service.stopNode({ scope: remoteVideoScope(spec.body), nodeId: "n" });
  accept({ requestId: "paid-original-id" }); await worker;
  assert.equal(service.get("late-id").state, "dismissed");
  assert.equal(service.get("late-id").requestId, "paid-original-id");
  assert.equal(polls, 0);
});

test("stopping peers does not discard an already completed result", async t => {
  const f = await fixture(t, { adapter: async () => ({ submit: async () => ({ requestId: "paid" }), poll: async () => ({ remote: video }) }) });
  const service = await f.open();
  await service.create("done", spec); await service.step("done");
  const result = service.get("done").result;
  await service.create("pending", { ...spec, body: { ...spec.body, generationBatchIndex: 2 } });
  await service.stopNode({ scope: remoteVideoScope(spec.body), nodeId: "n" });
  assert.equal(service.get("done").state, "completed");
  assert.deepEqual(service.get("done").result, result);
  assert.equal(service.get("pending").state, "dismissed");
});


test("a delayed Stop request does not stop a newer run on the same node", async t => {
  const f = await fixture(t); const service = await f.open();
  await service.create("old", spec);
  await service.create("newer", { ...spec, body: { ...spec.body, generationGroupId: "newer" } });
  await service.stopNode({ scope: remoteVideoScope(spec.body), nodeId: "n", groupIds: ["g"] });
  assert.equal(service.get("old").state, "dismissed");
  assert.equal(service.get("newer").state, "accepted");
});


test("permission-failed saves pause and resume the same generated video without another POST", async t => {
  let saves = 0, submissions = 0, storage;
  const f = await fixture(t, { adapter: async () => ({ submit: async () => { submissions++; return { requestId: 'original-generated' }; }, poll: async () => ({ remote: video }) }),
    finalize: async job => { if (++saves === 1) throw Object.assign(Error('private output path'), { code: 'EPERM' }); storage = job.storageBody; return { video: { localUrl: '/outputs/recovered.mp4' } }; }
  });
  let service = await f.open();
  const input = { ...spec, body: { ...spec.body, workflowPackagePath: '/fixture/package', outputTargetPath: '/inaccessible/share' } };
  await service.create('blocked', input); await service.step('blocked');
  assert.equal(service.get('blocked').state, 'save_blocked');
  assert.equal(service.get('blocked').needsAttention, true);
  await service.step('blocked'); assert.equal(saves, 1);
  await service.close(); service = await f.open();
  await service.step('blocked'); assert.equal(saves, 1);
  await assert.rejects(service.recover('blocked', { action: 'save-to-workflow', scope: 'other', acknowledged: true }), /different workflow/);
  await service.recover('blocked', { action: 'save-to-workflow', scope: remoteVideoScope(input.body), acknowledged: true });
  await service.step('blocked');
  assert.equal(service.get('blocked').state, 'completed'); assert.equal(submissions, 1);
  assert.equal(storage.outputTargetPath, ''); assert.equal(storage.workflowPackagePath, '/fixture/package');
  const files = await readdir(f.filePath + '.d');
  const immutable = JSON.parse(await readFile(path.join(f.filePath + '.d', files.find(name => name.endsWith('.spec.json'))), 'utf8'));
  assert.equal(immutable.body.outputTargetPath, '/inaccessible/share');
});


test("stopped accepted jobs resume original provider tracking across restart without resubmission", async t => {
  let posts = 0, ready = false;
  const f = await fixture(t, { adapter: async () => ({ submit: async () => { posts++; return { requestId: "paid-original" }; }, poll: async () => ready ? { remote: video } : { state: "running", providerStatus: "processing" } }) });
  let service = await f.open();
  await service.create("resume-stopped", spec); await service.step("resume-stopped");
  await service.stopNode({ scope: remoteVideoScope(spec.body), nodeId: "n" });
  await service.close(); service = await f.open();
  const input = { action: "resume", scope: remoteVideoScope(spec.body), acknowledged: true };
  await assert.rejects(service.recover("resume-stopped", { ...input, scope: "other" }), /different workflow/);
  await assert.rejects(service.recover("resume-stopped", { ...input, acknowledged: false }), /Confirm/);
  await service.recover("resume-stopped", input);
  assert.equal(service.get("resume-stopped").requestId, "paid-original");
  assert.equal(service.get("resume-stopped").finishedAt, null);
  ready = true; await service.step("resume-stopped");
  assert.equal(service.get("resume-stopped").state, "completed");
  assert.equal(posts, 1);
  await service.create("never-submitted", spec);
  await service.stopNode({ scope: remoteVideoScope(spec.body), nodeId: "n" });
  await assert.rejects(service.recover("never-submitted", input), /idle/);
  assert.equal(posts, 1);
});
