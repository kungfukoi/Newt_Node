import { test, expect } from "@playwright/test";
import { openFixture } from "./helpers.mjs";
import ffmpeg from "ffmpeg-static";
import { fileURLToPath } from "node:url";
import { timeSlicePreview } from "../server/routes/timeSlice.js";

test("Warp Director keys individual pins and confines motion to the drawn boundary", async ({page})=>{
  const fixture={nodes:[{id:"mo",type:"mograph",x:100,y:10,data:{title:"MoGraph",moGraphTool:"Warp Director",moGraphSample:true}}],
    edges:[],groups:[],viewport:{x:20,y:20,scale:.8}};
  const {errors}=await openFixture(page,{fixture});
  await page.locator(".mograph-open").click();
  const editor=page.frameLocator(".mograph-modal iframe");
  const screen=editor.locator("#screen");
  await expect(editor.locator("#state")).toHaveText("Edit");
  await screen.click();
  await editor.locator("#rowsRange").fill("1");
  await expect(editor.locator("#count")).toHaveText("13 pts");
  const rect=await screen.boundingBox();
  const edge=Math.min(rect.width,rect.height);
  const move=(x,y)=>page.mouse.move(rect.x+rect.width/2+x*edge,rect.y+rect.height/2+y*edge,{steps:5});
  await move(.14,0);
  await page.mouse.down();
  await move(.21,.04);
  await page.mouse.up();
  await expect(editor.locator(".diamond")).toHaveCount(1);
  const pixels=()=>screen.evaluate(c=>c.toDataURL());
  await editor.getByText("Source",{exact:true}).click();
  const source=await pixels();
  await editor.getByText("Overlay",{exact:true}).click();
  expect(await pixels()!==source).toBe(true);
  await editor.locator("#lasso").click();
  await move(-.3,-.3);
  await page.mouse.down();
  await move(-.25,-.3);
  await move(-.25,-.2);
  await move(-.3,-.2);
  await page.mouse.up();
  await expect(editor.locator("#clear")).toBeEnabled();
  await editor.getByText("Overlay",{exact:true}).click();
  expect(await pixels()===source).toBe(true);
  await editor.locator("#clear").click();
  expect(await pixels()!==source).toBe(true);
  expect(errors).toEqual([]);
});

test("Warp Director keeps clouds editable and renders the deformed image independently of Face Director", async ({ page }) => {
  const fixture = {
    nodes: [{id:"mix",type:"audio",x:0,y:0,data:{title:"Mix",resultUrl:"/uploads/fixture/speech.wav"}},
      {id:"mo",type:"mograph",x:440,y:10,data:{title:"MoGraph",moGraphSample:true,moGraphMode:"Rig"}}],
    edges:[{id:"sound",from:{nodeId:"mix",port:"audioOut"},to:{nodeId:"mo",port:"audioIn"}}],
    groups:[],viewport:{x:20,y:20,scale:.8}
  };
  const {errors} = await openFixture(page,{fixture});
  const card=page.locator(".mograph-body"), editor=page.frameLocator(".mograph-modal iframe");
  const tool=card.getByLabel("MoGraph tool"), output=card.locator('[aria-label="MoGraph output"]');
  const calls=[];
  await page.route("**/api/mograph/price?*",route=>route.fulfill({json:{usd:1.25}}));
  await page.route("**/api/node/mograph",route=>{
    const payload=route.request().postDataBuffer().toString("latin1");
    calls.push({warp:payload.includes("Warp Director"),paid:payload.includes('filename="portrait.png"'),
      frames:payload.includes('filename="guide.bin"'),audio:payload.includes("/uploads/fixture/speech.wav")});
    return route.fulfill({json:{item:{type:"video",url:"/outputs/e2e/warp.mp4",fileName:"warp.mp4"}}});
  });
  await tool.selectOption("Warp Director");
  await expect(output).toHaveValue("Overlay");
  await expect(card.locator(".run-node-button")).toBeDisabled();
  await card.locator(".mograph-open").click();
  const screen=editor.locator("#screen");
  const pixels=()=>screen.evaluate(c=>c.toDataURL());
  await editor.locator("#duration").selectOption("73");
  await editor.getByRole("button",{name:"Ripple",exact:true}).click();
  await screen.click();
  await expect(editor.locator("#count")).toHaveText("73 pts");
  await editor.locator("#arcRange").fill("0");
  await expect(editor.locator("#count")).toHaveText("5 pts");
  await editor.locator("#undo").click();
  await editor.getByRole("button",{name:"Pulse",exact:true}).click();
  await expect(editor.locator(".diamond")).toHaveCount(5);
  await editor.getByRole("button",{name:"Source",exact:true}).click();
  const original=await pixels();
  await editor.getByRole("button",{name:"Overlay",exact:true}).click();
  expect((await pixels())===original).toBe(false);
  await editor.locator("#first").click();
  expect((await pixels())===original).toBe(true);
  await editor.locator("#play").click();
  await expect.poll(async()=>(await pixels())!==original).toBe(true);
  await editor.locator("#play").click();
  await editor.getByRole("button",{name:"Edit",exact:true}).click();
  await editor.locator("#route").click();
  await editor.locator("#outputAudio").selectOption({index:1});
  await editor.locator("#save").click();
  await editor.locator("#apply").click();
  await tool.selectOption("Face Director");
  await expect(output).toHaveValue("Rig");
  await tool.selectOption("Warp Director");
  await card.locator(".mograph-open").click();
  await expect(editor.locator("#count")).toHaveText("73 pts");
  await expect(editor.locator("#saved")).toContainText("Ripple");
  await expect(editor.locator("#routes")).toContainText("Mix");
  await editor.locator("#cancel").click();
  await card.locator(".run-node-button").click();
  await expect.poll(()=>calls.length,{timeout:30000}).toBe(1);
  await output.selectOption("fal");
  await expect(card.locator(".run-node-button")).toContainText("$1.250");
  await card.locator(".run-node-button").click();
  await expect.poll(()=>calls.length,{timeout:30000}).toBe(2);
  expect(calls).toEqual([false,true].map(paid=>({warp:true,paid,frames:true,audio:true})));
  expect(errors).toEqual([]);
});

