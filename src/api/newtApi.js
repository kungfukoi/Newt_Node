import { isTripoH35Model } from "../model3D.js";
import { isHappyWanModel } from "../happyWan.js";
import { isMagi2Model } from "../magi2.js";
import { isSeedance25Model } from "../seedance25.js";
import { isFlux3MaxModel } from "../flux3Max.js";
import { findLtxVfxModel, ltxVfxModels } from "../ltxVfx.js";
import { assertOutpaintConsistencySupport } from "../outpaintReferences.js";
import { normalizeVideoOutpaintSettings, seedanceOutpaintRequest } from "../videoOutpaint.js";
import { isNanoBanana3Model } from "../nanoBanana3.js";
import { isNanoBanana21Model } from "../nanoBanana21.js";
import { apiErrorMessage } from "../apiErrors.js";
import { supportsDurableVideo } from "../remoteVideoJobs.js";
import { waitForRemoteVideo } from "../remoteVideoJobClient.js";
import { createRemoteVideoRequests } from "../remoteVideoRequests.js";
import { lookSourceOptions } from "../lookCatalogs.js";
import { filmStillFilterOptions } from "../filmStillFilterOptions.js";
import { normalizeFilmDirectorApproach } from "../filmDirectorApproaches.js";

const localApiPort = import.meta.env?.VITE_API_PORT || "3336";
const localApiBaseUrl = `http://127.0.0.1:${localApiPort}`;
const localControlApiPort = import.meta.env?.VITE_CONTROL_API_PORT || "3337";
const localControlApiBaseUrl = `http://127.0.0.1:${localControlApiPort}`;

export const styleLibraryApi = {
  async purgeSharedLook(id,directory){
    const {response,data}=await fetchJsonApi(`/api/style-library/shared-user-looks/${encodeURIComponent(id)}`,{
      method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({directory}),
    },"Permanently delete shared Look",{timeoutMs:60000,retryLocalApi:false});
    ensureOk(response,data,"Could not delete the Look folder. Restart NewtNode if the server is running an older version.");
    return data;
  },
  async removeCreated(id,directory){
    const {response,data}=await fetchJsonApi(`/api/style-library/created/${encodeURIComponent(id)}`,{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({directory})},"Delete custom Look",{timeoutMs:60000,retryLocalApi:false});
    ensureOk(response,data,"Could not delete this Look.");return data;
  },
  storage(){return getJson("/api/style-library/storage","Could not read Lookbook storage settings.");},
  async saveStorage(body){
    const {response,data}=await fetchJsonApi("/api/style-library/storage",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)},"Save Lookbook folder",{timeoutMs:300000,retryLocalApi:false});
    ensureOk(response,data,"Could not save the Lookbook folder.");
    window.dispatchEvent(new CustomEvent("newtnode:lookbook-storage-updated",{detail:data}));return data;
  },
  async create(style) {
    const { response, data } = await fetchJsonApi("/api/style-library/created", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(style) }, "Save created look", { timeoutMs: 20000, retryLocalApi: false });
    ensureOk(response, data, "Could not save your look. Your draft is preserved; retry Save.");
    if (!data.style?.catalogId) throw new Error("The server did not confirm the saved look. Keep your draft and retry Save.");
    return data.style;
  },
  async analyzeCreated(style, categories) {
    const health = await getJson("/api/health", "Could not verify Create Look support.");
    if (health.routes?.createLook !== true) throw new Error("Restart NewtNode to activate Create Look. Wait for active generations to finish first.");
    if (health.routes?.lookStyleBoard !== true) throw new Error("Restart NewtNode to activate the Create Look style board. Wait for active generations to finish first.");
    if (health.routes?.lookAnalysisSeparateGrade !== true) throw new Error("Restart NewtNode to use the updated Look extraction. Wait for active generations to finish first.");
    const { response, data } = await fetchJsonApi("/api/style-library/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ purpose: "create-look", name: style.name, observations: style.observations||"", categories, examples: style.examples.map(image => image.localUrl) }) }, "Analyze new look", { timeoutMs: 360000, retryLocalApi: false });
    ensureOk(response, data, "Could not analyze these images.");
    if (!data.stylePrompt || !Array.isArray(data.tags) || !Array.isArray(data.styleBlocks) || !Array.isArray(data.palette) || !data.fingerprint) throw new Error("Astra returned an incomplete style board. Your images are preserved.");
    return data;
  },
  async analyze(style) {
    const health = await getJson("/api/health", "Could not verify Astra look analysis support.");
    if (health.routes?.lookStyleAnalysis !== true) throw new Error("Restart NewtNode to activate Astra look analysis. Wait for active generations to finish first.");
    if (health.routes?.lookAnalysisSeparateGrade !== true) throw new Error("Restart NewtNode to use the updated Look extraction. Wait for active generations to finish first.");
    const { response, data } = await fetchJsonApi("/api/style-library/analyze", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: style.name, observations: style.prompt || style.notes || "", examples: (style.examples || []).map(image => image.localUrl) }) }, "Analyze look with Astra", { timeoutMs: 360000, retryLocalApi: false });
    ensureOk(response, data, "Restart NewtNode to activate Astra look analysis.");
    if (!data.stylePrompt || !data.fingerprint) throw new Error("Astra returned no saved style description.");
    return data;
  },
  async catalog({ query = "", category = "", offset = 0, refresh = false, source = "library" } = {}) {
    const params = new URLSearchParams({ q: query, category, offset: String(offset), limit: "48", refresh: refresh ? "1" : "0", own: "1" });
    if (source === "film-stills" && filmStillFilterOptions.some(option => option.value === category)) {
      params.delete("category");
      params.set("filter", category);
    }
    const endpoint=source.startsWith("source:") ? `sources/${encodeURIComponent(source.slice(7))}`
      : ["stylefinder","shared-user-looks","local-looks","film-stills"].includes(source)?source:"catalog";
    const { response, data } = await fetchJsonApi(`/api/style-library/${endpoint}?${params}`, {}, "Read look catalog", { timeoutMs: 60000, retryLocalApi: false });
    ensureOk(response, data, "Could not read the look catalog. Refresh and retry.");
    if (!Array.isArray(data.styles)) throw new Error("Restart NewtNode to activate the look catalog.");
    return data;
  },
  async allCatalogs({query,category,refresh,includeLocal=false,sourceSettings,offsets}) {
    const labels=Object.fromEntries(lookSourceOptions(sourceSettings??{},includeLocal).filter(option=>option.value!=="all").map(option=>[option.value,option.label]));
    offsets ??= Object.fromEntries(Object.keys(labels).map(source=>[source,0]));
    const sources=Object.entries(offsets).filter(([source])=>Object.hasOwn(labels,source));
    const results=await Promise.allSettled(sources.map(([source,offset])=>this.catalog({query,category,refresh,source,offset})));
    const nextOffsets={},styles=[],categories=new Set(),warnings=[];
    let truncated=false;
    results.forEach((result,index)=>{
      const [source,offset]=sources[index];
      if(result.status==="rejected"){warnings.push(`${labels[source]}: ${result.reason.message}`);return;}
      const page=result.value;
      styles.push(...page.styles);
      page.categories?.forEach(category=>categories.add(category));
      truncated ||= page.truncated;
      const next=offset+page.styles.length;
      if(next<page.total){
        if(next>offset)nextOffsets[source]=next;
        else warnings.push(`Could not load more ${labels[source]} looks. Refresh to retry.`);
      }
    });
    return {ready:true,styles,categories:[...categories].sort(),nextOffsets,truncated,warning:warnings.join(" ")};
  },
  async detail(id) {
    const sourceId=/^custom-([a-f0-9]{32})-[a-f0-9]{32}$/.exec(id)?.[1];
    const endpoint=sourceId?`sources/${sourceId}/looks`:id.startsWith("film-stills-")?"film-stills":id.startsWith("stylefinder-")?"stylefinder":"catalog";
    const { response, data } = await fetchJsonApi(`/api/style-library/${endpoint}/${encodeURIComponent(id)}`, {}, "Read style details", { timeoutMs: 60000, retryLocalApi: false });
    return ensureOk(response, data, "Could not read this catalog look.");
  },
  catalogAssetUrl(url) { return localApiFetchUrl(url); },
  async read() {
    const { response, data } = await fetchJsonApi("/api/style-library", {}, "Read style library", { timeoutMs: 15000 });
    ensureOk(response, data, "Restart NewtNode to activate Library.");
    if (!Array.isArray(data.collections) || !Number.isInteger(data.revision)) throw new Error("Restart NewtNode to activate Library.");
    return data;
  },
  async save(library) {
    const { response, data } = await fetchJsonApi("/api/style-library", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(library) }, "Save style library", { timeoutMs: 15000, retryLocalApi: false });
    if (response.status === 409) {
      throw Object.assign(new Error(apiErrorMessage(data?.error, "The library changed in another window.")), { status: 409 });
    }
    ensureOk(response, data, "Could not save the style library.");
    if (typeof window !== "undefined") window.dispatchEvent(new Event("newtnode:style-library-updated"));
    return data;
  }
};

