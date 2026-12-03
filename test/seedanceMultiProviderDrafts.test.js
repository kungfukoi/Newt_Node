import { compileDirectorStyleTransferPrompt, prepareDirectorStyleTransferRequest } from "../src/directorStyleTransferRequest.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import * as seedance from "../src/seedance25.js";
import * as drafts from "../src/seedanceDraft.js";
import { buildAtlasVideoRequest, supportsAtlasVideoModel } from "../src/atlasMedia.js";
import { estimateAtlasSeedance25Run } from "../src/atlasPricing.js";
import { createAtlasMedia } from "../server/atlas-media.js";
import { createSeedanceDraftStore } from "../server/seedance-drafts.js";
import { createSeedanceJobAdapter, providerKeyFingerprint } from "../server/seedance-job-provider.js";
import { createRemoteVideoJobs } from "../server/remote-video-jobs.js";
import { resolveSeedanceRuntimeProvider, kreaSeedanceEndpoint, kreaSeedanceEditInput, kreaSeedanceGenerationInput, estimateKreaSeedanceCost } from "../src/kreaSeedance.js";
import { mergeSeedanceDirectorReferences } from "../src/seedanceDirectorReferences.js";
import { filmDirectorStyleTransferError, filmDirectorStyleTransferOverride, compileSeedanceStyleTransferPrompt } from "../src/filmDirectorStyleTransfer.js";
import { normalizeVideoGenerationResult } from "../src/nodeRunners/videoModels.js";
import { finishSeedanceDraft } from "../src/nodeRunners/seedanceDraft.js";
import { seedanceSubmittedPrompt } from "../src/seedancePrompt.js";
import { validateAtlasSeedanceDurations } from "../src/atlasSeedanceLimits.js";
import { saveGeneratedVideoWithFallback } from "../server/video-save-fallback.js";
import { prepareSeedanceOutpaint, finishSeedanceOutpaint } from "../server/seedance-outpaint.js";
import { planVideoOutpaint } from "../src/videoOutpaint.js";

const outpaintFixture = { sourceUrl: "/outputs/short.mp4", videoUrl: "/outputs/padded.mp4", maskVideoUrl: "/outputs/mask.mp4", plan: planVideoOutpaint({ width: 640, height: 360, fps: 24, duration: 2 }, { model: "seedance-2.5" }) };