test("TimeSlice uses connected videos, preserves settings and runs independently of Face Director", async ({ page }) => {
  const source = id => ({ id, type:"video", x:0, y:id==="a"?0:550, data:{title:id, resultUrl:"/outputs/e2e/"+id+".mp4"} });
  const fixture = { nodes:[source("a"),source("b"),{id:"mo",type:"mograph",x:430,y:20,data:{
    title:"MoGraph",moGraphTool:"TimeSlice",moGraphMode:"fal",timeSlice:{effect:"Dual",slices:17}}}],
    edges:["a","b"].map((id,i)=>({id,from:{nodeId:id,port:"videoOut"},to:{nodeId:"mo",port:i?"videoBIn":"videoIn"}})),
    groups:[],viewport:{x:10,y:10,scale:.85} };
  const { errors } = await openFixture(page,{fixture});
  const card = page.locator(".mograph-body");
  const editor = page.getByRole("dialog",{name:"TimeSlice editor"});
  const filePath=fileURLToPath(new URL("./.generated/motion.mp4",import.meta.url));
  await page.route("**/api/mograph/timeslice-preview",async route=>{
    const sheet=await timeSlicePreview(route.request().postDataJSON(),{ffmpeg,resolveAsset:async()=>({filePath}),probeVideoFile:async()=>({fps:24,num_frames:48})});
    return route.fulfill({json:sheet});
  });
  await expect(card.getByLabel("MoGraph tool")).toHaveValue("TimeSlice");
  await card.getByRole("button",{name:/Open TimeSlice/}).click();
  await expect(editor.getByLabel("Slices", {exact:true})).toHaveValue("17");
  await expect(editor.getByLabel("Pattern",{exact:true})).toBeVisible();
  const screen=editor.getByLabel("TimeSlice live preview");
  await expect(screen).toBeVisible();
  const pixels=()=>screen.evaluate(canvas=>canvas.toDataURL());
  const initial=await pixels();
  await expect.poll(async()=>(await pixels())!==initial).toBe(true);
  await editor.getByRole("button",{name:"Pause"}).click();
  await editor.getByLabel("Preview frame").fill("12");
  await expect(editor.locator(".slice-transport output")).toHaveText("13 / 48");
  const paused=await pixels();
  await editor.getByLabel("Angle (°) slider",{exact:true}).fill("90");
  await expect.poll(async()=>(await pixels())!==paused).toBe(true);
  const beforeShuffle=await pixels();
  await editor.getByRole("button",{name:"Randomize slices"}).click();
  const shuffledCount=await editor.getByLabel("Slices",{exact:true}).inputValue();
  const shuffledAngle=await editor.getByLabel("Angle (°)",{exact:true}).inputValue();
  expect(shuffledCount).not.toBe("17");
  expect(shuffledAngle).not.toBe("90");
  await expect(editor.getByLabel("Effect",{exact:true})).toHaveValue("Dual");
  await expect(editor.locator(".slice-transport output")).toHaveText("13 / 48");
  await expect.poll(async()=>(await pixels())!==beforeShuffle).toBe(true);
  await editor.getByRole("button",{name:"Apply"}).click();
  let submission;
  await page.route("**/api/node/mograph",route=>{
    submission=route.request().postDataBuffer().toString("utf8");
    return route.fulfill({json:{item:{type:"video",url:"/outputs/e2e/sliced.mp4",fileName:"sliced.mp4"}}});
  });
  await card.locator(".run-node-button").click();
  await expect.poll(()=>submission).toContain("/outputs/e2e/b.mp4");
  expect(submission).toContain('"slices":'+shuffledCount);
  await card.getByLabel("MoGraph tool").selectOption("Face Director");
  await expect(card.locator(".mograph-open")).toBeVisible();
  await card.getByLabel("MoGraph tool").selectOption("TimeSlice");
  await expect(card.locator(".run-node-button")).toBeEnabled();
  await card.getByRole("button",{name:/Open TimeSlice/}).click();
  await expect(editor.getByLabel("Angle (°)",{exact:true})).toHaveValue(shuffledAngle);
  await expect(editor.getByLabel("Slices",{exact:true})).toHaveValue(shuffledCount);
  await editor.getByLabel("Effect",{exact:true}).selectOption("Wave");
  await expect(editor.getByLabel("Wave speed",{exact:true})).toBeVisible();
  await expect(editor.getByLabel("Pattern")).toHaveCount(0);
  await editor.getByRole("button",{name:"Cancel"}).click();
  await expect(card.getByRole("button",{name:"Open TimeSlice · Dual"})).toBeVisible();
  expect(errors).toEqual([]);
});

