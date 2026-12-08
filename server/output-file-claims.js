import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, mkdtemp, readdir, rename, rmdir, unlink, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import path from "node:path";
import { retryTransientFileOperation } from "./file-write.js";

const scopes = new AsyncLocalStorage();
const host = createHash("sha256").update(hostname()).digest("hex").slice(0, 16);

function claimDirectory(filePath) {
  const name = path.basename(filePath).normalize("NFC").toLowerCase();
  const digest = createHash("sha256").update(name).digest("hex");
  return path.join(path.dirname(filePath), ".newt-claim-" + digest);
}

async function exists(filePath) {
  try { await lstat(filePath); return true; }
  catch (error) { if (error.code === "ENOENT") return false; throw error; }
}

async function removeOwnedClaim(directory, owner) {
  try { await retryTransientFileOperation(() => unlink(path.join(directory, owner))); }
  catch (error) { if (error.code === "ENOENT") return; throw error; }
  try { await retryTransientFileOperation(() => rmdir(directory)); }
  catch (error) { if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes(error.code)) throw error; }
}

async function occupiedClaim(directory, reclaim) {
  let entries;
  try {
    if (!(await lstat(directory)).isDirectory()) return true;
    entries = await readdir(directory);
  }
  catch (error) { if (error.code === "ENOENT") return false; throw error; }
  // Acquisition always publishes a populated directory. An empty one can only
  // be left by a release interrupted between unlink and rmdir.
  if (!entries.length) {
    if (reclaim) {
      try { await rmdir(directory); }
      catch (error) {
        if (["ENOTEMPTY", "EEXIST"].includes(error.code)) return true;
        if (error.code !== "ENOENT") throw error;
      }
    }
    return false;
  }
  const owner = entries[0];
  if (entries.length !== 1 || !owner.startsWith(host + ".") || !/^[a-f0-9]{16}\.\d+\.[a-f0-9-]{36}$/.test(owner)) return true;
  const pid = Number(owner.split(".")[1]);
  if (!Number.isSafeInteger(pid) || pid <= 0 || pid === process.pid) return true;
  try { process.kill(pid, 0); return true; }
  catch (error) { if (error.code !== "ESRCH") return true; }
  if (reclaim) await removeOwnedClaim(directory, owner);
  return false;
}

function collision() {
  return Object.assign(new Error("Output filename already exists or is in use."), { code: "EEXIST" });
}

export async function checkOutputFile(filePath, reserve) {
  const directory = claimDirectory(filePath);
  if (await exists(filePath) || await occupiedClaim(directory, reserve)) throw collision();
  if (!reserve) return;
  await mkdir(path.dirname(filePath), { recursive: true });
  // Publish a populated directory atomically. Readers can identify a crashed local owner
  // without ever expiring a slow writer, including one in a different Newt instance.
  const staging = await mkdtemp(path.join(path.dirname(filePath), ".newt-claim-tmp-"));
  const owner = [host, process.pid, randomUUID()].join(".");
  let published = false;
  try {
    await writeFile(path.join(staging, owner), "");
    try { await rename(staging, directory); }
    catch (error) {
      if (["EEXIST", "ENOTEMPTY"].includes(error.code) || await exists(directory)) throw collision();
      throw error;
    }
    published = true;
    if (await exists(filePath)) throw collision();
    scopes.getStore()?.push(() => removeOwnedClaim(directory, owner));
  } catch (error) {
    if (published) await removeOwnedClaim(directory, owner);
    throw error;
  } finally {
    if (!published) {
      await unlink(path.join(staging, owner)).catch(error => { if (error.code !== "ENOENT") throw error; });
      await rmdir(staging);
    }
  }
}

async function releaseClaims(claims) {
  // Cleanup trouble must not turn a published file into a failed generation.
  await Promise.all(claims.splice(0).map(release => release().catch(error => {
    console.error("Could not release an Output filename claim:", error.code || error.message);
  })));
}

export function withOutputFileClaims(operation) {
  return scopes.run([], async () => {
    const claims = scopes.getStore();
    try { return await operation(); }
    finally { await releaseClaims(claims); }
  });
}

// A view disconnecting does not cancel its backend writer. Release only when the
// handler sends its terminal response. Detached jobs own separate operation scopes.
export function outputFileClaimMiddleware(_req, response, next) {
  const claims = [];
  const originalEnd = response.end;
  response.end = function (...args) {
    response.end = originalEnd;
    try { return originalEnd.apply(this, args); }
    finally { void releaseClaims(claims); }
  };
  scopes.run(claims, next);
}