// Execute the real route/finalizer with provider, storage and History boundaries mocked.
const source = await readFile(new URL("../server/index.js", import.meta.url), "utf8");
const routeSource = source.slice(source.indexOf('const handleVideoGeneration ='), source.indexOf("async function finalizeSeedanceVideo("));
const finalizerSource = source.slice(source.indexOf("async function finalizeSeedanceVideo("), source.indexOf("async function importSeedanceResult("));
function routeHarness(provider, { missingKey = false, rotateDuringUpload = false } = {}) {
  let handler, spec;
  const uploads = [];
  const env = { FAL_KEY: "fal-key", KREA_API_KEY: "krea-key", ATLAS_API_KEY: "atlas-key" };
  const keyName = { fal: "FAL_KEY", krea: "KREA_API_KEY", atlas: "ATLAS_API_KEY" }[provider];
  if (missingKey) env[keyName] = "";
  const upload = async (url, key) => {
    uploads.push({ url, key });
    if (rotateDuringUpload) env[keyName] = "changed-key";
    return "https://example.test/reference";
  };
  const routeHelper = name => {
    const start = source.indexOf(`function ${name}(`);
    return source.slice(start, source.indexOf("\n}", start) + 2);
  };
  const normalizeChoice = new Function(`return ${routeHelper("normalizeChoice")}`)();
  const normalizeDuration = new Function("normalizeChoice", `return ${routeHelper("normalizeDuration")}`)(normalizeChoice);
  const captureModel = async (req, res, { prompt }) => {
    spec = { input: { prompt }, filmDirector: req.body.filmDirector, minimaxH3: req.body.minimaxH3 };
    return res.status(202).json({ job: { runId: req.body.generationRunId, state: "accepted" } });
  };
  const deps = {
    compileDirectorStyleTransferPrompt, prepareDirectorStyleTransferRequest,
    normalizeChoice, normalizeDuration,
    normalizeAspectRatio: new Function("normalizeChoice", `return ${routeHelper("normalizeAspectRatio")}`)(normalizeChoice),
    filmDirectorStyleTransferError, filmDirectorStyleTransferOverride, compileSeedanceStyleTransferPrompt,
    ...seedance, ...drafts, resolveSeedanceRuntimeProvider, providerKeyFingerprint, kreaSeedanceEndpoint, kreaSeedanceEditInput, kreaSeedanceGenerationInput, estimateKreaSeedanceCost, mergeSeedanceDirectorReferences, supportsAtlasVideoModel,
    prepareSeedanceOutpaint, videoOutpaintService: { prepare: async body => ({ ...outpaintFixture, plan: { ...outpaintFixture.plan, settings: { ...outpaintFixture.plan.settings, ...body.videoOutpaint } } }) },
    runMinimaxH3Video: captureModel, runGeminiOmniVideo: captureModel, runKlingO3Video: captureModel,
    console: { error: () => {} },
    path, rootDir: "/fixture", outputsDir: "/fixture/outputs", localWorkflowAssetDirName: () => "workflow", verifyVideoOutputDestination: async () => ({}),
    seedanceSubmittedPrompt, validateAtlasSeedanceDurations,
    app: { post: (_path, callback) => { handler = callback; } }, durableVideoRequestHandler: callback => callback,
    process: { env }, runtimeModelProviderPreferences: { seedance: provider, minimaxH3: provider },
    updateCurrentGenerationProgress: () => {}, resolveVideoModel: model => ({ displayName: model, provider: ({"MiniMax H3":"fal-minimax-h3","Gemini Omni Flash":"google-gemini-omni","Kling O3 Pro":"fal-kling-o3-pro","Kling O3 4K":"fal-kling-o3-4k"})[model] || "fal-seedance-25" }),
    isLocalAssetUrl: url => url.startsWith("/outputs/"), httpError: (status, message) => Object.assign(Error(message), { status }),
    missingModelProviderApiKeyMessage: (model, provider) => `Enable the selected ${provider} key for ${model}.`,
    providerSupportedModels: () => [], filmDirectorUsesMusic: () => false,
    firstLocalOutput: urls => urls?.[0] || "", filterFilmDirectorReferencesForOutput: refs => refs,
    normalizeReferenceNames: (labels, count, prefix = "Image") => Array.from({ length: count }, (_, i) => labels[i] || `${prefix}${i + 1}`),
    rewriteReferenceMentions: prompt => prompt, optionalInteger: () => undefined, durationToSeconds: value => parseInt(value),
    resolveLocalAssetPathFromUrl: async url => ({ filePath: url }), probeVideoFile: async () => ({ duration: 10 }), localVideoDurations: async urls => urls.map(() => 10),
    resolveKreaSeedanceAspectRatio: async ({ value }) => value,
    estimateSeedanceCost: () => ({ amountUsd: null, currency: "USD", estimated: true }),
    uploadKreaReferenceImage: upload, uploadLocalOutputToKrea: upload,
    uploadLocalOutputToFal: upload,
    createSingleSubmissionFalClient: ({ credentials }) => ({ storage: { upload: file => upload(file.name, credentials) } }),
    readLocalAsset: async url => ({ buffer: Buffer.from("fake"), fileName: url, mimeType: "image/png" }),
    atlasMedia: createAtlasMedia({ readLocalAsset: async url => ({ source: url }), client: { upload: (asset, key) => upload(asset.source, key) } }),
    workflowContextPayload: body => ({ projectId: body.projectId }), listGenerationProgress: () => [],
    generationPricingScope: { getStore: () => ({}) }, pricingRefresh: { snapshot: () => ({}) },
    remoteVideoJobs: { create: async (runId, input) => { spec = input; return { runId, state: "accepted" }; } },
    sendApiError: (res, error) => res.status(error.status || 500).json({ error: error.message })
  };
  new Function(...Object.keys(deps), routeSource)(...Object.values(deps));
  return { uploads, get spec() { return spec; }, async run(body = {}) {
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
    await handler({ body: { model: "Seedance 2.5", prompt: "A scene", seedanceDraft: true, resolution: "1080p", duration: "12 seconds", aspectRatio: "16:9", generationRunId: "draft-run", ...body }, durableRequestHash: "hash" }, res);
    return res;
  } };
}

