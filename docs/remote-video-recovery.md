# Seedance Generation Recovery

Krea Seedance 2.0 and 2.5 omit the retired `generate_audio` request field (rejected by Krea after 2026-10-30). Generate Audio off remains enforced by local audio stripping during finalization; saved audio settings and Fal/Atlas requests retain their existing behavior. Normal Krea requests disable prompt enhancement and preserve authored prompts. Krea validation messages include available parameter, issue and field-error details, with existing credential/URL redaction and bounded durable messages; failed or uncertain jobs are never automatically resubmitted.

Seedance 2.5 **extend to 4s** prepares short Reference Video clips locally through `server/seedance-extend.js` before provider upload. The generation route submits the managed dependency in the original reference slot and measures the prepared input for duration validation and pricing. Durable job acceptance retains the existing request identity.

## User Behavior

Seedance 2.0 and 2.5 requests made through the node API run as saved background jobs for Fal, Krea, and Atlas Cloud. No extra setting is required in the Video Model node. Atlas uploads references before acceptance, then records the job before making the paid submission; prediction polling, downloads, history, and restart recovery use the shared tracker.

The elapsed timer retains the original run start across acceptance retries and the transition into background tracking. It continues beyond three minutes even when the provider status is unchanged, and freezes only at a terminal state. Atlas jobs started before this integration cannot be adopted automatically if their provider ID was never saved; check their original provider history before restarting or resubmitting.

- Each generation in a batch has its own job ID and lifecycle. A 20-minute elapsed time is a warning per job, including queue time, not a batch deadline or a failure.
- Queued or processing jobs remain pending. A responsive status endpoint does not prove that inference is advancing; the UI reports what the provider actually says, without claiming it can reliably detect an internal stall.
- Status/network failures retry with backoff. Delayed jobs poll less frequently. No new paid request is submitted to recover an accepted job.
- Explicit Atlas HTTP 400 parameter rejections (including InvalidParameter.AspectRatioTooLarge and non-adaptive first-frame ratios) are confirmed task failures and stop polling. They must not appear as perpetual reconnecting jobs. Correct future inputs and submit only through a new explicit Run; existing request IDs are never replayed.
- Atlas predictions explicitly reporting failed/cancelled/timeout also stop tracking when wrapped in an HTTP or provider-code error. The original prediction ID and model are validated first. Generic HTTP 400, authentication, missing-status and connection errors alone do not prove an accepted job failed. Task-type mismatch errors explain how to select Edit Existing Video for a future run; saved requests remain immutable.
- Completed clips appear individually, updating connected Preview nodes, the generation's Output target, and project history while other batch clips are still running.
- Restarting Newt resumes jobs with saved provider IDs. Reopening the original workflow restores pending state and applies new results once. Save As copies and unrelated workflows do not adopt those jobs.
- Changing or disabling the provider key pauses provider access until the original key is enabled and selected again. There is no silent provider or account fallback.
- Confirmed provider failure, cancellation, or input rejection fails that job. If submission might have succeeded but no provider ID reached Newt, it becomes **Needs attention: acceptance unknown** and stops holding the node in an endless running state. Check the provider before manually starting another generation; blindly retrying could incur a second charge.
- Atlas HTTP 402 is a confirmed billing rejection (insufficient balance or exhausted allowance), displayed as a failed run with billing guidance rather than unknown acceptance. It is never automatically resubmitted. Older records already marked uncertain retain their original state.
- If downloading or saving fails, the generated result remains pending for local-save recovery. An expired download link triggers retrieval from the original provider job again.

This cannot guarantee provider completion, and it cannot retrospectively recover pre-update jobs that never entered the registry. Other model families and legacy synchronous callers keep their existing behavior. Composer callers of the node API receive the same recovered response while open, but automatic graph reconciliation after reopening currently targets Video Model nodes. Recovered results are still available in project output history.

### Resolve An Uncertain Submission

Submission start and confirmed provider acceptance are separate timestamps. An unknown submission has no acceptance timestamp. A failed recovery lookup records its own diagnostic and keeps the original submission error visible, including after a restart.

Expand the affected run's **Needs attention** row inside the Video Model node, open its provider link, and confirm that you checked the original provider run. Then choose one of these actions:

An Atlas submission timeout (HTTP 504) can leave the prediction ID unknown. Newt displays the timeout and holds the run for verification in Atlas task history. A matching prediction ID included in the submission response is retained for polling. An HTTP trace ID cannot be used as a prediction ID.

- Attach the provider's original job ID. If Atlas verifies that the identified prediction for this model already failed, Newt records its terminal outcome and reason. Newt validates it through the original provider/model endpoint and credential before resuming tracking. URLs and IDs already tracked by another run are rejected.
- Import the completed video downloaded from that run. Newt validates the local video, copies it to managed output storage, and completes normal result/history/catalog reconciliation. This does not submit to the provider.
- Dismiss local tracking. This retains the durable record but does not cancel a remote generation or refund its charge.

