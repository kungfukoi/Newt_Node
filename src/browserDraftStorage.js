import { gunzipSync, gzipSync, strFromU8, strToU8 } from "three/addons/libs/fflate.module.js";

// Only Web Storage gets the compact representation. Project and server files keep
// their ordinary JSON format. Reuse one encoding for both stores and preference edits.
const encoded = new WeakMap();
export function encodeBrowserDraft(draft) {
  if (!draft || typeof draft !== "object") return draft;
  if (encoded.has(draft)) return encoded.get(draft);
  const raw = JSON.stringify(draft);
  let record = draft;
  if (raw.length >= 1024 * 1024) {
    try {
      const bytes = gzipSync(strToU8(raw), { level: 1 });
      const base64 = btoa(strFromU8(bytes, true));
      if (base64.length + 32 < raw.length) record = { newtDraftGzipV1: base64 };
    } catch { /* Still attempt the plain browser backup and the server save. */ }
  }
  encoded.set(draft, record);
  return record;
}

export function decodeBrowserDraft(record) {
  if (typeof record?.newtDraftGzipV1 !== "string") return record;
  const bytes = strToU8(atob(record.newtDraftGzipV1), true);
  return JSON.parse(strFromU8(gunzipSync(bytes)));
}