test("MoGraph opens Face Director, applies depth and audio curves and keeps results in the node", async ({ page }) => {
  const fixture = {
    nodes: [
      { id: "mo", type: "mograph", x: 420, y: 20, data: { title: "MoGraph", moGraphAudioCount: 2, moGraphMode: "Control" } },
      { id: "portrait", type: "image", x: 15, y: 20, data: { title: "Portrait", resultUrl: "/mograph/Mara.png" } },
      { id: "depth", type: "image", x: 15, y: 510, data: { title: "Depth", resultUrl: "/outputs/e2e/landscape.png" } },
      { id: "audio", type: "audio", x: 15, y: 950, data: { title: "Kick", resultUrl: "/uploads/fixture/speech.wav" } },
      { id: "snare", type: "audio", x: 420, y: 950, data: { title: "Snare", resultUrl: "/uploads/fixture/speech.wav" } },
      { id: "preview", type: "preview", x: 860, y: 20, data: { title: "Viewer" } }
    ],
    edges: [
      { id: "face", from: { nodeId: "portrait", port: "imageOut" }, to: { nodeId: "mo", port: "imageIn" } },
      { id: "map", from: { nodeId: "depth", port: "imageOut" }, to: { nodeId: "mo", port: "depthIn" } },
      { id: "driver", from: { nodeId: "audio", port: "audioOut" }, to: { nodeId: "mo", port: "audioIn" } },
      { id: "driver2", from: { nodeId: "snare", port: "audioOut" }, to: { nodeId: "mo", port: "audio2In" } },
      { id: "result", from: { nodeId: "mo", port: "videoOut" }, to: { nodeId: "preview", port: "sourceIn" } }
    ], groups: [], viewport: { x: 30, y: 30, scale: .8 }
  };
  const { errors } = await openFixture(page, { fixture });
  const card = page.locator(".mograph-body");
  const editor = page.frameLocator(".mograph-modal iframe");
  let submissions = 0;
  const forms = [];
  await page.route("**/api/node/mograph", route => {
    submissions++;
    const form = route.request().postDataBuffer().toString("latin1", 0, 4096);
    forms.push(form);
    return route.fulfill({ json: { item: { type: "video", label: "Control map", fileName: "motion.mp4", url: "/outputs/e2e/motion.mp4" } } });
  });
  const audioRow = n => card.locator(".node-row").filter({ has: page.getByText("Audio " + n, {exact:true}) });
  await expect(audioRow(2).getByRole("button", {name:"Remove last audio input"})).toBeDisabled();
  await audioRow(2).getByRole("button", {name:"Add audio input"}).click();
  await expect(card.locator(".mograph-track")).toHaveCount(3);
  await audioRow(3).getByRole("button", {name:"Remove last audio input"}).click();
  await expect(card.locator(".mograph-track")).toHaveCount(2);
  await card.locator(".mograph-open").click();
  await expect(editor.locator("#depthState")).toContainText("Connected map");
  await expect(editor.locator("#monitor option")).toHaveCount(3);
  await expect(editor.locator("#outputAudio")).toHaveValue("");
  await expect(editor.locator("#outputResolution")).toHaveValue("640 px");
  expect(await editor.locator("#outputResolution option").allTextContents()).toEqual(["4K","1080p","720p","480p","640 px"]);
  await editor.locator("#outputRatio").selectOption("9:16");
  await editor.locator("#outputResolution").selectOption("720p");
  await expect(editor.locator("#outputDimensions")).toHaveText("720 × 1280 · 24 fps");
  const preview = await editor.locator("#screen").boundingBox();
  expect(preview.width / preview.height).toBeCloseTo(9/16, 2);
  await editor.locator("#outputAudio").selectOption("audioIn:audio:audioOut");
  await expect(editor.locator("#monitor")).toHaveValue("audioIn:audio:audioOut");
  await editor.locator("#monitor").selectOption("audio2In:snare:audioOut");
  await expect(editor.locator("#outputAudio")).toHaveValue("audioIn:audio:audioOut");
  await editor.locator("#routingButton").click();
  const add = editor.locator("#addRouteRow");
  await add.locator("select").first().selectOption("audioIn:audio:audioOut");
  await add.locator("select").last().selectOption("pitch");
  await add.locator("button").click();
  await add.locator("select").first().selectOption("audio2In:snare:audioOut");
  await add.locator("select").last().selectOption("left");
  await add.locator("button").click();
  await editor.locator(".assignment .editRoute").first().click();
  await editor.locator("[name=strength]").fill("17");
  await editor.getByText("Save assignment").click();
  await editor.locator("#newAudioFx").click();
  await editor.locator("#fxTrack").selectOption("audio2In:snare:audioOut");
  await editor.locator("#applyFx").click();
  await expect(editor.locator("#routingCount")).toHaveText("3");
  await editor.locator("#invertDepth").check();
  await editor.locator("#length").selectOption("73");
  await editor.locator("#curve").click();
  await expect(editor.locator("[name=mode] option")).toHaveCount(7);
  await editor.locator("[name=source]").selectOption("Audio");
  await editor.locator("[name=track]").selectOption("audioIn:audio:audioOut");
  await editor.locator("[name=mode]").selectOption("bipolar_swing");
  await editor.getByText("Apply as keys").click();
  await editor.locator("#apply").click();
  await expect(card.locator(".mograph-open")).toContainText("3s");
  await card.locator(".run-node-button").click();
  await expect(page.locator('[data-node-card-id="preview"]')).toContainText("motion.mp4");
  await card.locator(".mograph-open").click();
  await expect(editor.locator("#outputAudio")).toHaveValue("audioIn:audio:audioOut");
  await expect(editor.locator("#outputRatio")).toHaveValue("9:16");
  await expect(editor.locator("#outputResolution")).toHaveValue("720p");
  expect(forms[0]).toContain('name="ratio"\r\n\r\n9:16');
  expect(forms[0]).toContain('name="resolution"\r\n\r\n720p');
  await expect(editor.locator("#invertDepth")).toBeChecked();
  await expect(editor.locator("#length")).toHaveValue("73");
  await expect(editor.locator("#monitor")).toHaveValue("audio2In:snare:audioOut");
  await editor.locator("#routingButton").click();
  await expect(editor.locator(".assignment select").nth(0)).toHaveValue("audioIn:audio:audioOut");
  await expect(editor.locator(".assignment select").nth(1)).toHaveValue("pitch");
  await expect(editor.locator(".assignment select").nth(2)).toHaveValue("audio2In:snare:audioOut");
  await expect(editor.locator(".assignment select").nth(3)).toHaveValue("left");
  await expect(editor.locator(".assignment input[type=number]").first()).toHaveValue("17");
  await expect(editor.locator(".routeEffect select")).toHaveValue("audio2In:snare:audioOut");
  await editor.locator("#routesDone").click();
  await editor.locator("#results").click();
  await expect(editor.locator("#comparison")).toHaveAttribute("src", "/outputs/e2e/motion.mp4");
  await editor.locator(".close").click();
  await editor.locator("#cancel").click();
  await page.route("**/api/mograph/price?*", route => route.fulfill({ json: { usd: 1.25 } }));
  await card.locator('[aria-label="MoGraph output"]').selectOption("fal");
  let dialogs = 0;
  page.on("dialog", async dialog => { dialogs++; await dialog.dismiss(); });
  await expect(card.locator(".run-node-button")).toContainText("$1.250");
  expect(forms[0]).toContain('name="soundtrackName"\r\n\r\nKick');
  expect(forms[0].match(/name="soundtrackUrl"/g)).toHaveLength(1);
  await card.locator(".mograph-audio-copy").click();
  await expect.poll(() => forms.length).toBe(2);
  expect(forms[1]).toContain('name="mode"\r\n\r\nSoundtrack');
  expect(forms[1]).toContain('name="sourceVideoUrl"\r\n\r\n/outputs/e2e/motion.mp4');
  expect(forms[1]).not.toContain('name="approved"');
  await expect(card.locator(".run-node-button")).toBeEnabled();
  await card.locator(".run-node-button").click();
  await expect.poll(() => submissions).toBe(3);
  expect(forms[2]).toContain('name="soundtrackName"\r\n\r\nKick');
  await expect(card.locator(".run-node-button")).toBeEnabled();
  expect(dialogs).toBe(0);
  expect(errors).toEqual([]);
});

