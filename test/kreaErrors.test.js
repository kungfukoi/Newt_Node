import test from "node:test";
import assert from "node:assert/strict";
import { kreaErrorMessage } from "../src/kreaErrors.js";

test("Krea validation preserves field details alongside a generic error", () => {
  const message = kreaErrorMessage({ error: "Validation failed", details: { fieldErrors: { generate_audio: ["This field is no longer accepted"] }, formErrors: [] } });
  assert.match(message, /generate_audio: This field is no longer accepted/);
  assert.match(kreaErrorMessage({ error: { code: "validation_failed", param: "duration", message: "Must be at least 4" } }), /duration: validation_failed: Must be at least 4/);
  assert.match(kreaErrorMessage({ error: "Validation failed", details: [{ path: ["body", "resolution"], message: "Unsupported resolution", input: "private-input" }] }), /resolution: Unsupported resolution/);
});

test("Krea diagnostics never stringify echoed input or entire bodies", () => {
  assert.equal(kreaErrorMessage({ input: "private-prompt", headers: { Authorization: "secret" } }, "Fallback"), "Fallback");
  const message = kreaErrorMessage({ error: "Validation failed", issues: [{ path: ["prompt"], message: "Too long", input: "private-prompt" }] });
  assert.doesNotMatch(message, /private-prompt/);
  assert.ok(kreaErrorMessage({ error: "x".repeat(1000) }).length <= 600);
});

test("Krea internal failures retain existing actionable guidance", () => {
  assert.match(kreaErrorMessage({ error: { code: "internal" } }), /failed internally/);
  assert.match(kreaErrorMessage({ error: { code: "internal", message: "Webhook timed out" } }), /internal: Webhook timed out/);
});