export function connectWindowSession() {
  return new EventSource(localApiFetchUrl("/api/window-session"));
}

export function stopRemoteVideoNode(input) {
  return fetchJsonApi('/api/remote-video-jobs/stop-node', jsonBody(input), 'Stop video tracking', { preferControlServer: true, timeoutMs: 15000, retryLocalApi: false });
}

export function recoverRemoteVideoJob(runId, input) {
  return fetchJsonApi(`/api/remote-video-jobs/${encodeURIComponent(runId)}/recover`, jsonBody(input), "Generation recovery", { preferControlServer: true, timeoutMs: 120000, retryLocalApi: false });
}

export const remoteVideoJobsApi = createRemoteVideoRequests({
  get(runId) {
    return fetchJsonApi(`/api/remote-video-jobs/${encodeURIComponent(runId)}`, {}, "Generation status", { preferControlServer: true, timeoutMs: 15000 });
  },
  list(scope, cursor = "") {
    return fetchJsonApi(`/api/remote-video-jobs?scope=${encodeURIComponent(scope)}&cursor=${encodeURIComponent(cursor)}`, {}, "Pending generations", { preferControlServer: true, timeoutMs: 15000 });
  }
});

function ensureOk(response, data, fallbackMessage) {
  if (!response.ok) {
    throw new Error(apiErrorMessage(data?.error ?? data, fallbackMessage || "Request failed."));
  }

  return data;
}

export async function fetchJsonApi(path, options = {}, label = "Request", { retryLocalApi = true, preferClientProxy = false, preferControlServer = false, timeoutMs = 0 } = {}) {
  if ((["/api/node/preview-output", "/api/node/save-output"].includes(path) && ["svg","alpha"].includes(JSON.parse(options.body || "{}").outputFormat)) || ["/api/output/validate", "/api/output/export"].includes(path) && ["svg", "alpha"].includes(JSON.parse(options.body || "{}").destinations?.image?.format)) {
    const health = await getJson("/api/health", "Could not verify Vector export support.");
    if (health.routes?.vectorArtworkEditor !== true) throw Object.assign(new Error("Restart NewtNode to activate SVG and alpha export. No files were exported."), { status: 409 });
  }
  if (path.startsWith("/api/vector-looks")) {
    const health = await getJson("/api/health", "Could not verify saved looks support.");
    if (health.routes?.vectorArtworkEditor !== true) throw new Error("Restart NewtNode to activate saved Vector looks.");
    const response = await fetch(localApiFetchUrl(path), options);
    return { response, data: await readJsonResponse(response, label) };
  }
  if (path.startsWith("/api/node/vector-layers/")) {
    const health = await getJson("/api/health", "Could not verify Vector layer support.");
    if (health.routes?.vectorLayers !== true) throw new Error("Restart NewtNode to activate Vector layers. Your artwork is unchanged.");
    const layerBody = JSON.parse(options.body || "{}");
    if (layerBody.editorVersion >= 2 && health.routes?.vectorLayerEditor !== true) throw new Error("Restart NewtNode to activate the expanded Vector Layers editor. Your artwork is unchanged.");
    if (layerBody.editorVersion >= 3 && health.routes?.vectorLayerTransforms !== true) throw new Error("Restart NewtNode to activate moving and resizing Vector layers. Your artwork is unchanged.");
    if (layerBody.editorVersion >= 4 && health.routes?.vectorLayerOrganization !== true) throw new Error("Restart NewtNode to activate Vector grouping and automatic backgrounds. Your artwork is unchanged.");
    if (layerBody.editorVersion >= 5 && health.routes?.vectorLayerAutoGroups !== true) throw new Error("Restart NewtNode to activate automatic Text and Background groups. Your artwork is unchanged.");
    if (layerBody.editorVersion >= 6 && health.routes?.vectorArtworkEditor !== true) throw new Error("Restart NewtNode to activate Edit Artwork, colors and editable text. Your original artwork is unchanged.");
    const edits = (layerBody.operations || []).flatMap(operation => operation?.type === "batch" ? operation.operations || [] : [operation]);
    if (edits.some(operation => operation?.type === "group" && operation.mode === "selection") && health.routes?.vectorSelectionGrouping !== true) throw new Error("Restart NewtNode to activate grouping across selected layers. Your original artwork is unchanged.");
    options.signal?.throwIfAborted();
    const response = await fetch(localApiFetchUrl(path), options);
    return { response, data: await readJsonResponse(response, label) };
  }
  if (path === "/api/node/ideogram-vector" && options.method === "POST") {
    const health = await getJson("/api/health", "Could not verify Ideogram Vector support.");
    if (health.routes?.ideogramVector !== true) throw Object.assign(new Error("Restart NewtNode to activate Ideogram Vector. No generation was submitted."), { status: 409, noSubmission: true });
    options.signal?.throwIfAborted();
  }

  if (path === "/api/node/generate-image") {
    const imageBody = JSON.parse(options.body || "{}");
    if (isNanoBanana3Model(imageBody.model)) await requireNanoBanana3();
    if (isNanoBanana21Model(imageBody.model)) {
      const health = await getJson("/api/health", "Could not verify Nano Banana 2.1 support.");
      if (health.routes?.nanoBanana21 !== true) throw new Error("Restart the NewtNode backend to activate Nano Banana 2.1. No generation was submitted.");
    }
    if (imageBody.directorStyleFrame === true && Array.isArray(imageBody.directorStyleFrameSceneSlots)) {
      const health = await getJson("/api/health", "Could not verify Style Frame Custom Grade support.");
      if (health.routes?.directorStyleFrameCustomGrade !== true) throw new Error("Restart the NewtNode backend to activate Style Frame Custom Grade. No generation was submitted.");
      if (imageBody.directorStyleFrameLightingSlots?.length && health.routes?.directorStyleFrameLightingGuide !== true) throw new Error("Restart the NewtNode backend to activate Style Frame lighting guides. No generation was submitted.");
    }
  }
  const requestUrl = preferClientProxy ? path : preferControlServer ? `${localControlApiBaseUrl}${path}` : localApiFetchUrl(path);
  let response;
  const generationMutation = String(path).startsWith("/api/node/") && !["GET", "HEAD"].includes(String(options.method || "GET").toUpperCase());
  if (generationMutation) retryLocalApi = false;
  if (/^\/api\/node\/storyboard-(?:review|qc|plan|revise)(?:-v2)?$/.test(path) || path === "/api/node/explore-plan" || (path === "/api/node/generate-video" && typeof options.body === "string" && (JSON.parse(options.body).characterDialogue?.lines?.length || JSON.parse(options.body).filmDirector?.dialogue?.lines?.length)) || (path === "/api/node/generate-image" && typeof options.body === "string" && (JSON.parse(options.body).exploreGeneration || JSON.parse(options.body).storyboardRevision))) {
    try {
      response = await fetchWithTimeout(requestUrl, options, timeoutMs);
      return { response, data: await readJsonResponse(response, label) };
    } catch {
      throw new Error(`${label}: response interrupted. The request may still be running. Check History and the provider before retrying; no request was resubmitted.`);
    }
  }
  try {
    response = await fetchWithTimeout(requestUrl, options, timeoutMs);
  } catch (error) {
    if (retryLocalApi && requestUrl === path && canRetryLocalApi(path)) {
      try {
        const fallbackBaseUrl = preferControlServer ? localControlApiBaseUrl : localApiBaseUrl;
        response = await fetchWithTimeout(`${fallbackBaseUrl}${path}`, options, timeoutMs);
      } catch {
        throw new Error(`${label} failed. Could not reach the local app server. Restart npm run dev and try again. ${error.message || ""}`.trim());
      }
    } else if (generationMutation) {
      throw new Error(`${label}: response interrupted. The request may still be running. Check History and the provider before retrying; no request was resubmitted.`);
    } else if (requestUrl !== path && retryLocalApi) {
      try {
        response = await fetchWithTimeout(path, options, timeoutMs);
      } catch {
        throw new Error(`${label} failed. Could not reach the local app server. Restart npm run dev and try again. ${error.message || ""}`.trim());
      }
    } else {
      throw new Error(`${label} failed. Could not reach the local app server. Restart npm run dev and try again. ${error.message || ""}`.trim());
    }
  }

  try {
    return {
      response,
      data: await readJsonResponse(response, label)
    };
  } catch (error) {
    if (!retryLocalApi || !error.htmlApiResponse || !canRetryLocalApi(path) || requestUrl !== path) throw error;

    try {
      const healthResponse = await fetch(`${localApiBaseUrl}/api/health`);
      const healthData = await readJsonResponse(healthResponse, "Server health");
      const routeKey = localApiRouteKey(path);
      if (!healthResponse.ok || (routeKey && !healthData?.routes?.[routeKey])) {
        throw new Error("The backend is running, but it does not have the updated API routes.");
      }

      const retryResponse = await fetch(`${localApiBaseUrl}${path}`, options);
      return {
        response: retryResponse,
        data: await readJsonResponse(retryResponse, label)
      };
    } catch (retryError) {
      throw new Error(
        `${label} failed. ${retryError.message || "Could not reach the updated backend route."} Restart npm run dev so the updated server is active.`
      );
    }
  }
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const duration = Math.max(0, Number(timeoutMs) || 0);
  if (!duration || options?.signal) return fetch(url, options);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), duration);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