test("StyleTransfer rejects missing boards and first-frame routes before paid acceptance", async () => {
  const h = routeHarness("fal");
  const missing = await h.run({ filmDirector: { approach: "style-transfer", references: [] } });
  assert.equal(missing.statusCode, 400);
  assert.match(missing.body.error, /Connect and lock/);
  const framed = await h.run({ filmDirector: { approach: "style-transfer", references: [{ type: "style", tag: "@DirectorStyle1", url: "/outputs/board.png" }] }, startFrameUrls: ["/outputs/hero.png"] });
  assert.equal(framed.statusCode, 400);
  assert.match(framed.body.error, /Move Start\/End Frame/);
  assert.equal(h.spec, undefined);
});

for (const provider of ["fal", "atlas", "krea"]) for (const mode of ["text", "image", "reference", "edit"]) {
  test(`${provider} ${mode} draft route uses captured credentials and 480p without a normal-price quote`, async () => {
    const h = routeHarness(provider, { rotateDuringUpload: true });
    const res = await h.run({ ...(mode === "image" ? { startFrameUrls: ["/outputs/frame.png"] } : {}),
      ...(["reference", "edit"].includes(mode) ? { referenceImageUrls: ["/outputs/ref.png"], referenceVideoUrls: ["/outputs/clip.mp4"] } : {}),
      ...(mode === "edit" ? { seedanceTask: "edit" } : {}) });
    assert.equal(res.statusCode, 202, JSON.stringify(res.body));
    assert.equal(h.spec.provider, provider); assert.equal(h.spec.input.draft, true); assert.equal(h.spec.input.resolution, "480p");
    assert.equal(h.spec.credentialFingerprint, providerKeyFingerprint(`${provider}-key`));
    assert.ok(h.uploads.every(upload => upload.key === `${provider}-key`));
    assert.equal(h.spec.cost.amountUsd, null); assert.match(h.spec.cost.pricingBasis, new RegExp(drafts.seedanceDraftProviderName(provider)));
    if (mode === "edit" && provider !== "krea") assert.equal(h.spec.input[provider === "atlas" ? "omni_reference_task_type" : "task"], provider === "atlas" ? "edit" : "editing");
    if (provider === "krea") {
      assert.equal(h.spec.input.generate_audio, undefined);
      if (mode === "edit") {
        assert.match(h.spec.input.prompt, /^Edit @Video1 in place/);
        assert.equal(h.spec.input.duration, 10);
        assert.equal(h.spec.input.enhance_prompt, false);
        assert.equal(h.spec.input.task, undefined);
        assert.equal(h.spec.submittedPrompt, h.spec.input.prompt);
      }
    }
  });
}

for (const provider of ["fal", "atlas", "krea"]) {
  test(`${provider} StyleTransfer submits a native rendering/content role map and records conditioning`, async () => {
    const h = routeHarness(provider);
    const res = await h.run({ prompt: "Scene Overview:\nA girl practices in a dojo.\n\nShot List:\nCUT 1: Block then punch.", filmDirector: {
      approach: "style-transfer", styleDirection: "Drawn ink on white paper.", references: [
        { type: "style", tag: "@DirectorStyle1", url: "/outputs/ink-1.png" },
        { type: "style", tag: "@DirectorStyle2", url: "/outputs/ink-2.png" },
        { type: "character", tag: "@Girl", url: "/outputs/girl.png" }
      ]
    } });
    assert.equal(res.statusCode, 202, JSON.stringify(res.body));
    assert.match(h.spec.input.prompt, /^SEEDANCE STYLETRANSFER REFERENCE PLAN v2/);
    assert.match(h.spec.input.prompt, /@Image1: rendering technique ONLY/);
    assert.match(h.spec.input.prompt, /@Image2: rendering technique ONLY/);
    assert.match(h.spec.input.prompt, /@Image3: character identity/);
    assert.match(h.spec.input.prompt, /Block then punch/);
    assert.deepEqual(h.spec.settings.directorStyleTransfer.referenceRoles, [{ slot: 1, role: "style" }, { slot: 2, role: "style" }, { slot: 3, role: "character" }]);
    assert.equal(h.spec.settings.directorStyleTransfer.version, 2);
    assert.equal(h.spec.settings.directorStyleTransfer.styleImageCount, 2);
  });

  test(`${provider} Seedance resolves Start and End Frame aliases before accepting generation`, async () => {
    const h = routeHarness(provider);
    const prompt = "Begin at the @START and finish at the @end.";
    const res = await h.run({ prompt, seedanceDraft: false,
      startFrameUrls: ["/outputs/start.png"], endFrameUrls: ["/outputs/end.png"] });
    assert.equal(res.statusCode, 202, JSON.stringify(res.body));
    assert.equal(h.spec.prompt, prompt);
    assert.equal(h.spec.input.prompt, "Begin at the first frame and finish at the last frame.");
    assert.equal(h.spec.routeKind, "image-to-video");
    assert.equal(h.uploads.length, 2);
  });
}

