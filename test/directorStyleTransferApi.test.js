import test from "node:test";
import assert from "node:assert/strict";
import { nodeApi } from "../src/api/newtApi.js";

test("StyleTransfer checks backend support before submitting paid Director work", async () => {
  const original = globalThis.fetch;
  const calls = [];
  let supported = false;
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), method: options?.method || "GET" });
    return new Response(JSON.stringify(String(url).endsWith("/api/health")
      ? { routes: supported ? { directorStyleTransfer: true, directorStyleTransferReferencePlan: 2 } : {} }
      : { action: "style", approach: "style-transfer", styleDirection: "Ink illustration" }), { headers: { "Content-Type": "application/json" } });
  };
  try {
    await assert.rejects(nodeApi.runSkillDirector({ approach: "style-transfer" }), /Restart NewtNode/);
    assert.equal(calls.filter(call => call.method === "POST").length, 0);
    supported = true;
    const result = await nodeApi.runSkillDirector({ approach: "style-transfer" });
    assert.equal(result.data.approach, "style-transfer");
    assert.equal(calls.filter(call => call.method === "POST").length, 1);
    calls.length = 0;
    await nodeApi.runSkillDirector({ approach: "cinematic" });
    assert.deepEqual(calls.map(call => call.method), ["POST"]);
  } finally { globalThis.fetch = original; }
});