These are inline recovery controls, not a cross-project Jobs dashboard. Acknowledgement is required; Newt cannot independently prove that a manually chosen video or ID represents the intended take. Recovery controls are transient UI state and are not copied into workflow ownership.

## Ownership

| Module | Responsibility |
| --- | --- |
| `server/remote-video-jobs.js` | Durable registry, one worker per run, restart recovery, state transitions, retry scheduling, public job/progress views |
| `server/remote-job-store.js` | Per-job specifications/checkpoints and version-1 migration backup |
| `server/job-diagnostics.js` | Bounded, allowlisted state/error event trail |
| `server/seedance-job-provider.js` | Fal/Krea/Atlas submission and status/result adapters, bounded HTTP calls, original-key fingerprint checks |
| `server/routes/remote-video-jobs.js` | Idempotent acceptance, concurrent preparation deduplication, job lookup/list routes |
| `server/index.js` | Existing Seedance validation/uploads/request construction, managed output reservation/download, metadata/cost/history finalization |
| `src/remoteVideoJobClient.js` | Wait for accepted jobs across local connection interruptions without creating new run IDs |
| `src/remoteVideoJobs.js` | Shared scope, model eligibility, terminal-state and result-deduplication helpers |
| `src/remoteVideoRecovery.js`, `src/useRemoteVideoRecovery.js` | Reconcile reopened Video Model results and still-connected Output targets without rebuilding the graph on every poll |
| `src/remoteVideoRequests.js` | Coalesced in-flight/recent status reads; scoped incremental list requests |
| `src/components/RemoteVideoAttention.jsx` | Confirmed inline attach/import/dismiss controls |

## Protocol And Storage

`POST /api/node/generate-video` retains the existing body and adds `durableGeneration: true` plus a stable `generationRunId` for Seedance callers. Normal reference validation and uploads happen before acceptance. A successful acceptance returns `202 { job }`; other model contracts and legacy synchronous callers are unchanged. Repeating the same run ID and body returns the existing job; changing the body with that ID returns 409.

`GET /api/remote-video-jobs/:runId` returns the job and its normal typed result after completion. `GET /api/remote-video-jobs?scope=...` lists jobs for an exact workflow scope (project ID, package ID and normalized package path). These read-only calls use the control API lane. `GET /api/generation-progress` merges durable progress with request-scoped progress, without exposing prompts, credentials, or provider payloads. Completed siblings remain in progress accounting while their batch has active jobs.

The registry manifest is `server/data/remote-video-jobs.json`, ignored by git. Version 2 stores immutable prepared specifications in `remote-video-jobs.json.d/<run-hash>.spec.json` and small mutable checkpoints in matching `.state.json` files. Specs include provider inputs, workflow/output context, and credential fingerprints (never the key). Checkpoints retain provider IDs, save targets, results, and the latest 32 redacted events. Treat the directory as private project data. Completed specifications remain retained but are no longer rewritten by polling. A version-1 store migrates with a `.legacy-backup`; corrupt data fails startup closed. Do not delete the registry or rows to clear a stuck render.

`GET /api/remote-video-jobs?scope=...&cursor=...` returns changed summaries, a new epoch/revision cursor, a reset flag, and a suggested 3-second active or 15-second idle polling interval. Restart invalidates old cursors safely. Individual status requests share in-flight and brief recent snapshots. `POST /api/remote-video-jobs/:runId/recover` requires exact scope, acknowledgement, and an idle uncertain run; actions are `attach`, `import`, and `dismiss`. This POST is never blindly retried.

State sequence: `accepted -> submitting -> queued/running -> downloading -> completed`. Confirmed failures become `failed`. Temporary polling, credential, or persistence problems become `recovering`. A submission without a safely recorded ID becomes `uncertain`; it is not automatically submitted again, including after restart. Explicit dismissal becomes terminal `dismissed` for local tracking only. Uncertain jobs are attention-required, not terminal provider results or active generation progress.

Persist `submitting` before the paid POST and the returned provider ID immediately afterward. The unavoidable crash window between provider acceptance and saving its ID must remain uncertain, not become a retry. Provider POSTs deliberately avoid SDK automatic retries. New model adapters must honor this contract.

Polls normally run every 3 seconds, slow to 15 seconds after 20 minutes, and back off up to 60 seconds after errors. Provider HTTP requests have a 60-second connection/request bound (Atlas submission: 120 seconds); media downloads have a 5-minute bound per attempt. Neither bound cancels the provider job. Resumed local saves reuse the reserved path and checkpoint; history/Stats deduplicate by generation run ID. The registry assumes one Newt backend process owns this data directory.