for (const provider of ["fal", "atlas", "krea"]) {
  test(provider + " Seedance requests native 4K when Draft is off", async () => {
    const h = routeHarness(provider);
    const response = await h.run({ seedanceDraft: false, resolution: "4k" });
    assert.equal(response.statusCode, 202, JSON.stringify(response.body));
    assert.equal(h.spec.input.resolution, "4k");
    assert.equal(h.spec.settings.resolution, "4k");
  });
}

test("Seedance still rejects tags for missing frames or unrelated inputs", async () => {
  for (const [prompt, startFrameUrls] of [["Use @start.", []], ["Use @end.", ["/outputs/start.png"]], ["Use @start-wide.", ["/outputs/start.png"]]]) {
    const h = routeHarness("atlas");
    const res = await h.run({ prompt, startFrameUrls, seedanceDraft: false });
    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /Unmatched reference tags/);
    assert.equal(h.spec, undefined);
    assert.equal(h.uploads.length, 0);
  }
});

test("selected draft providers with missing keys never fall back", async () => {
  for (const provider of ["fal", "atlas", "krea"]) {
    const h = routeHarness(provider, { missingKey: true });
    assert.equal((await h.run()).statusCode, 400); assert.equal(h.spec, undefined); assert.equal(h.uploads.length, 0);
  }
  const h = routeHarness("krea", { missingKey: true });
  assert.equal((await h.run({ seedanceDraft: false, seedanceTask: "edit", referenceVideoUrls: ["/outputs/clip.mp4"] })).statusCode, 400);
  assert.equal(h.spec, undefined); assert.equal(h.uploads.length, 0);
});

function finalizerHarness() {
  const histories = [], receipts = [], checkpoints = [], quotes = [];
  const deps = { ...drafts, path, saveGeneratedVideoWithFallback, existsSync: () => true, enrichVideoMetadata: (video, metadata) => ({ ...video, ...metadata }),
    probeVideoFile: async () => ({ width: 854, height: 480, duration: 12 }), recordedCostAmount: cost => cost.amountUsd,
    process: { env: { ATLAS_API_KEY: "atlas-key" } }, providerKeyFingerprint,
    pricingRefresh: { snapshot: () => ({ entries: {} }) }, estimateAtlasSeedance25Run,
    providerPricing: { atlasInput: input => {
      quotes.push(input);
      return input.omni_reference_task_type === "edit" ? { amountUsd: 2, estimated: true } : null;
    } },
    seedanceDrafts: { recordDraft: async input => { receipts.push(input); return input.draftId ? { provider: input.provider, receiptId: "receipt", draftId: input.draftId } : null; } },
    finishSeedanceOutpaint, videoOutpaintService: { finish: async () => ({ filePath: "/finished.mp4", publicPath: "/outputs/finished.mp4", fileName: "finished.mp4", bytes: 100 }) },
    appendHistory: async (item, options) => histories.push({ item, options }), routeKindLabel: value => value,
    projectFromBody: () => ({}), nodeFromBody: () => ({}), jobTimingDiagnostic: () => ({ totalMs: 1000 }) };
  const finalize = new Function(...Object.keys(deps), `${finalizerSource}; return finalizeSeedanceVideo;`)(...Object.values(deps));
  return { histories, receipts, checkpoints, quotes, run: (provider, { missingId = false, completion = false, outpaint = false } = {}) => {
    const endpoint = completion ? drafts.seedanceAtlasDraftCompletionEndpoint : "bytedance/seedance-2.5/reference-to-video";
    const input = completion ? { model: endpoint, draft_id: "provider-draft" }
      : outpaint ? { model: endpoint, omni_reference_task_type: "edit", duration: -1 } : { model: endpoint, draft: true, resolution: "480p" };
    return finalize({
    runId: "run", requestId: "request", remote: { video: { url: "https://example.test/draft.mp4" }, ...(missingId ? {} : { draft_id: "provider-draft" }) },
    target: {}, savedOutput: { filePath: "/saved.mp4", publicPath: "/outputs/saved.mp4" },
    spec: { provider, modelName: "Seedance 2.5", seedance25: true, body: outpaint ? { videoOutpaintContext: outpaintFixture } : {}, settings: { seedanceDraft: !completion && !outpaint, referenceVideoCount: outpaint ? 1 : 0, ...(outpaint ? { seedanceTask: "edit" } : {}), generateAudio: true, ...(completion ? { seedanceDraftSource: "receipt" } : {}) },
      endpoint, input, routeKind: "text-to-video", cost: drafts.seedanceDraftCost(completion ? "completion" : "preview", provider), credentialFingerprint: providerKeyFingerprint("atlas-key") }
    }, async patch => checkpoints.push(patch));
  } };
}