test("four audio wires on a single MoGraph input remain individually routable", async ({ page }) => {
  const titles = ["Kick-main", "Low-Signal-144", "Snare-and-claps", "Hi-hats"];
  const stems = titles.map((title, i) => ({ id: "stem-" + i, type: "audio", x: 10, y: 250 * i,
    data: { title, resultUrl: "/uploads/fixture/speech.wav" } }));
  const fixture = {
    nodes: [...stems, { id: "mo", type: "mograph", x: 450, y: 20, data: { title: "MoGraph", moGraphSample: true } }],
    edges: stems.map(s => ({ id: "link-" + s.id, from: { nodeId: s.id, port: "audioOut" }, to: { nodeId: "mo", port: "audioIn" } })),
    groups: [], viewport: { x: 30, y: 30, scale: .8 }
  };
  const { errors } = await openFixture(page, { fixture });
  const card = page.locator(".mograph-body");
  const editor = page.frameLocator(".mograph-modal iframe");
  const labels = titles.map((name, i) => "Audio 1." + (i + 1) + " · " + name);
  await expect(card.locator(".mograph-track")).toContainText("4 tracks");
  await card.locator(".mograph-open").click();
  await expect(editor.locator("#monitor option")).toHaveText([...labels, "Muted"]);
  await editor.locator("#monitor").selectOption({ label: labels[1] });
  await editor.locator("#routingButton").click();
  const add = editor.locator("#addRouteRow");
  await expect(add.locator("select").first().locator("option")).toHaveText(labels);
  for (const [index, target] of [[0, "pitch"], [2, "left"]]) {
    await add.locator("select").first().selectOption({ label: labels[index] });
    await add.locator("select").last().selectOption(target);
    await add.locator("button").click();
  }
  await editor.locator("#newAudioFx").click();
  await expect(editor.locator("#fxTrack option")).toHaveText(labels);
  await editor.locator("#fxTrack").selectOption({ label: labels[3] });
  await editor.locator("#applyFx").click();
  await editor.locator("#apply").click();
  await card.locator(".mograph-open").click();
  await expect(editor.locator("#monitor option:checked")).toHaveText(labels[1]);
  await editor.locator("#routingButton").click();
  await expect(editor.locator(".assignment select[aria-label='Driver track'] option:checked")).toHaveText([labels[0], labels[2]]);
  await expect(editor.locator(".routeEffect option:checked")).toHaveText(labels[3]);
  await editor.locator("#routesDone").click();
  await editor.locator("#curve").click();
  await expect(editor.locator("[name=track] option")).toHaveText(labels);
  expect(errors).toEqual([]);
});

