import { uiStateApi } from "./api/newtApi.js";
import { decodeBrowserDraft, encodeBrowserDraft } from "./browserDraftStorage.js";
import { readLargeDraft, writeLargeDraft } from "./largeDraftStore.js";

const draftKey = "seedance-node-editor-draft-v1";
const cacheKey = "newt.workspace-recovery";
let state = {}, sessionId = "", revision = 0, saveTimer = null, pending = Promise.resolve(), changedAt = 0;
let sessionDraft;
let largeDraftRaw = "", lastServerChange = -1;
const largeDraftThreshold = 1024 * 1024;
let status = "";
const listeners = new Set();
export const uiSaveStatus = () => status;
export function subscribeUiSave(listener) { listeners.add(listener); return () => listeners.delete(listener); }
function report(message) { status = message; for (const listener of listeners) listener(); }
function session() {
  if (sessionId) return sessionId;
  // Duplicating a tab can copy sessionStorage. A document-local ID prevents two
  // simultaneously open windows from writing the same server slot. Reload still
  // restores its own sessionStorage draft and preferences before saving a new slot.
  sessionId = globalThis.crypto.randomUUID();
  return sessionId;
}
function readBackup(storage, key) {
  try {
    const record = JSON.parse(window[storage].getItem(key));
    if (key === draftKey) return decodeBrowserDraft(record);
    if (record?.state?.draft) record.state.draft = decodeBrowserDraft(record.state.draft);
    return record;
  } catch { return null; }
}
function writeBackup(storage, key, raw) {
  try {
    window[storage].setItem(key, raw);
    return true;
  } catch { return false; }
}
function cacheWebStorage() {
  const { draft, ...preferences } = state;
  const metadata = { sessionId: session(), updatedAt: changedAt, revision };
  // Replace the old full envelope first so its duplicate graph releases quota.
  const tabRecord = { ...metadata, state: preferences, draftStored: false };
  const tabWritable = writeBackup("sessionStorage", cacheKey, JSON.stringify(tabRecord));
  const browserDraft = encodeBrowserDraft(draft);
  if (draft && draft !== sessionDraft && writeBackup("sessionStorage", draftKey, JSON.stringify(browserDraft))) sessionDraft = draft;
  const tabComplete = tabWritable && (!draft || (draft === sessionDraft &&
    writeBackup("sessionStorage", cacheKey, JSON.stringify({ ...tabRecord, draftStored: true }))));
  const sharedComplete = writeBackup("localStorage", cacheKey, JSON.stringify({ ...metadata, state: { ...preferences, draft: browserDraft } }));
  if (!tabComplete && !sharedComplete && lastServerChange !== changedAt) {
    report("Workspace browser backup is full or unavailable. Keep this window open until server recovery saves.");
  }
}
function cache() {
  if (!largeDraftRaw) return cacheWebStorage();
  const snapshot = state;
  const { draft, ...preferences } = snapshot;
  const id = session(), updatedAt = changedAt;
  const pointer = JSON.stringify({ sessionId: id, updatedAt, revision, indexedDraft: true, draftStored: false, state: preferences });
  writeLargeDraft(id, revision, updatedAt, largeDraftRaw).then(() => {
    if (snapshot !== state) return;
    const tab = writeBackup("sessionStorage", cacheKey, pointer);
    const shared = writeBackup("localStorage", cacheKey, pointer);
    if (!tab && !shared) cacheWebStorage();
  }, () => { if (snapshot === state) cacheWebStorage(); });
}
export function uiGet(key, fallback) { return state[key] ?? fallback; }
export function uiSet(key, value) {
  if (JSON.stringify(state[key]) === JSON.stringify(value)) return;
  state = { ...state, [key]: value };
  scheduleSave();
}
export function uiMirrorDraft(raw) {
  try { state = { ...state, draft: JSON.parse(raw) }; } catch { return; }
  largeDraftRaw = raw.length >= largeDraftThreshold && hasDraftDatabase() ? raw : "";
  scheduleSave();
}
function hasDraftDatabase() {
  try { return Boolean(window.indexedDB); } catch { return false; }
}
function scheduleSave() {
  changedAt = Math.max(Date.now(), changedAt + 1);
  cache();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveNow(), 1500);
}
export function saveNow({ closing = false } = {}) {
  clearTimeout(saveTimer); saveTimer = null;
  const payload = { sessionId: session(), revision: ++revision, state: structuredClone(state) };
  const snapshot = state;
  const send = async () => {
    try {
      await uiStateApi.save(payload, { closing });
      if (snapshot === state) lastServerChange = changedAt;
      if (snapshot === state && payload.revision === revision) report("");
      return snapshot === state;
    } catch (error) {
      if (snapshot === state && payload.revision === revision) {
        report(error?.message?.includes("Existing recovery files were preserved")
          ? "Server recovery storage is unreadable. Existing recovery files are preserved. Save your project before closing."
          : "Workspace recovery could not be saved to the server. Save your project or retry before closing.");
      }
      return false;
    }
  };
  // Closing requests may overtake an in-flight save; server revisions prevent rollback.
  if (closing) return send();
  pending = pending.then(send, send);
  return pending;
}
export async function loadUiState() {
  const tab = readBackup("sessionStorage", cacheKey);
  const tabDraft = readBackup("sessionStorage", draftKey);
  const shared = readBackup("localStorage", cacheKey);
  const sameWindow = !tab?.sessionId || shared?.sessionId === tab.sessionId;
  const pointer = tab?.indexedDraft ? tab : (sameWindow && shared?.indexedDraft ? shared : null);
  const databaseDraft = pointer && readLargeDraft(pointer.sessionId).catch(() => null);
  let loaded = {};
  try {
    // Read the previous document's slot, but write to a new slot if this tab was duplicated.
    loaded = await uiStateApi.load(tab?.sessionId || session());
  } catch (error) {
    report(error?.message?.includes("Existing recovery files were preserved")
      ? "Server recovery storage is unreadable. Existing recovery files are preserved; browser recovery will be used if available."
      : "Workspace recovery server is unavailable. Browser recovery is being used; restart the backend if needed.");
  }
  let recovered = loaded;
  if (shared?.state && !shared.indexedDraft && (!tab?.sessionId || shared.sessionId === tab.sessionId) &&
      (shared.updatedAt > (loaded.updatedAt || 0) ||
       (tab?.sessionId && (!loaded.revision || shared.updatedAt === tab.updatedAt)))) recovered = shared;
  const entry = await databaseDraft;
  let indexedDraft;
  // An earlier request can finish on the server after a newer edit was stored
  // locally. Compare same-window revisions before falling back to wall time.
  const serverBehind = entry && recovered === loaded && tab?.sessionId === entry.sessionId && (loaded.revision || 0) <= entry.revision;
  if (entry && (serverBehind || entry.updatedAt >= (recovered.updatedAt || 0))) {
    try {
      indexedDraft = JSON.parse(entry.raw);
      recovered = { ...pointer, updatedAt: entry.updatedAt, state: { ...pointer.state, draft: indexedDraft } };
    } catch { /* Use the remaining recovery copies. */ }
  }
  state = tab?.state || recovered.state || {};
  const legacyDraft = !tab && !shared?.sessionId && !tabDraft && readBackup("localStorage", draftKey);
  let draft;
  if (indexedDraft && (!tab || tab.draftStored === false)) {
    draft = indexedDraft;
  } else if (tab?.draftStored === false) {
    // A previous draft key may still exist after a quota failure.
    draft = (recovered === shared || loaded.revision ? recovered.state?.draft : null) || tabDraft || recovered.state?.draft;
  } else {
    draft = tabDraft || tab?.state?.draft || legacyDraft || recovered.state?.draft;
  }
  if (draft) state = { ...state, draft };
  sessionDraft = tabDraft;
  const raw = draft && hasDraftDatabase() ? (draft === indexedDraft ? entry.raw : JSON.stringify(draft)) : "";
  largeDraftRaw = raw.length >= largeDraftThreshold ? raw : "";
  if (draft && draft !== tabDraft && !largeDraftRaw && writeBackup("sessionStorage", draftKey, JSON.stringify(encodeBrowserDraft(draft)))) {
    sessionDraft = draft;
    if (draft === legacyDraft) {
      try { window.localStorage.removeItem(draftKey); } catch { /* keep recoverable legacy data */ }
    }
  }
  revision = Math.max(revision, tab?.revision || 0, recovered.revision || 0);
  changedAt = tab?.updatedAt || recovered.updatedAt || 0;
  return state;
}
export function installUiStateFlush() {
  const flush = () => { if (saveTimer) void saveNow({ closing: true }); };
  const hidden = () => { if (document.visibilityState === "hidden") flush(); };
  document.addEventListener("visibilitychange", hidden);
  // Run after draft persistence has mirrored its final pagehide snapshot.
  const pagehide = () => queueMicrotask(flush);
  window.addEventListener("pagehide", pagehide);
  return () => { document.removeEventListener("visibilitychange", hidden); window.removeEventListener("pagehide", pagehide); };
}
