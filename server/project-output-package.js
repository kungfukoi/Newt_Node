import path from "node:path";
import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import { writeJsonAtomic } from "./json-store.js";
import { projectOutputRecord, readProjectOutputRecord } from "./project-output-store.js";

const outputRecordDirectory = (packagePath) => path.join(packagePath, ".newtnode", "output-records");

export async function writePackageOutputRecord(packagePath, item) {
  const record = projectOutputRecord(item);
  if (!record.items.length) return;
  const fileName = `${createHash("sha256").update(record.id).digest("hex")}.json`;
  const filePath = path.join(outputRecordDirectory(packagePath), fileName);
  try {
    const existing = await readProjectOutputRecord(filePath, fileName);
    if (JSON.stringify(existing) === JSON.stringify(record)) return;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  await writeJsonAtomic(filePath, record);
}

export async function readPackageOutputItems(packagePath, { onRecovery = console.warn } = {}) {
  const directory = outputRecordDirectory(packagePath);
  let files;
  try { files = await readdir(directory); }
  catch (error) { if (error.code === "ENOENT") return []; throw error; }
  const items = [];
  let unavailable = 0;
  for (const file of files.filter((name) => /^[a-f0-9]{64}\.json$/.test(name))) {
    try {
      const record = await readProjectOutputRecord(path.join(directory, file), file);
      for (const item of record.items) items.push(item);
    } catch { unavailable++; }
  }
  if (unavailable) onRecovery("Some package output records could not be read and were preserved. Available outputs are still shown.");
  return items;
}