test("older automatic QC retry requests are rejected before uploads or provider submission", async () => {
  const h = routeHarness("atlas");
  const res = await h.run({ videoOutpaintUtility: true, videoOutpaintRepair: true });
  assert.equal(res.statusCode, 400); assert.match(res.body.error, /QC fill generation is disabled/);
  assert.equal(h.uploads.length, 0); assert.equal(h.spec, undefined);
});

test("outpainting reuses Fal/Atlas/Krea editing acceptance with source canvas, scene instructions and durable context", async () => {
  for (const provider of ["fal", "atlas", "krea"]) {
    const h = routeHarness(provider);
    const res = await h.run({ videoOutpaintUtility: true, videoOutpaint: { model: "seedance-2.5" }, referenceVideoUrls: [outpaintFixture.sourceUrl], seedanceDraft: false, prompt: "Continue the floor" });
    assert.equal(res.statusCode, 202);
    assert.equal(h.spec.settings.seedanceTask, "edit"); assert.equal(h.spec.body.videoOutpaintContext.videoUrl, outpaintFixture.videoUrl);
    assert.equal(h.spec.prompt, "Continue the floor"); assert.match(h.spec.submittedPrompt, /^Full frame /m);
    assert.match(h.spec.submittedPrompt, /already present from frame one/);
    assert.doesNotMatch(h.spec.submittedPrompt, /COMPOSITING OVERLAP|restoration rectangle/);
    assert.match(h.spec.submittedPrompt, /Edit @Video1/);
    assert.doesNotMatch(h.spec.submittedPrompt, /Director detail compacted/);
    assert.equal(h.spec.cost.amountUsd, null); assert.equal(h.spec.provider, provider);
    assert.ok(h.uploads.some(upload => upload.url === outpaintFixture.videoUrl));
    assert.ok(h.uploads.every(upload => upload.url !== outpaintFixture.maskVideoUrl));
    if (provider === "fal") assert.equal(h.spec.input.task, "editing");
    else if (provider === "atlas") assert.equal(h.spec.input.omni_reference_task_type, "edit");
    else {
      assert.match(h.spec.input.prompt, /^Edit @Video1 in place/);
      assert.ok(h.spec.input.reference_videos.length === 1);
      assert.equal(h.spec.input.generate_audio, undefined);
      assert.equal(h.spec.settings.seedanceTask, "edit");
    }
  }
});

test("outpaint preserves repeated image slots so numbered role references remain valid", async () => {
  for (const provider of ["fal", "atlas", "krea"]) {
    const h = routeHarness(provider);
    const sharedImage = "/outputs/environment-and-wardrobe.png";
    const res = await h.run({ videoOutpaintUtility: true,
      videoOutpaint: { model: "seedance-2.5", referenceRoles: ["environment", "wardrobe"] },
      referenceVideoUrls: [outpaintFixture.sourceUrl],
      referenceImageUrls: [sharedImage, sharedImage],
      seedanceDraft: false, prompt: "Continue the scene." });
    assert.equal(res.statusCode, 202, JSON.stringify(res.body));
    assert.equal(h.spec.settings.referenceImageCount, 2);
    assert.equal((h.spec.input.image_urls || h.spec.input.reference_images).length, 2);
    assert.match(h.spec.submittedPrompt, /@Image1/);
    assert.match(h.spec.submittedPrompt, /@Image2/);
    assert.match(h.spec.submittedPrompt, /defines the shared set/);
    assert.match(h.spec.submittedPrompt, /defines clothing only/);
    assert.equal(h.uploads.filter(upload => upload.url === sharedImage).length, 2);
  }
});

