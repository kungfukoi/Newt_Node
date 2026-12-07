const apiBase = "https://api.atlascloud.ai/api/v1/model";
const fail = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const transientStatus = (status) => [408, 425, 429].includes(status) || status >= 500;

function providerDetail(value, depth = 0) {
  if (depth > 4) return "";
  if (typeof value === "string") return /<(?:!doctype|html|head|body)\b/i.test(value) ? "" : value.slice(0, 800);
  if (Array.isArray(value)) return value.map((item) => providerDetail(item, depth + 1)).filter(Boolean).join("; ");
  return value && typeof value === "object"
    ? providerDetail(value.message || value.msg || value.detail || value.error, depth + 1)
    : "";
}

export function atlasError(data, status) {
  if (status === 429) {
    return "Atlas Cloud is rate limiting requests (HTTP 429). Wait a moment and retry. If this persists, check the account/model limits with Atlas Cloud.";
  }
  if (status === 402) {
    return "Atlas Cloud rejected the request (HTTP 402): insufficient balance or exhausted allowance. Check billing for the account associated with the active Atlas Cloud key before starting another generation.";
  }
  if ([401, 403].includes(status)) {
    return "Atlas Cloud rejected the API key or its permissions. Check the active Atlas Cloud key in Settings.";
  }
  return `Atlas Cloud: ${providerDetail(data) || `HTTP ${status || 502} from the provider`}`;
}

async function readJson(response) {
  const text = await response.text();
  if (text.length > 2 * 1024 * 1024) {
    throw fail(502, "Atlas Cloud returned an unexpectedly large response.", { retryable: true });
  }
  try {
    return JSON.parse(text);
  } catch {
    throw fail(response.ok ? 502 : response.status, atlasError(null, response.status), {
      retryable: response.ok || transientStatus(response.status)
    });
  }
}

function secureUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}

