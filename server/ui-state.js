import path from "node:path";
import { readFileWithRetry } from "./file-write.js";
import { writeJsonAtomic } from "./json-store.js";

const isRecord = value => value && typeof value === "object" && !Array.isArray(value);
const validId = id => typeof id === "string" && /^[a-zA-Z0-9-]{1,80}$/.test(id);
const validState = state => isRecord(state) &&
  (!state.draft || (Array.isArray(state.draft.nodes) && Array.isArray(state.draft.edges)));
const unavailable = () => Object.assign(new Error("Workspace recovery storage is unreadable. Existing recovery files were preserved."), {
  code: "WORKSPACE_RECOVERY_UNAVAILABLE"
});

function decodeStore(saved) {
  if (!isRecord(saved)) throw unavailable();
  if (!Object.hasOwn(saved, "version") && !Object.hasOwn(saved, "sessions")) {
    if (!validState(saved)) throw unavailable();
    return { version: 1, sessions: {}, legacy: saved };
  }
  if (saved.version !== 1 || !isRecord(saved.sessions) || (saved.legacy != null && !validState(saved.legacy))) throw unavailable();
  for (const [id, entry] of Object.entries(saved.sessions)) {
    if (!validId(id) || !isRecord(entry) || !validState(entry.state) ||
        !Number.isSafeInteger(entry.revision) || entry.revision < 1 || !Number.isFinite(entry.updatedAt)) throw unavailable();
  }
  return saved;
}

async function readRecoveryJson(file) {
  return JSON.parse(await readFileWithRetry(file, "utf8"));
}

// Independent recovery slots for each window, with serialized atomic writes.
// Never treat an unreadable primary (or an unreadable fallback) as an empty store.
export function registerUiStateRoutes(app, { dataDir, read = readRecoveryJson, write = writeJsonAtomic } = {}) {
  const file = path.join(dataDir, "ui-state.json");
  const backup = file + ".bak";
  let pending = Promise.resolve();
  const load = async () => {
    try { return { store: decodeStore(await read(file)), primary: true }; }
    catch (error) {
      if (error.code !== "ENOENT") throw unavailable();
      try { return { store: decodeStore(await read(backup)), primary: false }; }
      catch (backupError) {
        if (backupError.code !== "ENOENT") throw unavailable();
        return { store: { version: 1, sessions: {} }, primary: false };
      }
    }
  };
  app.get("/api/ui-state", async (req, res) => {
    try {
      await pending;
      const { store } = await load();
      const own = validId(req.query?.sessionId) ? store.sessions[req.query.sessionId] : null;
      const entry = own || store.sessions[store.lastSessionId];
      res.json({ state: entry?.state || store.legacy || {}, revision: own?.revision || 0, updatedAt: entry?.updatedAt || 0 });
    } catch { res.status(503).json({ error: unavailable().message }); }
  });
  app.put("/api/ui-state", async (req, res) => {
    const { state, sessionId, revision } = req.body || {};
    if (!validId(sessionId) || !Number.isSafeInteger(revision) || revision < 1 || !validState(state)) {
      return res.status(400).json({ error: "Expected a window session, revision and valid workspace state." });
    }
    const operation = pending.then(async () => {
      const { store, primary } = await load();
      if ((store.sessions[sessionId]?.revision || 0) >= revision) return;
      const sessions = { ...store.sessions, [sessionId]: { state, revision, updatedAt: Date.now() } };
      const next = {
        version: 1, lastSessionId: sessionId,
        sessions: Object.fromEntries(Object.entries(sessions).sort((a, b) => b[1].updatedAt - a[1].updatedAt).slice(0, 20))
      };
      if (primary) await write(backup, store);
      await write(file, next);
    });
    pending = operation.catch(() => {});
    try { await operation; res.json({ ok: true }); }
    catch (error) {
      const blocked = error.code === "WORKSPACE_RECOVERY_UNAVAILABLE";
      res.status(blocked ? 503 : 500).json({ error: blocked ? error.message : "Could not save workspace recovery. Your open project is unchanged." });
    }
  });
}