test("Face Director sends an open-eye brow wave and saves the Keep open override", async ({ page }) => {
  const tracks = {
    Eyes: [{ t: 0, v: { look: 0, vertical: 0, blinkL: 0, blinkR: 0 }, ease: "Smooth" }],
    Brows: [], BrowL: [], BrowR: [], Mouth: [], Head: [],
    fx: [{ motion: "eyebrow_wave_wink", bpm: 144, beats: 2 }, { motion: "rodent_chew_circle" }]
  };
  const data = { title: "MoGraph", moGraphMode: "Control", moGraphSample: true,
    moGraphTake: { n: 121, t: 0, selection: "Eyes", bank: [], tracks } };
  const fixture = { nodes: [{ id: "mo", type: "mograph", x: 80, y: 25, data }],
    edges: [], groups: [], viewport: { x: 10, y: 10, scale: .85 } };
  const { errors } = await openFixture(page, { fixture });
  await page.route("**/api/mograph/price?*", route => route.fulfill({ json: { usd: 1.25 } }));
  const modes = [];
  await page.route("**/mograph/open-eyes.mjs", route => route.fulfill({
    contentType: "text/javascript", body: "export async function openEyes() { return { n: 121, frames: new Blob(['test']) }; }"
  }));
  let prompt;
  await page.route("**/api/node/mograph", route => {
    const body = route.request().postDataBuffer();
    const header = body.toString("utf8", 0, 4096);
    const mode = header.match(/name="mode"\r\n\r\n(\w+)/)?.[1];
    modes.push(mode);
    if (mode === "OpenEyes") {
      expect(header).not.toContain('name="approved"');
      expect(header).toContain('name="sourceVideoUrl"');
      const fileName = "corrected-" + modes.length + ".mp4";
      return route.fulfill({ json: { item: { type: "video", fileName, url: "/outputs/e2e/" + fileName } } });
    }
    const index = body.indexOf('name="prompt"');
    prompt = body.toString("utf8", index, index + 600).split("\r\n")[2];
    return route.fulfill({ json: { item: { type: "video", fileName: "motion.mp4", url: "/outputs/e2e/motion.mp4" } } });
  });
  const card = page.locator(".mograph-body");
  const editor = page.frameLocator(".mograph-modal iframe");
  await card.getByLabel("MoGraph output").selectOption("fal");
  await card.locator(".run-node-button").click();
  await expect.poll(() => prompt).toContain("stay naturally open");
  expect(prompt).toContain("eyebrows");
  expect(prompt).not.toMatch(/wink/i);
  await expect(card.locator(".run-node-button")).toBeEnabled();
  await card.locator(".mograph-open").click();
  expect(modes).toEqual(["fal", "OpenEyes"]);
  await editor.locator("#results").click();
  await expect(editor.locator("#clips button")).toHaveCount(2);
  await expect(editor.locator("#comparison")).toHaveAttribute("src", "/outputs/e2e/corrected-2.mp4");
  await editor.locator(".close").click();
  await expect(editor.locator("#blinkMode")).toHaveValue("auto");
  await expect(editor.locator("#layers button").first()).toHaveText("Eyebrow Wave");
  await expect(editor.locator(".fxLabel span")).toHaveText(["Eyebrow Wave", "Rodent Chew Circle"]);
  await expect(editor.locator(".fxLabel small")).toHaveText(["FX 1", "FX 2"]);
  await editor.locator(".fxLane button").first().click();
  await expect(editor.locator("#fxName")).toHaveText("Eyebrow Wave");
  await expect(editor.locator("#secondary")).toBeHidden();
  await expect(editor.locator("#browOffsetY")).toHaveValue("0");
  await editor.locator("#browOffsetY").fill("35");
  await expect(editor.locator("#browOffsetYOut")).toHaveText("35%");
  await editor.locator("#applyFx").click();
  await editor.locator(".fxLane button").nth(1).click();
  await expect(editor.locator("#fxName")).toHaveText("Rodent Chew Circle");
  await expect(editor.locator("#secondary")).toBeVisible();
  await expect(editor.locator("#browOffsetY")).toBeHidden();
  await editor.locator("#cancelFx").click();
  await editor.locator("#blinkMode").selectOption("open");
  await expect(editor.locator("#blinkL")).toBeDisabled();
  await editor.locator("#apply").click();
  await card.locator(".mograph-open").click();
  await expect(editor.locator("#blinkMode")).toHaveValue("open");
  await expect(editor.locator("#blinkR")).toBeDisabled();
  await editor.locator(".fxLane button").first().click();
  await expect(editor.locator("#browOffsetY")).toHaveValue("35");
  await editor.locator("#cancelFx").click();
  await editor.locator("#cancel").click();
  await expect(card.getByRole("button", { name: "Open eyes · Local" })).toHaveCount(0);
  expect(modes).toEqual(["fal", "OpenEyes"]);
  expect(errors).toEqual([]);
});
