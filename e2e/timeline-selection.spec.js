import { expect, test } from "@playwright/test";
import { canvasFixture } from "./fixtures.mjs";
import { openFixture } from "./helpers.mjs";

test("Timeline Shift-click and marquee select clips across tracks", async ({ page }) => {
  const fixture = canvasFixture({ timeline: true, scale: 0.7 });
  const { assembly } = fixture.nodes.find(node => node.id === "timeline").data;
  const clip = assembly.tracks[0].clips[0];
  assembly.tracks[0].clips.push({ ...clip, id: "third", start: 4 });
  assembly.tracks.push({ id: "v2", type: "video", clips: [{ ...clip, id: "second" }] });
  const { errors } = await openFixture(page, { fixture });
  const node = page.locator('[data-node-card-id="timeline"]');
  const first = node.locator('[data-clip-id="clip"]');
  const second = node.locator('[data-clip-id="second"]');
  const third = node.locator('[data-clip-id="third"]');
  const selection = node.locator('.assembly-clip.selected');

  await first.click();
  await expect(first).toHaveClass(/\bselected\b/);
  await second.click({ modifiers: ['Shift'] });
  await expect(selection).toHaveCount(2);
  await first.click({ modifiers: ['Shift'] });
  await expect(selection).toHaveCount(1);
  await expect(second).toHaveClass(/\bselected\b/);

  const a = await first.boundingBox();
  const b = await second.boundingBox();
  const drag = async (shift = false) => {
    if (shift) await page.keyboard.down('Shift');
    await page.mouse.move(a.x + a.width + 18, a.y + 5);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 });
    await expect(node.locator('.assembly-selection-marquee')).toBeVisible();
    await page.mouse.up();
    if (shift) await page.keyboard.up('Shift');
  };
  await third.click();
  await drag(true);
  await expect(selection).toHaveCount(3);
  await drag();
  await expect(selection).toHaveCount(2);
  await expect(third).not.toHaveClass(/\bselected\b/);
  await page.keyboard.press('Delete');
  await expect(node.locator('.assembly-clip')).toHaveCount(1);
  await node.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(node.locator('.assembly-clip')).toHaveCount(3);
  expect(errors).toEqual([]);
});

test("Timeline moves marquee-selected clips across tracks and undoes the entire move", async ({ page }) => {
  const fixture = canvasFixture({ timeline: true, scale: 0.7 });
  const { assembly } = fixture.nodes.find(node => node.id === "timeline").data;
  const first = assembly.tracks[0].clips[0];
  first.start = 1;
  assembly.tracks[0].clips.push({ ...first, id: "fixed", start: 7 });
  assembly.tracks.push(
    { id: "v2", type: "video", clips: [{ ...first, id: "second", start: 3.5 }] },
    { id: "v3", type: "video", clips: [] }
  );
  const { errors } = await openFixture(page, { fixture });
  const timeline = page.locator('[data-node-card-id="timeline"]');
  const clip = timeline.locator('[data-clip-id="clip"]');
  const second = timeline.locator('[data-clip-id="second"]');
  const fixed = timeline.locator('[data-clip-id="fixed"]');
  const firstBox = await clip.boundingBox();
  const secondBox = await second.boundingBox();
  const selection = timeline.locator(".assembly-clip.selected");
  const anchorTrack = id => timeline.locator(`[data-track-id="${id}"] [data-clip-id="clip"]`);
  const secondTrack = id => timeline.locator(`[data-track-id="${id}"] [data-clip-id="second"]`);
  const thirdLane = await timeline.locator('[data-track-id="v3"]').boundingBox();

  await page.mouse.move(firstBox.x - 16, firstBox.y + 5);
  await page.mouse.down();
  await page.mouse.move(secondBox.x + secondBox.width / 2, secondBox.y + secondBox.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(selection).toHaveCount(2);

  const pixelsPerSecond = await timeline.locator(".assembly-ruler").evaluate(element => 72 * element.getBoundingClientRect().width / element.offsetWidth);
  const x = firstBox.x + firstBox.width / 2;
  const y = firstBox.y + firstBox.height / 2;
  await page.keyboard.down("Alt");
  await page.mouse.move(x, y);
  await page.mouse.down();
  const newX = x + 1.5 * pixelsPerSecond;
  const nextTrackY = secondBox.y + secondBox.height / 2;
  await page.mouse.move(newX, nextTrackY, { steps: 8 });
  await expect(anchorTrack("v2")).toHaveCSS("left", "180px");
  await expect(secondTrack("v3")).toHaveCSS("left", "360px");

  await page.mouse.move(newX, thirdLane.y + thirdLane.height / 2, { steps: 5 });
  await expect(anchorTrack("v1")).toHaveCount(1);
  await expect(secondTrack("v2")).toHaveCount(1);
  await page.mouse.move(newX, nextTrackY, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await expect(selection).toHaveCount(2);
  await expect(anchorTrack("v2")).toHaveCount(1);
  await expect(secondTrack("v3")).toHaveCount(1);
  await expect(fixed).toHaveCSS("left", "504px");

  await timeline.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(anchorTrack("v1")).toHaveCSS("left", "72px");
  await expect(secondTrack("v2")).toHaveCSS("left", "252px");
  await timeline.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(anchorTrack("v2")).toHaveCSS("left", "180px");
  await expect(secondTrack("v3")).toHaveCSS("left", "360px");
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem("seedance-node-editor-draft-v1"))
    .nodes.find(node => node.id === "timeline").data.assembly.tracks.find(track => track.id === "v2").clips.find(item => item.id === "clip")?.start)).toBe(2.5);
  await page.reload();
  await page.getByRole("button", { name: "Nodes", exact: true }).click();
  await expect(anchorTrack("v2")).toHaveCSS("left", "180px");
  await expect(secondTrack("v3")).toHaveCSS("left", "360px");
  expect(errors).toEqual([]);
});

test("Timeline clip dragging snaps to the playhead and trim handles follow the pointer at canvas zoom", async ({ page }) => {
  const { errors } = await openFixture(page, { timeline: true, scale: 0.7 });
  const node = page.locator('[data-node-card-id="timeline"]');
  const clip = node.locator('[data-clip-id="clip"]');
  const ruler = node.locator('.assembly-ruler');
  const rulerBox = await ruler.boundingBox();
  const pps = await ruler.evaluate(element => 72 * element.getBoundingClientRect().width / element.offsetWidth);
  await page.mouse.click(rulerBox.x + 3.5 * pps, rulerBox.y + rulerBox.height / 2);
  await expect(node.getByLabel('Timeline frame number')).toHaveText('Frame 84');

  const move = async seconds => {
    const box = await clip.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + seconds * pps, y, { steps: 8 });
    await page.mouse.up();
  };
  await move(3.4);
  await expect(clip).toHaveCSS('left', '252px');
  await move(-1.9);
  await expect(clip).toHaveCSS('left', '108px');

  const trim = async (name, delta) => {
    const grip = await clip.getByRole('button', { name }).boundingBox();
    expect(grip.width).toBeGreaterThan(10);
    const x = grip.x + grip.width / 2;
    const y = grip.y + grip.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + delta * pps, y, { steps: 5 });
    await page.mouse.up();
  };
  await trim('Trim clip start', 0.25);
  await expect(clip).toHaveCSS('left', '126px');
  await expect(clip).toHaveCSS('width', '126px');
  await trim('Trim clip end', -0.25);
  await expect(clip).toHaveCSS('width', '108px');
  expect(errors).toEqual([]);
});