test("Atlas outpaint finalization keeps the edit quote and raw/source metadata", async () => {
  const h = finalizerHarness();
  const result = await h.run("atlas", { outpaint: true });
  assert.equal(result.video.localUrl, "/outputs/finished.mp4");
  assert.equal(result.videoOutpaint.rawVideoUrl, "/outputs/saved.mp4");
  assert.equal(result.videoOutpaint.restoredSource, true); assert.equal(result.cost.amountUsd, 2);
  assert.equal(h.quotes[0].omni_reference_task_type, "edit");
  assert.equal(h.checkpoints.at(-1).outpaintFinished.output.publicPath, result.video.localUrl);
  assert.equal(h.histories.at(-1).item.mode, "Video outpainting");
  assert.equal(h.histories.at(-1).item.settings.videoOutpaint.model, "seedance-2.5");
});

test("Atlas finalization quotes each draft stage and estimates separately when unavailable", async () => {
  const h = finalizerHarness();
  const result = await h.run("atlas");
  assert.equal(result.seedanceDraft.provider, "atlas"); assert.equal(h.receipts[0].draftId, "provider-draft");
  assert.equal(h.histories[0].item.provider, "Atlas Cloud"); assert.equal(h.histories[0].item.settings.draft.receiptId, "receipt");
  assert.equal(h.histories[0].options.deduplicate, true); assert.equal(result.cost.amountUsd, 1.608); assert.equal(result.generationTimings.totalMs, 1000);
  const completed = await h.run("atlas", { completion: true });
  assert.equal(completed.seedanceDraftSource, "receipt"); assert.equal(h.receipts.length, 1);
  assert.equal(completed.cost.amountUsd, 7.104);
  assert.deepEqual(h.quotes, [
    { model: "bytedance/seedance-2.5/reference-to-video", draft: true, resolution: "480p" },
    { model: drafts.seedanceAtlasDraftCompletionEndpoint, draft_id: "provider-draft" }
  ]);
  const missing = await h.run("atlas", { missingId: true });
  assert.equal(missing.seedanceDraft, undefined); assert.match(missing.warning, /Atlas Cloud/); assert.equal(missing.video.localUrl, "/outputs/saved.mp4");
});

test("Krea finalization records the original job ID and retains draft eligibility after save/load", async () => {
  const h = finalizerHarness();
  const result = await h.run("krea");
  assert.equal(h.receipts[0].draftId, "request");
  assert.equal(result.seedanceDraft.provider, "krea");
  assert.equal(h.histories[0].item.provider, "Krea"); assert.equal(result.cost.amountUsd, null);
  const item = normalizeVideoGenerationResult(result, 0);
  const node = { id: "video", data: JSON.parse(JSON.stringify({ resultItems: [item] })) };
  assert.equal(drafts.selectedSeedanceDraft(node.data).seedanceDraft.receiptId, "receipt");
  const finished = await finishSeedanceDraft({ node, resolution: "4k", getCurrent: () => node, update: patch => Object.assign(node.data, patch),
    complete: async request => {
      assert.equal(request.resolution, "4k");
      assert.equal(request.receiptId, "receipt");
      return { video: { localUrl: "/outputs/finished.mp4" }, seedanceDraftResolution: "4k" };
    } });
  assert.equal(finished.status, "complete");
  assert.equal(node.data.resultItems.length, 2);
  assert.match(finished.items[0].label, /\(4K\)$/);
});

test("Atlas media draft generation never substitutes the regular 480p price", async () => {
  const media = createAtlasMedia({ quoteInput: () => assert.fail("Draft quote not verified"), client: { generate: async ({ input }) => {
    assert.equal(input.draft, true); assert.equal(input.resolution, "480p"); return { url: "https://example.test/draft.mp4" };
  } } });
  const result = await media.video({ model: "Seedance 2.5", prompt: "test", seedanceDraft: true, resolution: "1080p" }, "atlas-key");
  assert.equal(result.cost.amountUsd, null);
  assert.throws(() => buildAtlasVideoRequest({ model: "Seedance 2.0", prompt: "test", seedanceDraft: true }));
});

