import { recordedCostAmount } from "../src/pricingCatalog.js";
import { randomUUID } from "node:crypto";
import { readFileWithRetry, writeFileWithRetry } from "./file-write.js";
import { writeJsonAtomic } from "./json-store.js";

export function createHistoryStore({ filePath, limit = 500, onWrite = async () => {}, onAppend = async () => {}, onProjectionError = console.warn, onRecovery = console.warn, readFile = readFileWithRetry }) {
  let writes = Promise.resolve();
  let projections = Promise.resolve();
  const backupPath = `${filePath}.bak`;

  function parseHistory(text) {
    const value = JSON.parse(text);
    if (!Array.isArray(value) || value.some((item) => !item || typeof item !== "object" || Array.isArray(item))) {
      throw new SyntaxError("Invalid history document");
    }
    return value;
  }

  async function readSnapshot() {
    let text;
    try {
      text = await readFile(filePath, "utf8");
    } catch (error) {
      if (error.code === "ENOENT") {
        let backup;
        try {
          backup = parseHistory(await readFile(backupPath, "utf8"));
        }
        catch (backupError) { if (backupError.code === "ENOENT") return []; throw unavailable(backupError); }
        await writeJsonAtomic(filePath, backup);
        onRecovery("Missing history restored from the last known-good backup.");
        return backup;
      }
      throw unavailable(error);
    }
    try { return parseHistory(text); }
    catch (error) {
      let backup;
      try { backup = parseHistory(await readFile(backupPath, "utf8")); }
      catch { throw unavailable(error); }
      const quarantinePath = `${filePath}.corrupt-${Date.now()}-${randomUUID()}`;
      await writeFileWithRetry(quarantinePath, text, "utf8");
      await writeJsonAtomic(filePath, backup);
      onRecovery("History recovered from the last known-good backup. The damaged document was preserved for recovery.");
      return backup;
    }
  }

  function enqueue(operation) {
    const next = writes.then(operation);
    writes = next.catch(() => {});
    return next;
  }

  async function save(previous, next) {
    await writeJsonAtomic(backupPath, previous);
    await writeJsonAtomic(filePath, next);
    try { await onWrite(next); }
    catch { reportProjectionFailure(); }
  }

  function reportProjectionFailure() {
    try { onProjectionError("Generation History was saved. Some derived records are temporarily unavailable; no generation needs to be resubmitted."); }
    catch { /* Diagnostics must not turn a committed generation into a failure. */ }
  }

  function project(item, history) {
    // Derived stores in order, but never hold the canonical History queue while they run.
    const projection = projections.then(() => onAppend(item, history)).catch(reportProjectionFailure);
    projections = projection.catch(() => {});
    return projection;
  }

  async function mutate(update) {
    return enqueue(async () => {
      const previous = await readSnapshot();
      const next = await update(previous);
      if (next !== previous) await save(previous, next);
      return next;
    });
  }

  return {
    read: () => enqueue(readSnapshot),
    append: async (item, { deduplicate = false } = {}) => {
      const { next, projection } = await enqueue(async () => {
        const previous = await readSnapshot();
        const existing = deduplicate && item.generationRunId && previous.find(entry => entry.generationRunId === item.generationRunId);
        const next = existing ? previous : [item, ...previous].slice(0, limit);
        if (!existing) await save(previous, next);
        // Replaying a run repairs projections from the original receipt, not the retry payload.
        return { next, projection: project(existing || item, previous) };
      });
      await projection;
      return next;
    },
    updateCosts: (updates, keyFor = item => item.id) => mutate((items) => {
      let changed = false;
      const next = items.map(item => {
        const cost = updates.get(keyFor(item));
        const replacesEstimate = item.cost?.estimated !== false && cost?.estimated === false
          && cost?.pricingSource !== "manual-provider-billing";
        if (recordedCostAmount(cost) === null || (recordedCostAmount(item.cost) !== null && !replacesEstimate)) return item;
        changed = true;
        return { ...item, cost };
      });
      return changed ? next : items;
    }),
    remove: (id) => mutate((items) => {
      const next = items.filter((item) => item.id !== id);
      if (next.length === items.length) throw Object.assign(new Error("History item not found."), { statusCode: 404 });
      return next;
    })
  };
}

function unavailable(cause) {
  return Object.assign(new Error("History could not be read. Existing records have been preserved; retry or restore the history backup.", { cause }), {
    code: "HISTORY_UNAVAILABLE", statusCode: 503
  });
}