async function readJsonResponse(response, label) {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    const looksLikeHtml = text.trim().startsWith("<");
    const statusText = response?.status ? `HTTP ${response.status}` : "unknown status";
    const responseUrl = response?.url || "unknown URL";
    const contentType = response?.headers?.get?.("content-type") || "unknown content type";
    const error = new Error(
      `${label} failed. ${
        looksLikeHtml
          ? `The server returned an HTML page instead of API data from ${responseUrl} (${statusText}, ${contentType}). Restart npm run dev so the updated backend route is active.`
          : "The server returned a response that was not valid JSON."
      }`
    );
    error.htmlApiResponse = looksLikeHtml;
    throw error;
  }
}

function localApiFetchUrl(path) {
  if (!canRetryLocalApi(path)) return path;
  return `${localApiBaseUrl}${path}`;
}

function canRetryLocalApi(path) {
  if (!String(path || "").startsWith("/api/")) return false;
  if (typeof window === "undefined") return false;
  const hostname = window.location.hostname;
  const isLocalhost = hostname === "127.0.0.1" || hostname === "localhost" || hostname === "0.0.0.0";
  return isLocalhost && window.location.port !== localApiPort;
}

function localApiRouteKey(path) {
  if (path.includes("newt-presets")) return "newtPresets";
  if (path.includes("saved-workflows/autosave")) return "workflowAutosave";
  if (path.includes("open-project-output-folder")) return "projectOutputFolder";
  if (path.includes("edit-preview")) return "editPreview";
  if (path.includes("edit-media")) return "editMedia";
  if (path.includes("utility-image")) return "utilityImage";
  if (path.includes("utility-video")) return "utilityVideo";
  if (path.includes("extract-video-frame")) return "extractVideoFrame";
  if (path.includes("color-id-matte")) return "colorIdMatte";
  if (path.includes("composer-frame")) return "composerFrame";
  if (path.includes("composer-poses")) return "composerPoses";
  if (path.includes("preview-inpaint")) return "previewInpaint";
  if (path.includes("run-skill-director")) return "skillDirector";
  if (path.includes("storyboard-qc")) return "storyboardQc";
  if (path.includes("generate-3d")) return "generate3d";
  if (path.includes("preview-output")) return "previewOutput";
  if (path.includes("save-output")) return "saveOutput";
  if (path.includes("settings")) return "settings";
  if (path.includes("comfy-wan")) return "comfyWanStatus";
  return "";
}

async function requestData(path, options, fallbackMessage) {
  if (path.startsWith("/api/node/ideogram-vector") && options.method === "POST") { const health = await getJson("/api/health", "Vector support"); if (!health.routes?.ideogramVector) throw Object.assign(new Error("Restart NewtNode. No generation submitted."), {status:409,noSubmission:true}); options.signal?.throwIfAborted(); try { const response = await fetch(localApiFetchUrl(path),options); return ensureOk(response, await readJsonResponse(response, fallbackMessage), fallbackMessage); } catch(error) { if(error.noSubmission) throw error; throw new Error(error.message + " NewtNode did not resubmit or cancel the job."); } }
  const { response, data } = await fetchJsonApi(path, options, fallbackMessage || "Request");
  return ensureOk(response, data, fallbackMessage);
}

export async function getJson(path, fallbackMessage) {
  return requestData(path, { method: "GET" }, fallbackMessage);
}

async function requireNanoBanana3(layers = false) {
  const health = await getJson("/api/health", "Could not verify Nano Banana 3 support.");
  if (health.routes?.[layers ? "nanoBanana3Layers" : "nanoBanana3"] !== true) throw new Error("Restart the NewtNode backend to activate Nano Banana 3. No generation was submitted.");
}

export async function postJson(path, body, fallbackMessage) {
  return requestData(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  }, fallbackMessage);
}

export async function postForm(path, form, fallbackMessage) {
  return requestData(path, {
    method: "POST",
    body: form
  }, fallbackMessage);
}