test("Atlas draft IDs from submission or polling survive worker restart without a second POST", async t => {
  const scratch = await mkdtemp(path.join(tmpdir(), "newt-multi-draft-"));
  t.after(() => { assert.equal(path.dirname(path.resolve(scratch)), path.resolve(tmpdir())); assert.ok(path.basename(scratch).startsWith("newt-multi-draft-")); return rm(scratch, { recursive: true, force: true }); });
  for (const origin of ["submit", "poll"]) {
    let posts = 0, polls = 0;
    const options = { filePath: path.join(scratch, `${origin}.json`), autoStart: false,
      adapter: createSeedanceJobAdapter({ getKey: () => "atlas-key", fetchImpl: async (_url, init) => {
        if (init.method === "POST") { posts++; return Response.json({ data: { id: "request", ...(origin === "submit" ? { draft_id: "saved-draft" } : {}) } }); }
        return Response.json({ data: { id: "request", status: ++polls === 1 ? "processing" : "completed", ...(origin === "poll" && polls === 1 ? { draft_id: "saved-draft" } : {}), outputs: ["https://example.test/draft.mp4"], latency_ms: 1234 } });
      } }), finalize: async job => ({ draftId: job.remote.draft_id, latencyMs: job.providerLatencyMs }) };
    let jobs = await createRemoteVideoJobs(options);
    await jobs.create("run", { provider: "atlas", endpoint: "model", input: { model: "model", draft: true }, credentialFingerprint: providerKeyFingerprint("atlas-key"), body: {}, modelName: "Seedance 2.5" }, "hash");
    await jobs.step("run"); await jobs.close();
    jobs = await createRemoteVideoJobs(options);
    await jobs.step("run");
    assert.equal(jobs.get("run").result.draftId, "saved-draft"); assert.equal(jobs.get("run").result.latencyMs, 1234); assert.equal(posts, 1);
    await jobs.close();
  }
});