Atlas admits two active durable submissions by default, configurable with `NEWTNODE_ATLAS_VIDEO_CONCURRENCY`. Its original Atlas credential fingerprint is required for subsequent polling and recovery. Atlas cost metadata remains explicitly unpriced where no verified price is available.

Unchanged successful heartbeats update memory but persist at most once per 30 seconds. State transitions, acceptance IDs, errors, and download/finalization checkpoints still flush immediately. Fal admits two active durable submissions by default. Krea admits eight because Krea documents provider-managed backlog queueing; this prevents two slow renders from blocking unrelated workflows while retaining a local safety bound. Both are configurable with `NEWTNODE_FAL_VIDEO_CONCURRENCY` and `NEWTNODE_KREA_VIDEO_CONCURRENCY`. Waiting for an admission slot is not provider failure. Existing accepted jobs continue to be tracked even if a limit is subsequently reduced.

The node progress display includes the provider's latest state and a job-specific heartbeat. Krea Seedance 2.5 is marked delayed after 15 minutes of provider tracking and possibly stalled after 30 minutes. These are warnings, not terminal states: only a provider response of `completed`, `failed`, or `cancelled` ends the run. NewtNode continues polling the original request ID so a delayed result is not replaced by a second potentially billable submission.

## Verification

Run `npm test`, `npm run build`, `npm run test:browser`, `npm run smoke:isolated`, and `node --check server/index.js`. Targeted tests cover independent long-running batches, restart/migration, duplicate acceptance/ID attachment, original credentials, ambiguous submissions, recovery actions, provider terminal errors, expired links, save checkpoints, delta cursors, and client/result reconciliation. The isolated real API test imports a synthetic uncertain run into managed output/history/catalog. Tests use fake providers and temporary stores, not paid generations or production history.

For a live check, start a small authorized Seedance batch, confirm each result appears separately, and reload the workflow while another job is pending. Restart the backend only after its provider IDs are recorded. Verify that IDs remain unchanged, one history/cost record exists per completed generation, and Preview/Output use local media. Native macOS runtime checks still require a Mac; no Windows-specific APIs are used by the recovery modules.

## Timing diagnostics

Job status responses include allowlisted `timings`: preparation, local admission,
submission, provider tracking, local save and total milliseconds. Unknown stages
are null for older records. Tracking includes polling/network delay; it does not
separate provider queue time from inference. Atlas's reported `latency_ms` is
retained separately as `providerReportedLatencyMs`. The first observed output
time survives save retries and restart. Terminal timing stops advancing.
Completed History and result records include `generationTimings`, measured when
finalization writes them (before the final completed checkpoint).

Atlas Seedance 2.5 records individual reference-video durations and their total
in settings. Unreadable duration metadata is null rather than a misleading zero.
This does not apply Fal-specific duration limits to Atlas or alter saved requests.

## Draft previews and completion

An explicit Finish action may retry a confirmed failed completion using the same draft, original provider/key and resolution within its seven-day window. Each retry gets a separate durable `seedance-finish-<receiptId>-retry-N` record; failed attempts remain retained. A stable generation group deduplicates replays of the same action, including after failure or restart. Active, uncertain, dismissed and completed attempts are never resubmitted. Polling and reload do not initiate retries. Draft completion inherits the draft's audio settings; changing Generate Audio on the node does not change an existing provider draft.

Fal, Atlas Cloud and Krea Seedance 2.5 drafts enter this registry. The upstream draft or job ID survives polling and restart. Finalization stores a deterministic private receipt under the ignored `seedance-drafts/` directory. Finishing at a supported resolution accepts that receipt and creates `seedance-finish-<receiptId>` once. The shared worker handles submission, polling, admission, original-key checks, saved output targets, dialogue audio and History. Reloading the original workflow recovers the completion alongside the preserved draft. Copies may select the saved completion but cannot cause a second paid submission for the same receipt. Completing new work requires the original key and a seven-day window; existing accepted work continues recovery after expiry.

Finishing selected drafts as a batch groups progress while retaining one durable job per receipt. Draft generation and Output copies use the `_draft` suffix. The receipt remembers the first successful Output filename. New completions snapshot the connected video Output path when finishing starts and reuse the saved draft's take number and stem with `_draft` removed when the Output template is unchanged or uses the default paired name. A changed custom template governs the completion, and manual exports use the current custom Output template, using the normal collision and workflow fallback rules. History retains the receipt and paired filenames. Previously accepted jobs retain their stored destination.

An explicit Draft Finish action on a stopped, accepted completion resumes tracking its original provider job ID after verifying its original credential. It does not submit another generation. Stopped completions without a recorded provider ID remain blocked for manual verification.