export async function deleteJson(path, fallbackMessage) {
  return requestData(path, {
    method: "DELETE"
  }, fallbackMessage);
}

export const uiStateApi = {
  async load(sessionId) {
    const { response, data } = await fetchJsonApi(`/api/ui-state?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" }, "Workspace recovery", { timeoutMs: 2000, retryLocalApi: false });
    return ensureOk(response, data, "Could not load workspace recovery.");
  },
  async save(body, { closing = false } = {}) {
    const options = { ...jsonBody(body), method: "PUT" };
    options.keepalive = closing && new TextEncoder().encode(options.body).length < 60000;
    const { response, data } = await fetchJsonApi("/api/ui-state", options, "Workspace recovery", { timeoutMs: 10000, retryLocalApi: false });
    return ensureOk(response, data, "Could not save workspace recovery.");
  }
};

export const moGraphApi = {
  async slicePreview(body, signal) {
    const { response, data } = await fetchJsonApi("/api/mograph/timeslice-preview", { ...jsonBody(body),signal },
      "Load TimeSlice preview", { retryLocalApi:false });
    ensureOk(response, data, "Could not load the TimeSlice preview.");
    return data;
  },
  quote: (n, format) => getJson("/api/mograph/price?" + new URLSearchParams({ n, ...format }), "Could not verify fal pricing."),
  async render(form) {
    const { response, data } = await fetchJsonApi("/api/node/mograph", { method: "POST", body: form },
      "Render MoGraph", { timeoutMs: 1800000, retryLocalApi: false });
    ensureOk(response, data, "MoGraph failed. Check History before retrying.");
    return data.item;
  }
};

export const keyerApi = {
  status: () => getJson("/api/keyer/status", "Could not check the Keyer engine."),
  install: () => postJson("/api/keyer/install", {}, "Could not start the Keyer install."),
  cancel: jobId => postJson("/api/keyer/cancel", { jobId: jobId || "" }, "Could not cancel the Keyer."),
  start: body => postJson("/api/node/keyer", body, "Could not start Keyer."),
  job: id => getJson(`/api/keyer/jobs/${encodeURIComponent(id)}`, "Could not reconnect to Keyer. Check History before starting another key.")
};

export const newtPresetsApi = {
  list() {
    return getJson("/api/newt-presets", "Could not load Newt Presets.");
  },
  get(id) {
    return getJson(`/api/newt-presets/${encodeURIComponent(id)}`, "Could not load this Newt Preset.");
  },
  save(value) {
    return postJson("/api/newt-presets", value, "Could not save this Newt Preset.");
  },
  remove(id) {
    return deleteJson(`/api/newt-presets/${encodeURIComponent(id)}`, "Could not delete this Newt Preset.");
  }
};

export const historyApi = {
  projectOutputs({ projectId = "", projectName = "", cursor = "", limit = 100 } = {}) {
    const params = new URLSearchParams({ projectId, projectName, cursor, limit: String(limit) });
    return getJson(`/api/project-outputs?${params}`, "Could not load project outputs. Existing previews are unchanged.");
  },
  listSummary({ limit = 200, cursor = "" } = {}) {
    const params = new URLSearchParams({
      summary: "1",
      limit: String(limit)
    });
    if (cursor) params.set("cursor", cursor);
    return getJson(`/api/history?${params.toString()}`, "Could not load generation history.");
  },

  remove(id) {
    return deleteJson(`/api/history/${encodeURIComponent(id)}`, "Could not remove this generation.");
  }
};

export const featureUsageApi = {
  load() { return getJson("/api/feature-usage", "Could not load feature usage."); },
  record(event) { return fetchJsonApi("/api/feature-usage", jsonBody(event), "Save feature usage", { retryLocalApi: false, timeoutMs: 5000 }); }
};

export const statsApi = {
  local() {
    return getJson("/api/stats/local", "Could not load local accounting. Records are preserved.");
  },
  accounts(query) {
    for (const field of ["model", "key"]) if (query[field] && (!/^[a-zA-Z0-9_.:/-]{1,180}$/.test(query[field]) || /^(?:sk-|apikey-|key-|Bearer|AIza)/i.test(query[field]) || /[a-f0-9-]{32,36}:[a-f0-9-]{32,36}/i.test(query[field]) || field === "key" && !/^[a-zA-Z0-9_.-]+$/.test(query[field]))) {
      return Promise.reject(new Error("Use a public provider key ID or model ID, never an API secret."));
    }
    return getJson(`/api/stats/accounts?${new URLSearchParams(query)}`, "Could not query provider accounts.");
  },
  export() {
    return getJson("/api/stats/export", "Could not export accounting.");
  },
  previewImport(document) {
    return postJson("/api/stats/import-preview", document, "Could not preview accounting import.");
  },
  load() {
    return getJson("/api/stats", "Could not load stats.");
  },

  loadHistoryFallback() {
    return getJson("/api/history", "Could not load generation history.");
  }
};

export const generationProgressApi = {
  list(scope = "") {
    return getJson(`/api/generation-progress?scope=${encodeURIComponent(scope)}`, "Could not load generation progress.");
  }
};

export const generationApi = {
  generateVideo(form) {
    return postForm("/api/generate", form, "Generation failed.");
  },

  uploadAsset(file) {
    const form = new FormData();
    form.append("asset", file);
    return postForm("/api/node/upload-asset", form, "Could not upload an asset.");
  },

  generateImage(body) {
    return postJson("/api/node/generate-image", body, "Image generation failed.");
  },

  async generateNodeVideo(body) {
    if (isMagi2Model(body.model) || isHappyWanModel(body.model)) {
      const { response, data } = await nodeApi.generateVideo(body);
      return ensureOk(response, data, `${body.model} generation failed.`);
    }
    return postJson("/api/node/generate-video", body, "Video generation failed.");
  }
};

export const nodeApi = {
  async imageObjectCache(body) {
    const { response, data } = await fetchJsonApi("/api/node/image-object-cache", jsonBody(body), "Object scan", { timeoutMs: 15000, retryLocalApi: false });
    ensureOk(response, data, "Could not restore the object scan.");
    if (body.draftState !== undefined && data?.saved !== true) throw new Error("Restart the Newt Node backend to save this image editor draft.");
    return data;
  },
  async imageObjects(body) {
    if (isNanoBanana3Model(body.scanModel)) {
      const health = await getJson("/api/health", "Could not verify Nano Banana 3 Object Selection support.");
      if (health.routes?.nanoBanana3ObjectSelection !== true) throw new Error("Restart the NewtNode backend to activate Nano Banana 3 Object Selection. No scan was submitted.");
    }
    let response;
    try {
      response = await fetch(localApiFetchUrl("/api/node/image-objects"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(600000) });
    } catch {
      throw new Error("The selection connection was interrupted. Check History and the selected provider before trying again; the request was not retried.");
    }
    return ensureOk(response, await readJsonResponse(response, "Object Selection"), "Object Selection failed.");
  },
  async planExplore(body) {
    if (body.version >= 2) {
      const health = await getJson("/api/health", "Could not verify Explore look controls.");
      if (body.version >= 3 && health.routes?.exploreArtDirection !== true) throw new Error("Restart the NewtNode backend to activate broader art directions. No planning or generation was submitted.");
      if (health.routes?.exploreLookVariation !== true) throw new Error("Restart the NewtNode backend to activate Explore's new look controls. No planning or generation was submitted.");
    }
    return postJson("/api/node/explore-plan", body, "Explore planning");
  },
  async editImage(form) {
    if (isNanoBanana3Model(form.get("model"))) await requireNanoBanana3(form.get("mode") === "layers");
    // A paid edit must never be replayed through the generic fallback transport.
    let response;
    try {
      response = await fetch(localApiFetchUrl("/api/node/edit-image"), {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(960000)
      });
    } catch {
      throw new Error("The edit connection was interrupted. Check History and the selected provider before generating again; the request was not retried.");
    }
    return ensureOk(response, await readJsonResponse(response, "Image edit"), "Image edit failed.");
  },

  uploadAsset(form, label = "Asset upload") {
    return fetchJsonApi("/api/node/upload-asset", { method: "POST", body: form }, label);
  },

  async saveImageSelection(form) {
    const { response, data } = await fetchJsonApi("/api/node/save-image-selection", { method: "POST", body: form }, "Save Selection", { retryLocalApi: false });
    return ensureOk(response, data, "Could not save selection.");
  },

  async identifyImageBox(body) {
    const { response, data } = await fetchJsonApi("/api/node/identify-image-box", jsonBody(body), "Box identification", { retryLocalApi: false, timeoutMs: 330000 });
    return ensureOk(response, data, "Could not identify this box.");
  },

  uploadVideoAsset(form, label = "Video import") {
    return fetchJsonApi("/api/node/upload-video-asset", { method: "POST", body: form }, label);
  },

  uploadTransferCollage(form, label = "Mood Board compile") {
    return fetchJsonApi("/api/node/upload-transfer-collage", { method: "POST", body: form }, label);
  },

  composerFrame(body, label = "Composer capture") {
    return fetchJsonApi("/api/node/composer-frame", jsonBody(body), label);
  },

  async videoOutpaintPrompt(body) {
    const health = await getJson("/api/health", "Could not verify outpainting prompt support.");
    assertOutpaintConsistencySupport(body, health);
    if (health.routes?.videoOutpaintPrompt !== true) throw new Error("Restart the NewtNode backend to activate outpainting prompt analysis. No analysis was submitted.");
    if (body.maskImageUrl && health.routes?.videoOutpaintFramePresence !== true) throw new Error("Restart the NewtNode backend to activate frame-by-frame outpainting analysis. No analysis was submitted.");
    return fetchJsonApi("/api/node/video-outpaint-prompt", jsonBody(body), "Outpainting prompt analysis");
  },

  processText(body, label = "Text processing") {
    return fetchJsonApi("/api/node/process-text", jsonBody(body), label);
  },

  async runSkillDirector(body, label = "Director") {
    if (normalizeFilmDirectorApproach(body.approach) === "style-transfer") {
      const health = await getJson("/api/health", "Could not verify Director StyleTransfer support.");
      if (health.routes?.directorStyleTransfer !== true || health.routes?.directorStyleTransferReferencePlan !== 2) {
        throw new Error("Restart NewtNode to activate Director StyleTransfer. The running backend does not support it. No Director generation was submitted; your approach and drafts are preserved.");
      }
    }
    return fetchJsonApi("/api/node/run-skill-director", jsonBody(body), label);
  },

  qwenCameraEdit(body, label = "Camera edit") {
    return fetchJsonApi("/api/node/qwen-camera-edit", jsonBody(body), label);
  },

  utilityImage(body, label = "Utility image generation") {
    return fetchJsonApi("/api/node/utility-image", jsonBody(body), label);
  },

  colorIdMatte(body, label = "Color ID to Matte") {
    return fetchJsonApi("/api/node/color-id-matte", jsonBody(body), label);
  },

  colorIdMatteForm(form, label = "Color ID to Matte") {
    return fetchJsonApi("/api/node/color-id-matte", { method: "POST", body: form }, label);
  },

  generateImage(body, label = "Image generation") {
    return fetchJsonApi("/api/node/generate-image", jsonBody(body), label);
  },

  previewInpaint(body, label = "Preview inpainting") {
    return fetchJsonApi("/api/node/preview-inpaint", jsonBody(body), label);
  },

  reviewStoryboardSequence(body) { return fetchJsonApi("/api/node/storyboard-review", jsonBody(body), "Storyboard sequence review"); },
  reviseStoryboard(body) { return fetchJsonApi("/api/node/storyboard-revise", jsonBody(body), "Storyboard revision"); },
  async storyboardScript(mode, body) {
    const health = await getJson("/api/health", "Could not verify PDF import support.");
    if (health.routes?.storyboardScriptImport !== true) throw new Error("Restart NewtNode to activate PDF script import.");
    return postJson(`/api/node/storyboard-script-${mode}`, body, "Script PDF import");
  },
  async planStoryboard(body, label = "Storyboard planning") {
    if (body.storyboardApproach === "Shot List") { const health = await getJson("/api/health", "Could not verify authored shots."); if (health.routes?.storyboardShotList !== true) throw new Error("Restart NewtNode before planning authored shots. No generation submitted."); }
    return fetchJsonApi("/api/node/storyboard-plan", jsonBody(body), label);
  },
  async planStoryboardV2(body, label = "Storyboard planning") {
    if (body.storyboardApproach === "Shot List") { const health = await getJson("/api/health", "Could not verify authored shots."); if (health.routes?.storyboardShotList !== true) throw new Error("Restart NewtNode before planning authored shots. No generation submitted."); }
    return fetchJsonApi("/api/node/storyboard-plan-v2", jsonBody(body), label);
  },
  reviseStoryboardV2(body) { return fetchJsonApi("/api/node/storyboard-revise-v2", jsonBody(body), "Storyboard revision"); },
  reviewStoryboardSequenceV2(body) { return fetchJsonApi("/api/node/storyboard-review-v2", jsonBody(body), "Storyboard sequence review"); },

  reviewStoryboardFrame(body, label = "Storyboard frame QC") {
    return fetchJsonApi("/api/node/storyboard-qc", jsonBody(body), label);
  },

  exportStoryboardFrame(body, label = "Storyboard frame export") {
    return fetchJsonApi("/api/node/storyboard-export-frame", jsonBody(body), label);
  },

  exportStoryboardBoard(body, label = "Storyboard board export") {
    return fetchJsonApi("/api/node/storyboard-export-board", jsonBody(body), label);
  },

  async generate3d(body, label = "3D generation") {
    if (isTripoH35Model(body.model)) {
      const health = await getJson("/api/health", "Could not verify Tripo H3.5 support.");
      if (!health.routes?.tripoH35) throw new Error("Restart the NewtNode backend to activate Tripo H3.5. No generation was submitted.");
      return fetchJsonApi("/api/node/generate-3d", jsonBody(body), label, { retryLocalApi: false });
    }
    return fetchJsonApi("/api/node/generate-3d", jsonBody(body), label);
  },

  async generateVideo(body, label = "Video generation") {
    if (isHappyWanModel(body.model)) {
      const health = await getJson("/api/health", "Could not verify HappyWan support.");
      if (!health.routes?.happyWan) throw new Error("Restart the NewtNode backend to activate HappyWan. No generation was submitted.");
      return fetchJsonApi("/api/node/generate-video", jsonBody(body), label, { retryLocalApi: false });
    }
    if (isMagi2Model(body.model)) {
      const health = await getJson("/api/health", "Could not verify MAGI-2 support.");
      if (!health.routes?.magi2) throw new Error("Restart the NewtNode backend to activate MAGI-2. No generation was submitted.");
      return fetchJsonApi("/api/node/generate-video", jsonBody(body), label, { retryLocalApi: false });
    }
    if (isFlux3MaxModel(body.model)) {
      const health = await getJson("/api/health", "Could not verify FLUX 3 Max support.");
      if (health.routes?.flux3Max !== true) throw new Error("Restart the NewtNode backend to activate FLUX 3 Max. No generation was submitted.");
      return fetchJsonApi("/api/node/generate-video", jsonBody(body), label, { retryLocalApi: false });
    }
    const seedance4k = isSeedance25Model(body.model) && String(body.resolution).toLowerCase() === "4k";
    if (seedance4k || body.seedanceDraft || body.seedanceTask === "edit" || body.seedanceExtend === true) {
      const health = await getJson("/api/health", "Could not verify Seedance support.");
      if (seedance4k && health.routes?.seedanceDraftFinishResolution !== true) throw new Error("Restart the backend to activate Seedance 2.5 4K output. No generation was submitted.");
      if (body.seedanceDraft && (health.routes?.seedanceDrafts !== true || health.routes?.seedanceMultiProviderDrafts !== true || health.routes?.seedanceDraftPairedFilenames !== true)) throw new Error("Restart the backend to activate Draft mode with paired filenames. No generation was submitted.");
      if (body.seedanceTask === "edit" && health.routes?.seedanceVideoEditing !== true) throw new Error("Restart the backend to activate video editing. No generation was submitted.");
      if (body.seedanceExtend === true && health.routes?.seedanceExtend !== true) throw new Error("Restart the backend to activate Extend. No generation was submitted.");
    }
    if (supportsDurableVideo(body.model)) {
      const request = {
        ...body, durableGeneration: true,
        generationRunId: body.generationRunId || `video-${globalThis.crypto.randomUUID()}`
      };
      return waitForRemoteVideo(request, {
        submit: (payload) => fetchJsonApi("/api/node/generate-video", jsonBody(payload), label, { retryLocalApi: false, timeoutMs: 120000 }),
        get: remoteVideoJobsApi.get
      });
    }
    return fetchJsonApi("/api/node/generate-video", jsonBody(body), label);
  },

  async completeSeedanceDraft(body) {
    const health = await getJson("/api/health", "Could not verify draft finishing support.");
    if (health.routes?.seedanceDrafts !== true || health.routes?.seedanceMultiProviderDrafts !== true) throw new Error("Restart the backend to activate multi-provider draft finishing. No generation was submitted.");
    if (body.resolution === "4k" && health.routes?.seedanceDraftFinishResolution !== true) throw new Error("Restart the backend to activate 4K draft finishing. No generation was submitted.");
    if (body.draftCompletionDestination && health.routes?.seedanceDraftBatchDelivery !== true) throw new Error("Restart the backend to activate draft batch delivery. No generation was submitted.");
    if (health.routes?.seedanceDraftPairedFilenames !== true) throw new Error("Restart the backend to activate paired draft filenames. No generation was submitted.");
    const request = { ...body, generationRunId: "seedance-finish-" + body.receiptId };
    const { response, data } = await waitForRemoteVideo(request, {
      submit: payload => fetchJsonApi("/api/node/seedance-draft/complete", jsonBody(payload), "Draft completion", { retryLocalApi: false, timeoutMs: 120000 }),
      get: remoteVideoJobsApi.get
    });
    return ensureOk(response, data, "Could not finish the draft.");
  },
  async prepareVideoOutpaint(body) {
    const health = await getJson("/api/health", "Could not verify video outpaint support.");
    assertOutpaintConsistencySupport(body, health);
    if (normalizeVideoOutpaintSettings(body.videoOutpaint).model === "seedance-2.5" && health.routes?.videoOutpaintSeedanceSourceFrames !== true) throw new Error("Restart the backend to preserve the complete source frame count and timing. No generation was submitted.");
    if (normalizeVideoOutpaintSettings(body.videoOutpaint).repeatCount > 1 && normalizeVideoOutpaintSettings(body.videoOutpaint).keepAllRepeats && health.routes?.videoOutpaintSeedanceAllRepeats !== true) throw new Error("Restart the backend to activate full-repeat debug output. No generation was submitted.");
    if (normalizeVideoOutpaintSettings(body.videoOutpaint).repeatCount > 1 && health.routes?.videoOutpaintSeedanceRepeats !== true) throw new Error("Restart the backend to activate Seedance canvas repeats. No generation was submitted.");
    if (body.canvasVideoUrl && health.routes?.videoOutpaintSuppliedCanvas !== true) throw new Error("Restart NewtNode to activate the Canvas video input. No generation was submitted.");
    if (normalizeVideoOutpaintSettings(body.videoOutpaint).model === "seedance-2.5" && health.routes?.videoOutpaintFullResolution !== true) throw new Error("Restart the backend to activate full-resolution Seedance outpainting. No generation was submitted.");
    if (health.routes?.videoOutpaint !== true) throw new Error("Restart the NewtNode backend to activate Video Outpaint. No paid generation was submitted.");
    if (body.videoOutpaint?.frame && health.routes?.videoOutpaintFraming !== true) throw new Error("Restart the NewtNode backend to activate edited outpainting frames. No generation was submitted.");
    if (normalizeVideoOutpaintSettings(body.videoOutpaint).model === "seedance-2.5" && health.routes?.videoOutpaintLocalMasks !== true) throw new Error("Restart the backend to activate local Seedance canvas preparation. No generation was submitted.");
    return fetchJsonApi("/api/node/video-outpaint-prepare", jsonBody(body), "Prepare outpaint canvas", { retryLocalApi: false });
  },
  async finishVideoOutpaint(body) {
    const health = await getJson("/api/health", "Could not verify outpaint matching support.");
    assertOutpaintConsistencySupport(body, health);
    if (health.routes?.videoOutpaintMatching !== true) throw new Error("Restart the backend to activate outpaint matching and QC. No generation was submitted.");
    return fetchJsonApi("/api/node/video-outpaint-finish", jsonBody(body), "Match and QC outpainting", { retryLocalApi: false, timeoutMs: 600000 });
  },
  async utilityVideo(body, label = "Utility video generation") {
    const ltxModel = findLtxVfxModel(body.model);
    if (ltxModel) {
      const health = await getJson("/api/health", "LTX-2.5 VFX support");
      if (health.routes?.ltxVfx !== true) throw new Error("Restart NewtNode to enable LTX-2.5 VFX.");
      if (ltxModel === ltxVfxModels.hdr && health.routes?.ltxHdrBatches !== true) {
        throw new Error("Restart the NewtNode backend to enable 65-frame HDR batching. No Fal request was submitted.");
      }
    }
    if (body.model === "Video Outpaint") {
      label = body.videoOutpaintRepair ? "QC Edits..." : "Generating Fill...";
      const health = await getJson("/api/health", "Could not verify video outpaint support.");
      assertOutpaintConsistencySupport(body, health);
      if (body.videoOutpaintPrepared && health.routes?.videoOutpaintPreparedReuse !== true) throw new Error("Restart Newt Node to reuse the saved canvas. No generation was submitted.");
      if (normalizeVideoOutpaintSettings(body.videoOutpaint).model === "seedance-2.5" && health.routes?.videoOutpaintSeedanceSourceFrames !== true) throw new Error("Restart the backend to preserve the complete source frame count and timing. No generation was submitted.");
      if (normalizeVideoOutpaintSettings(body.videoOutpaint).repeatCount > 1 && normalizeVideoOutpaintSettings(body.videoOutpaint).keepAllRepeats && health.routes?.videoOutpaintSeedanceAllRepeats !== true) throw new Error("Restart the backend to activate full-repeat debug output. No generation was submitted.");
      if (normalizeVideoOutpaintSettings(body.videoOutpaint).repeatCount > 1 && health.routes?.videoOutpaintSeedanceRepeats !== true) throw new Error("Restart the backend to activate Seedance canvas repeats. No generation was submitted.");
    if (body.canvasVideoUrl && health.routes?.videoOutpaintSuppliedCanvas !== true) throw new Error("Restart NewtNode to activate the Canvas video input. No generation was submitted.");
      if (health.routes?.videoOutpaintMatching !== true) throw new Error("Restart the backend to activate automatic outpaint matching and QC. No generation was submitted.");
      if (normalizeVideoOutpaintSettings(body.videoOutpaint).model === "seedance-2.5") {
        if (health.routes?.videoOutpaintFullResolution !== true) throw new Error("Restart the backend to activate full-resolution Seedance outpainting. No generation was submitted.");
        if (health.routes?.videoOutpaintLocalMasks !== true) throw new Error("Restart the backend to activate local Seedance canvas preparation. No generation was submitted.");
        if (health.routes?.videoOutpaintSeedance !== true) throw new Error("Restart the backend to activate Seedance outpainting. No generation was submitted.");
        return nodeApi.generateVideo(seedanceOutpaintRequest(body), label);
      }
      if (health.routes?.videoOutpaint !== true) throw new Error("Restart the NewtNode backend to activate Video Outpaint. No generation was submitted.");
      if (body.videoOutpaint?.frame && health.routes?.videoOutpaintFraming !== true) throw new Error("Restart the NewtNode backend to activate edited outpainting frames. No generation was submitted.");
    }
    return fetchJsonApi("/api/node/utility-video", jsonBody(body), label);
  },

  async saveOutput(body, label = "Output save") {
    if (body.seedanceDraftOutput || body.seedanceFinishedFileName) {
      const health = await getJson("/api/health", "Could not verify paired draft filename support.");
      if (health.routes?.seedanceDraftPairedFilenames !== true) throw new Error("Restart the backend to activate paired draft filenames.");
    }
    return fetchJsonApi("/api/node/save-output", jsonBody(body), label);
  },

  previewOutput(body, label = "Output filename preview") {
    return fetchJsonApi("/api/node/preview-output", jsonBody(body), label);
  },

  editMedia(body, label = "Edit media") {
    return fetchJsonApi("/api/node/edit-media", jsonBody(body), label);
  },

  editPreview(body, label = "Edit preview") {
    return fetchJsonApi("/api/node/edit-preview", jsonBody(body), label);
  },

  assemblyProbe(body, label = "Timeline media probe") {
    return fetchJsonApi("/api/node/assembly-probe", jsonBody(body), label);
  },

  assemblyRender(body, label = "Timeline render") {
    return fetchJsonApi("/api/node/assembly-render", jsonBody(body), label);
  },

  async assemblyExtractFrame(body, label = "Timeline frame extraction") {
    const health = await getJson("/api/health", "Could not verify Timeline extraction support.");
    if (health.routes?.timelineExtractFrame !== true) throw new Error("Restart NewtNode to activate Timeline frame extraction. No render was submitted.");
    return fetchJsonApi("/api/node/assembly-extract-frame", jsonBody(body), label);
  }
};

export const systemApi = {
  selectFolder(body) {
    return systemDialogRequest("/api/system/select-folder", body, "Folder picker");
  },

  selectLoraFile(body) {
    return systemDialogRequest("/api/system/select-lora-file", body, "LoRA file picker");
  },

  selectSavePath(body) {
    return systemDialogRequest("/api/system/select-save-path", body, "Save picker");
  },

  openWorkflowFile(body, label = "Open workflow") {
    return systemDialogRequest("/api/system/open-workflow-file", body, label);
  },

  saveWorkflowFile(body, label = "Save workflow") {
    return controlJsonApi("/api/system/save-workflow-file", jsonBody(body), label, { timeoutMs: 15000 });
  },

  comfyWanStatus({ workflow = "", rootPath = "" } = {}) {
    const params = new URLSearchParams();
    if (workflow) params.set("workflow", workflow);
    if (rootPath) params.set("rootPath", rootPath);
    const suffix = params.toString() ? `?${params.toString()}` : "";
    return getJson(`/api/comfy-wan/status${suffix}`, "Could not check ComfyUI.");
  },

  minimaxH3LocalStatus() {
    return getJson("/api/minimax-h3-local/status", "Could not check Local MiniMax H3.");
  },

  async openProjectOutputFolder(body, label = "Open output folder") {
    const path = "/api/system/open-project-output-folder";
    const lane = await selectControlLane(path, label);
    return controlJsonApi(path, jsonBody(body), label, { preferClientProxy: lane === "proxy", timeoutMs: 5000 });
  },

  projectOutputPath(body) {
    return controlJsonApi("/api/system/project-output-path", jsonBody(body), "Project output path");
  }
};

async function systemDialogRequest(path, body, label) {
  await exitFullscreenForSystemDialog();
  const lane = await selectControlLane(path, label);
  return controlJsonApi(path, jsonBody(body), label, { preferClientProxy: lane === "proxy" });
}

function controlJsonApi(path, options, label, requestOptions = {}) {
  // Generations keep long-lived requests open against the primary API origin.
  // A dedicated loopback origin keeps desktop controls in their own browser
  // connection pool without depending on the Vite proxy.
  return fetchJsonApi(path, options, label, { preferControlServer: true, ...requestOptions });
}

async function controlRequestData(path, options, fallbackMessage) {
  const { response, data } = await controlJsonApi(path, options, fallbackMessage);
  return ensureOk(response, data, fallbackMessage);
}

async function selectControlLane(path, label) {
  if (!canRetryLocalApi(path)) return "direct";

  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), 3000);
  try {
    return await Promise.any([
      fetch(`${localControlApiBaseUrl}/api/system/control-health`, { signal: controller.signal })
        .then(requireHealthyResponse)
        .then(() => "direct"),
      fetch("/api/system/control-health", { signal: controller.signal })
        .then(requireHealthyResponse)
        .then(() => "proxy")
    ]);
  } catch {
    throw new Error(`${label} could not open because the local app server is offline. Restart NewtNode and try again.`);
  } finally {
    globalThis.clearTimeout(timeout);
  }
}

function requireHealthyResponse(response) {
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

async function exitFullscreenForSystemDialog() {
  if (typeof document === "undefined") return;

  try {
    if (document.fullscreenElement && document.exitFullscreen) {
      await document.exitFullscreen();
      return;
    }
    if (document.webkitFullscreenElement && document.webkitExitFullscreen) {
      document.webkitExitFullscreen();
    }
  } catch {
    // The picker can still open if the browser declines the fullscreen exit.
  }
}

export const settingsApi = {
  load({ includeSecrets = true } = {}) {
    return controlRequestData(
      `/api/settings?includeSecrets=${includeSecrets ? "1" : "0"}`,
      { method: "GET" },
      "Could not load settings."
    );
  },

  save(body) {
    return controlRequestData("/api/settings", jsonBody(body), "Could not save settings.");
  },

  validateKeys() {
    return controlRequestData("/api/settings/validate-keys", jsonBody({}), "Could not validate API keys.");
  },

  update(body) {
    return controlRequestData("/api/settings/update", jsonBody(body), "Could not update NewtNode.");
  },

  async restart() {
    const message = "Could not restart NewtNode.";
    const { response, data } = await controlJsonApi("/api/settings/restart", jsonBody({}), message);
    return response.status === 409 ? data : ensureOk(response, data, message);
  }
};

export const composerApi = {
  listPoses() {
    return fetchJsonApi("/api/composer-poses", { method: "GET" }, "Pose library");
  },

  savePose(pose) {
    return fetchJsonApi("/api/composer-poses", jsonBody({ pose }), "Pose save");
  },

  deletePose(poseId) {
    return fetchJsonApi(`/api/composer-poses/${encodeURIComponent(poseId)}`, { method: "DELETE" }, "Pose delete");
  }
};

export const workflowApi = {
  listSummary() {
    return controlRequestData("/api/saved-workflows?summary=1", { method: "GET" }, "Could not load saved workflows.");
  },

  open(fileName) {
    return controlRequestData(`/api/saved-workflows/${encodeURIComponent(fileName)}`, { method: "GET" }, "Could not load workflow.");
  },

  async save(workflow) {
    if (workflow.canvases) { const health=await getJson("/api/health","Multi-canvas support"); if(!health.routes?.projectCanvases) throw new Error("Restart NewtNode before saving multi-canvas projects."); }
    return controlRequestData("/api/saved-workflows", jsonBody(workflow), "Could not save workflow.");
  },

  autosave(body) {
    return controlRequestData("/api/saved-workflows/autosave", jsonBody(body), "Could not autosave workflow.");
  },

  registerPackage(workflow) {
    return controlRequestData("/api/saved-workflows/register-package", jsonBody(workflow), "Could not register workflow package.");
  },

  remove(fileName) {
    return controlRequestData(
      `/api/saved-workflows/${encodeURIComponent(fileName)}`,
      { method: "DELETE" },
      "Could not remove workflow from the dropdown."
    );
  }
};

export const storageApi = {
  diagnostics() {
    return getJson("/api/storage/diagnostics", "Could not load storage diagnostics.");
  }
};

function jsonBody(body) {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  };
}

export const pricingApi = {
  load() { return getJson("/api/pricing", "Could not load pricing status."); },
  async quote(settings) {
    const { response, data } = await fetchJsonApi("/api/pricing/quote", {
      method: "POST", headers: { "Content-Type": "application/json", "X-Newt-Local": "1" },
      body: JSON.stringify(settings), signal: AbortSignal.timeout(12000)
    }, "Price estimate");
    return ensureOk(response, data, "Price estimate unavailable.");
  },
  async refresh() {
    const { response, data } = await fetchJsonApi("/api/pricing/refresh", {
      method: "POST", headers: { "Content-Type": "application/json", "X-Newt-Local": "1" }, body: "{}"
    }, "Pricing refresh");
    return ensureOk(response, data, "Could not refresh pricing.");
  },
  async setEnabled(enabled) {
    const { response, data } = await fetchJsonApi("/api/pricing/settings", {
      method: "POST", headers: { "Content-Type": "application/json", "X-Newt-Local": "1" }, body: JSON.stringify({ enabled })
    }, "Pricing settings");
    return ensureOk(response, data, "Could not save pricing settings.");
  },
  async reconcile() {
    const { response, data } = await fetchJsonApi("/api/pricing/reconcile", {
      ...jsonBody({}), headers: { "Content-Type": "application/json", "X-Newt-Local": "1" }
    }, "Reconcile unpriced runs", { retryLocalApi: false, timeoutMs: 60000 });
    return ensureOk(response, data, "Could not reconcile unpriced runs.");
  },
  async recordCharge(charge) {
    const { response, data } = await fetchJsonApi("/api/pricing/record-charge", {
      ...jsonBody(charge), headers: { "Content-Type": "application/json", "X-Newt-Local": "1" }
    }, "Record USD charge", { retryLocalApi: false, timeoutMs: 60000 });
    return ensureOk(response, data, "Could not record this charge.");
  }
};

export const audioModelApi = {
  async prepareDialogue(body) {
    let response;
    try { response = await fetch(localApiFetchUrl("/api/node/prepare-character-dialogue"), { ...jsonBody(body), signal: AbortSignal.timeout(960000) }); }
    catch { throw new Error("Speech preparation was interrupted. Check History before trying again; no automatic retry was made."); }
    return ensureOk(response, await readJsonResponse(response, "Character dialogue"), "Could not prepare Character dialogue.");
  },
  voices: (refresh = false) => getJson(`/api/elevenlabs/voices${refresh ? "?refresh=1" : ""}`, "Could not load ElevenLabs voices."),
  async generate(body) {
    if (body.audioMode === "tts" && body.ttsModel === "eleven_v4") {
      const health = await getJson("/api/health", "Could not verify Eleven v4 support.");
      if (health.routes?.elevenLabsV4 !== true) throw new Error("Restart the NewtNode backend to activate Eleven v4. No generation was submitted.");
    }
    // A paid audio POST must never be replayed by the generic localhost fallback.
    let response;
    try {
      response = await fetch(localApiFetchUrl("/api/node/generate-audio"), {
        ...jsonBody(body), signal: AbortSignal.timeout(960000)
      });
    } catch {
      throw new Error("The audio generation connection was interrupted. Check ElevenLabs history before rerunning; the request was not retried.");
    }
    return ensureOk(response, await readJsonResponse(response, "Audio generation"), "Audio generation failed.");
  }
};

export const cameraCoverageApi = {
  async start(body) {
 const health = await getJson("/api/health", "Could not verify ReFrame support.");
 const blocked = health.routes?.cameraCoverage !== true || (body.pathMode === "travel" && health.routes?.cameraCoverageTravel !== true) || (body.protectFraming && health.routes?.cameraCoverageFraming !== true);
 if (blocked) throw Object.assign(new Error("Restart NewtNode to activate ReFrame and Protect Framing. No generation submitted."), { status:409 });
 try { return await postJson("/api/node/camera-coverage", body, "ReFrame"); }
 catch (error) { throw new Error(error.message + " NewtNode did not resubmit or cancel the request; check History before rerunning."); }
},
  job: id => getJson(`/api/node/camera-coverage/${encodeURIComponent(id)}`, "ReFrame status"),
  capture: body => postJson("/api/node/camera-coverage-capture", body, "Capture coverage shot")
};

export const ideogramVectorApi = {
  looks: () => getJson("/api/vector-looks", "Saved Vector looks"),
  saveLook: body => postJson("/api/vector-looks", body, "Save Vector look"),
  removeLook: id => deleteJson(`/api/vector-looks/${encodeURIComponent(id)}`, "Remove Vector look"),
  nameLayers: (body, { signal } = {}) => requestData("/api/node/vector-layers/name", { ...jsonBody({ ...body, editorVersion: body.editorVersion || 2 }), signal }, "Name vector layers"),
  inspectLayers: (body, { signal } = {}) => requestData("/api/node/vector-layers/inspect", { ...jsonBody(body), signal }, "Vector layers"),
  saveLayers: (body, { signal } = {}) => requestData("/api/node/vector-layers/save", { ...jsonBody(body), signal }, "Save vector layers"),
  pricing: () => getJson("/api/node/ideogram-vector-pricing", "Vector pricing"),
  generate: (body, { signal } = {}) => requestData("/api/node/ideogram-vector", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal
  }, "Ideogram Vector"),
  job: requestId => getJson(`/api/node/ideogram-vector/${encodeURIComponent(requestId)}`, "Vector request status")
};