test("Atlas and Krea submit one durable finish with the selected 4K resolution", async t => {
  const directory = await mkdtemp(path.join(tmpdir(), "newt-draft-4k-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const key = "original-key";
  const calls = [];
  const runs = new Map();
  const jobs = { get: id => runs.get(id), create: async (id, spec) => {
    calls.push(spec);
    const job = { runId: id, seedanceDraftResolution: spec.settings.resolution };
    runs.set(id, job);
    return job;
  } };
  const store = createSeedanceDraftStore({ directory, getKey: () => key, jobs });
  for (const provider of ["atlas", "krea"]) {
    const draftId = "draft-job";
    const draft = await store.recordDraft({ provider, draftId, keyFingerprint: providerKeyFingerprint(key),
      original: { settings: { resolution: "480p" }, body: {} }, previewFileName: "shot_draft.mp4" });
    const first = store.complete(draft.receiptId, { resolution: "4k" });
    await assert.rejects(store.complete(draft.receiptId, { resolution: "1080p" }), /already starting/);
    const accepted = await first;
    assert.equal(await store.complete(draft.receiptId, { resolution: "4k" }), accepted);
    await assert.rejects(store.complete(draft.receiptId), /already has a 4K finish job/);
    const spec = calls.at(-1);
    assert.equal(spec.provider, provider);
    assert.equal(spec.settings.resolution, "4k");
    assert.equal(spec.body.seedanceFinishedFileName, "shot.mp4");
    assert.deepEqual(spec.input, provider === "atlas"
      ? { model: drafts.seedanceAtlasDraftCompletionEndpoint, draft_id: draftId, resolution: "4k" }
      : { draft_job_id: draftId, resolution: "4k" });
  }
  assert.equal(calls.length, 2);
  assert.equal(estimateAtlasSeedance25Run({ endpoint: drafts.seedanceAtlasDraftCompletionEndpoint,
    settings: { resolution: "4k" }, video: { duration: 5 } }), null);
});

test("receipts distinguish providers and require the original Atlas key even with Fal enabled", async t => {
  const scratch = await mkdtemp(path.join(tmpdir(), "newt-multi-receipt-"));
  t.after(() => { assert.equal(path.dirname(path.resolve(scratch)), path.resolve(tmpdir())); assert.ok(path.basename(scratch).startsWith("newt-multi-receipt-")); return rm(scratch, { recursive: true, force: true }); });
  let selectedProvider;
  const store = createSeedanceDraftStore({ directory: scratch, getKey: provider => { selectedProvider = provider; return "wrong-key"; }, jobs: { get: () => null } });
  const input = { draftId: "same-id", keyFingerprint: providerKeyFingerprint("same-key"), original: { settings: {}, body: {} } };
  const fal = await store.recordDraft(input), atlas = await store.recordDraft({ ...input, provider: "atlas" });
  assert.notEqual(fal.receiptId, atlas.receiptId);
  await assert.rejects(store.complete(atlas.receiptId), /original Atlas Cloud/); assert.equal(selectedProvider, "atlas");
  const krea = await store.recordDraft({ ...input, provider: "krea" });
  assert.notEqual(krea.receiptId, atlas.receiptId);
  await assert.rejects(store.complete(krea.receiptId), /original Krea/);
  await assert.rejects(store.complete(fal.receiptId, { resolution: "4k" }), /Fal supports finishing drafts at 1080p/);
});

for (const generateAudio of [true, false]) {
  test(`Krea Seedance 2.0 route omits retired audio field when Generate Audio is ${generateAudio}`, async () => {
    const h = routeHarness("krea");
    const prompt = "Authored martial arts sequence. ".repeat(200).trim();
    const response = await h.run({ model: "Seedance 2.0", seedanceDraft: false, resolution: "4k", duration: "5 seconds", generateAudio, prompt,
      referenceImageUrls: ["/outputs/girl.png", "/outputs/dojo.png"] });
    assert.equal(response.statusCode, 202, JSON.stringify(response.body));
    assert.equal(h.spec.endpoint, "/generate/video/bytedance/seedance-2");
    assert.equal(h.spec.input.generate_audio, undefined);
    assert.equal(h.spec.input.enhance_prompt, false);
    assert.equal(h.spec.input.prompt, prompt);
    assert.equal(h.spec.input.resolution, "4k");
    assert.equal(h.spec.input.reference_images.length, 2);
    assert.equal(h.spec.settings.generateAudio, generateAudio);
  });
}

for (const provider of ["atlas", "krea", "fal"]) {
  test(`${provider} Seedance 2.0 compiles StyleTransfer reference roles`, async () => {
    const h=routeHarness(provider);
    const response=await h.run({model:"Seedance 2.0",seedanceDraft:false,resolution:"480p",duration:"5 seconds",prompt:"Scene Overview:\nA girl practices.\n\nShot List:\nCUT 1: Block then punch.",filmDirector:{approach:"style-transfer",styleDirection:"Red and blue ink illustration.",references:[
      {type:"style",tag:"@DirectorStyle1",url:"/outputs/style.png"},
      {type:"character",tag:"@Girl",url:"/outputs/girl.png"}
    ]}});
    assert.equal(response.statusCode,202,JSON.stringify(response.body));
    assert.match(h.spec.input.prompt,/^SEEDANCE STYLETRANSFER REFERENCE PLAN v2/);
    assert.match(h.spec.input.prompt,/@Image1: rendering technique ONLY/);
    assert.match(h.spec.input.prompt,/@Image2: character identity/);
    assert.equal(h.spec.settings.directorStyleTransfer.version,2);
    assert.equal(h.spec.settings.directorStyleTransfer.styleImageCount,1);
  });
}

for (const model of ["MiniMax H3", "Gemini Omni Flash", "Kling O3 Pro", "Kling O3 4K"]) {
  test(`${model} dispatch receives shared StyleTransfer roles before its native mapper`, async () => {
    const h=routeHarness("fal");
    const response=await h.run({model,seedanceDraft:false,prompt:"Style Direction:\nStyleTransfer is blocked.\n\nShot List:\nCUT 1: @Girl punches.",filmDirector:{approach:"style-transfer",references:[
      {type:"style",tag:"@DirectorStyle1",url:"/outputs/style.png"},
      {type:"character",tag:"@Girl",url:"/outputs/girl.png"}
    ]}});
    assert.equal(response.statusCode,202,JSON.stringify(response.body));
    assert.match(h.spec.input.prompt,/^DIRECTOR STYLETRANSFER REFERENCE PLAN v2/);
    assert.match(h.spec.input.prompt,/@DirectorStyle1: rendering technique ONLY/);
    assert.match(h.spec.input.prompt,/@Girl: character identity/);
    assert.doesNotMatch(h.spec.input.prompt,/StyleTransfer is blocked/);
    if(model==="MiniMax H3") assert.equal(h.spec.minimaxH3.enablePromptExpansion,false);
  });
}