export function createAtlasClient({
  fetchImpl = fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  onProgress = () => {}
} = {}) {
  async function request(path, key, options = {}, predictionId = "", submittedModel = "") {
    if (!String(key || "").trim()) throw fail(400, "Add and enable an Atlas Cloud API key in Settings first.");
    try {
      const response = await fetchImpl(`${apiBase}/${path}`, {
        ...options,
        headers: { ...options.headers, Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(options.method === "POST" ? 120000 : 60000),
        redirect: "error"
      });
      const data = await readJson(response);
      const providerCode = Number(data?.code);
      const errorStatus = !response.ok
        ? response.status
        : Number.isFinite(providerCode) && providerCode >= 400
          ? providerCode
          : null;
      // Atlas can wrap a terminal prediction in HTTP/code 400. Preserve that
      // prediction for the adapter's identity/model validation, not its raw body
      // on a generic error. Auth/gateway errors remain recoverable status errors.
      const prediction = data?.data || data;
      const terminalPrediction = predictionId && prediction?.id === predictionId &&
        ["failed", "canceled", "cancelled", "timeout"].includes(String(prediction.status || "").toLowerCase());
      // A gateway timeout can still carry the prediction created by this POST.
      // Only a prediction envelope can be polled; request_id traces the HTTP call.
      const submittedPrediction = errorStatus === 504 && submittedModel && data?.data?.model === submittedModel &&
        typeof prediction.id === "string" && /^[a-zA-Z0-9_-]{8,180}$/.test(prediction.id) &&
        typeof prediction.status === "string" && Boolean(prediction.status.trim());
      if (errorStatus && !terminalPrediction && !submittedPrediction) throw fail(errorStatus, atlasError(data, errorStatus), { retryable: transientStatus(errorStatus) });
      return data;
    } catch (error) {
      if (error.status) throw error;
      throw fail(502, "The Atlas Cloud connection was interrupted.", { retryable: true });
    }
  }

  async function upload(asset, key) {
    if (!asset?.buffer?.length || !/^(image|video|audio)\//.test(asset.mimeType || "")) {
      throw fail(400, "Atlas Cloud needs a valid image, video, or audio reference.");
    }
    const body = new FormData();
    body.append("file", new Blob([asset.buffer], { type: asset.mimeType }), asset.fileName || "reference");
    const data = await request("uploadMedia", key, { method: "POST", body });
    const url = secureUrl(data?.data?.url || data?.url || data?.data?.download_url);
    if (!url) throw fail(502, "Atlas Cloud did not return a usable reference upload URL. No generation was submitted.");
    return url;
  }

  async function generate({ mediaType, input, key }) {
    if (!["image", "video"].includes(mediaType) || !input?.model) {
      throw fail(400, "Unsupported Atlas Cloud generation request.");
    }
    let initial;
    try {
      initial = await request(mediaType === "video" ? "generateVideo" : "generateImage", key, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input)
      });
    } catch (error) {
      if (error.retryable) {
        error.message += " The submission may have been accepted. Check Atlas Cloud history before retrying; NewtNode did not resubmit it.";
      }
      throw error;
    }

    let job = initial?.data || initial;
    let draftId = job?.draft_id;
    const requestId = typeof job?.id === "string" ? job.id : "";
    if (!requestId) {
      throw fail(502, "Atlas Cloud returned no job ID. Check provider history before retrying; NewtNode did not resubmit it.");
    }
    let errors = 0;
    let notFound = 0;
    let previousStatus = "";
    for (let attempt = 0; mediaType === "video" || attempt < 600; attempt += 1) {
      const status = String(job?.status || "").toLowerCase();
      if (status !== previousStatus) {
        onProgress({ requestId, model: input.model, status });
        previousStatus = status;
      }
      if (["completed", "succeeded"].includes(status)) {
        const url = Array.isArray(job.outputs) ? job.outputs.map(secureUrl).find(Boolean) : "";
        if (!url) throw fail(502, `Atlas Cloud job ${requestId} completed without a usable output.`);
        return { requestId, url, job: { ...job, ...(job.draft_id || draftId ? { draft_id: job.draft_id || draftId } : {}) } };
      }
      if (["failed", "canceled", "cancelled", "timeout"].includes(status)) {
        throw fail(502, `Atlas Cloud job ${requestId} ${status}: ${providerDetail(job.error) || providerDetail(job.message) || "The provider ended this generation."}`);
      }
      if (!["", "created", "pending", "queued", "starting", "processing", "running", "in_queue", "in_progress"].includes(status)) {
        throw fail(502, `Atlas Cloud job ${requestId} has an unrecognized status. Check provider history; no cancellation or resubmission was sent.`);
      }
      await sleep(Math.min(30000, (mediaType === "video" ? 5000 : 2000) * 2 ** Math.min(errors, 4)));
      try {
        const response = await request(`prediction/${encodeURIComponent(requestId)}`, key);
        const nextJob = response?.data || response;
        if (!nextJob?.status || (nextJob.id && nextJob.id !== requestId)) {
          throw fail(502, "Atlas Cloud returned an invalid job status.", { retryable: true });
        }
        job = nextJob;
        draftId = job.draft_id || draftId;
        errors = 0;
        notFound = 0;
      } catch (error) {
        errors += 1;
        if (error.status === 404 && ++notFound <= 15) continue;
        if (error.retryable) continue;
        throw fail(error.status || 502, `${error.message} Check Atlas Cloud history for job ${requestId}; NewtNode did not cancel or resubmit it.`);
      }
    }
    throw fail(504, `Atlas Cloud image job ${requestId} is still pending. Check provider history before rerunning; no cancellation was sent.`);
  }

  // Single bounded calls for the durable tracker; it owns retries and checkpoints.
  return {
    upload, generate,
    submitVideo: (input, key) => request("generateVideo", key, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input)
    }, "", input.model),
    pollVideo: (requestId, key) => request(`prediction/${encodeURIComponent(requestId)}`, key, {}, requestId)
  };
}
