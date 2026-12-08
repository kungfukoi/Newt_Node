import { expect, test } from "@playwright/test";
import { openFixture } from "./helpers.mjs";

test("HappyWan keeps one model entry and saves the action on connected video", async ({ page }) => {
  const clip = "/outputs/e2e/motion.mp4";
  const { errors } = await openFixture(page, {
    fixture: {
      nodes: [
        { id: "source", type: "video", x: 20, y: 20, data: { title: "Source", resultUrl: clip, status: "complete" } },
        { id: "happywan", type: "videoModel", x: 440, y: 20, data: {
          title: "Video Model", model: "HappyWan", prompt: "A fox runs into the forest.", settingsOpen: true
        } }
      ],
      edges: [{ id: "source-wire", from: { nodeId: "source", port: "videoOut" }, to: { nodeId: "happywan", port: "referenceVideoIn" } }],
      groups: [], viewport: { x: 10, y: 10, scale: 0.8 }
    },
    settings: { apiKeysFound: true, falKeyConfigured: true, modelProviderPreferences: { veo: "fal" } }
  });
  await page.route("**/api/health", route => route.fulfill({ json: { ok: true, routes: { happyWan: true } } }));
  const requests = [];
  await page.route("**/api/node/generate-video", route => {
    const request = route.request().postDataJSON();
    requests.push(request);
    return route.fulfill({ json: {
      endpoint: "alibaba/happy-wan/" + (request.happyWanAction === "reference" ? "reference-to-video" : request.happyWanAction + "-video"),
      provider: "fal.ai", cost: { amountUsd: 0.6 }, video: { localUrl: clip }
    } });
  });
  const card = page.locator('[data-node-card-id="happywan"]');
  await expect(card.locator("option", { hasText: /^HappyWan$/ })).toHaveCount(1);
  const run = card.locator(".run-node-button").first();
  await expect(card.getByText("Fal · Reference to video")).toBeVisible();
  await run.click();
  await expect.poll(() => requests[0]?.happyWanAction).toBe("reference");
  await expect(run).toBeEnabled();
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(run).toContainText("Edit Video");
  await expect(card.getByLabel("HappyWan duration")).toHaveCount(0);
  await run.click();
  await expect.poll(() => requests[1]?.happyWanAction).toBe("edit");
  await expect(run).toBeEnabled();
  await card.getByRole("button", { name: "Extend", exact: true }).click();
  await card.getByLabel("HappyWan duration").selectOption("12 seconds");
  await expect(run).toContainText("Extend Video");
  await run.click();
  await expect.poll(() => requests[2]?.happyWanAction).toBe("extend");
  expect(requests[2]).toMatchObject({ model: "HappyWan", referenceVideoUrls: [clip], duration: "12 seconds" });
  await expect(card.locator("video")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Nodes", exact: true }).click();
  await expect(card.getByRole("button", { name: "Extend", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(card.getByLabel("HappyWan duration")).toHaveValue("12 seconds");
  expect(errors).toEqual([]);
});
