import { createHash } from "node:crypto";
import { mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import { readFileWithRetry } from "./file-write.js";
import { writeJsonAtomic } from "./json-store.js";

const isRecord = value => value && typeof value === "object" && !Array.isArray(value);
const states = new Set(["accepted", "submitting", "queued", "running", "recovering", "downloading", "uncertain", "save_blocked", "completed", "failed", "dismissed"]);
const unusable = () => new Error("Invalid remote video job record.");

// Keep damaged metadata in place. A degraded store can still track known
// provider IDs, but must not admit a new submission while identity is uncertain.
export async function openRemoteJobStore(filePath) {
  const directory = `${filePath}.d`;
  const key = runId => createHash("sha256").update(runId).digest("hex");
  const knownSpecs = new Set();
  const read = async file => JSON.parse(await readFileWithRetry(file, "utf8"));
  let manifest, manifestUnavailable = false, directoryUnavailable = false;
  const damaged = new Set();
  try { manifest = await read(filePath); }
  catch (error) { if (error.code !== "ENOENT") manifestUnavailable = true; }
  let files = [];
  try { files = await readdir(directory); }
  catch (error) { if (error.code !== "ENOENT") directoryUnavailable = true; }
  const names = new Set(files);
  for (const name of files) {
    const match = /^([a-f0-9]{64})\.spec\.json$/.exec(name);
    // An interrupted save may have written only the immutable spec.
    if (match && !names.has(`${match[1]}.state.json`)) damaged.add(match[1]);
  }

  const jobs = new Map();
  for (const name of files) {
    const match = /^([a-f0-9]{64})\.state\.json$/.exec(name);
    if (!match) continue;
    try {
      const state = await read(path.join(directory, name));
      if (!isRecord(state) || typeof state.runId !== "string" || key(state.runId) !== match[1]) throw unusable();
      const spec = await read(path.join(directory, `${match[1]}.spec.json`));
      const job = { ...state, spec, updatedAt: state.updatedAt || state.createdAt };
      validateJob(job);
      jobs.set(job.runId, job);
      knownSpecs.add(match[1]);
    } catch { damaged.add(match[1]); }
  }

  const storageStatus = () => ({
    submissionBlocked: manifestUnavailable || directoryUnavailable || damaged.size > 0,
    unavailableRecords: damaged.size,
    manifestUnavailable,
    directoryUnavailable
  });
  async function save(job) {
    validateJob(job);
    const name = key(job.runId);
    const { spec, ...state } = job;
    if (damaged.has(name) || (!knownSpecs.has(name) && storageStatus().submissionBlocked)) {
      throw Object.assign(new Error("Remote video recovery records are unavailable. No new generation was submitted."), { statusCode: 503 });
    }
    if (!knownSpecs.has(name)) {
      try {
        await writeJsonAtomic(path.join(directory, `${name}.spec.json`), spec);
        await writeJsonAtomic(path.join(directory, `${name}.state.json`), state);
      } catch (error) {
        // The spec may have been published without a matching checkpoint.
        damaged.add(name);
        throw error;
      }
      knownSpecs.add(name);
      return;
    }
    await writeJsonAtomic(path.join(directory, `${name}.state.json`), state);
  }

  if (!manifestUnavailable && !directoryUnavailable) {
    if (manifest?.version === 1) {
      try {
        if (!Array.isArray(manifest.jobs)) throw unusable();
        const validated = manifest.jobs.map(job => {
          const next = { ...job, updatedAt: job?.updatedAt || job?.createdAt };
          validateJob(next);
          return next;
        });
        if (new Set(validated.map(job => job.runId)).size !== validated.length) throw unusable();
        if (!storageStatus().submissionBlocked) {
          for (const job of validated) {
            // A previous migration may have written this checkpoint before being interrupted.
            if (!jobs.has(job.runId)) {
              await save(job);
              jobs.set(job.runId, job);
            }
          }
          await writeJsonAtomic(`${filePath}.legacy-backup`, manifest);
          await writeJsonAtomic(filePath, { version: 2, storage: "per-job" });
        } else manifestUnavailable = true;
      } catch { manifestUnavailable = true; }
    } else if (manifest === undefined) {
      // Only create a fresh marker if any existing rows could be read.
      if (!damaged.size) {
        try {
          await mkdir(directory, { recursive: true });
          await writeJsonAtomic(filePath, { version: 2, storage: "per-job" });
        } catch { manifestUnavailable = true; }
      }
    } else if (manifest?.version !== 2 || manifest.storage !== "per-job") {
      manifestUnavailable = true;
    }
  }
  return { jobs, save, storageStatus };
}

function validateJob(job) {
  if (!isRecord(job) || typeof job.runId !== "string" || !job.runId || !isRecord(job.spec?.body) ||
      typeof job.spec.provider !== "string" || !job.spec.provider || !states.has(job.state) ||
      typeof job.createdAt !== "string" || !Number.isFinite(Date.parse(job.createdAt)) ||
      typeof job.updatedAt !== "string" || !Number.isFinite(Date.parse(job.updatedAt)) ||
      (job.requestId != null && typeof job.requestId !== "string") ||
      (job.events != null && !Array.isArray(job.events))) throw unusable();
}
