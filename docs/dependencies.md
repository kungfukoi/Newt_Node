# NewtNode Dependencies

NewtNode's application dependencies are declared in `package.json` and pinned by `package-lock.json`. Do not maintain a separate hand-written install list; update both package files whenever an npm runtime dependency changes.

For setup commands, validation tiers, environment overrides, and troubleshooting, see `development.md`.

## Runtime Requirements

MoGraph loads the bundled MediaPipe Tasks Vision browser runtime, WASM and Face Landmarker model from `public/mograph/vendor` only when editing or rendering. The backend uses the existing FFmpeg and fal client. No local generative model or additional service is required. See THIRD_PARTY_NOTICES.md for versions.

Keyer automatically installs its optional [CorridorKey 2.0 Python/CUDA runtime](keyer.md) on first Run on supported Windows x64 NVIDIA systems. `server/keyer-install.js` owns pinned source/weights revisions, Python/package setup and runtime verification. Data stays in ignored `server/data/corridorkey/`; root/Python overrides remain optional. The current Python adapter cannot run on macOS, where no CUDA downloads occur. No npm packages are added. Review upstream licensing before distributing an integration.

- Node.js 22.12 or newer on the 22 LTS line is recommended (CI uses Node 22). Current Vite requires Node `^20.19.0 || >=22.12.0`.
- npm, distributed with Node.js.
- Git is recommended but optional for public GitHub ZIP installs. The first Settings update adopts a shallow Git checkout when Git is available and otherwise uses GitHub source archives.
- Network access to the npm registry when dependencies are missing or the lockfile changes.
- FFmpeg and FFprobe are supplied by `ffmpeg-static` and `@ffprobe-installer/ffprobe`.

FFprobe uses platform-specific packages, including a native macOS ARM64 binary. The previous `ffprobe-static@3.1.0` package placed an Intel executable in its Darwin ARM64 directory. The isolated smoke test probes its generated video directly before exercising API recovery, so binary launch failures retain their original diagnostic.

Important direct runtime packages include:

| Package | Purpose |
| --- | --- |
| `react`, `react-dom` | Application UI runtime. |
| `@xyflow/react` | Node canvas, handles, viewport behavior, and connector rendering. |
| `ajv` | Strict JSON-schema validation for Director and Storyboard model responses. |
| `three` | Frame It and 3D media previews. |
| `express`, `cors`, `multer` | Local API and uploads. |
| `@fal-ai/client` | Fal model requests. |
| `ffmpeg-static`, `@ffprobe-installer/ffprobe` | Local media inspection and editing. |

## Automatic Launcher Install

`Launch_NewtNode.ps1` on Windows and `NewtNode.command` on macOS run `scripts/ensureDependencies.mjs` before building or starting NewtNode. The preflight runs `npm install --no-audit --no-fund` when:

- `node_modules` has not been initialized;
- dependency requirements or locked package content changed (app version bumps, formatting and file timestamps do not trigger reinstalls once the content stamp exists);
- a declared top-level package is missing; or
- an installed top-level version differs from `package-lock.json`.

Automatic installs use the gitignored `server/data/npm-cache` directory so launch does not depend on write access to the operating system user's global npm cache.

The preflight records a dependency-content fingerprint in `node_modules/.newtnode-dependencies.json`, including platform, architecture and Node ABI. It records the post-install lockfile because npm can rewrite it. The first upgraded launch uses the existing install timestamp to establish that stamp; subsequent launches compare content.

This ensures a normal git pull followed by launch installs additions such as `@xyflow/react` automatically. Run the same check manually with:

```bash
npm run deps:ensure
```

Settings updates from a GitHub ZIP installation use the same dependency install and launcher handoff. The updater tries a shallow clone first; if the Git executable is unavailable, Windows uses PowerShell archive extraction and macOS uses the system `ditto` utility. Source downloads are limited to 256 MiB and supported only for public HTTPS GitHub repository URLs.

ComfyUI custom nodes, Python packages, and Wan model files are separate machine-level dependencies documented in `comfyWan-requirements.yaml`.

## Test Dependencies

`@playwright/test` is a development dependency for the checked-in Chromium regression suite. Install its browser explicitly with `npx playwright install chromium` before `npm run test:browser`; normal application launch does not download a Playwright browser. Local generated fixtures use the existing bundled FFmpeg. CI installs Chromium on Windows and macOS after `npm ci`.

The 2026-09-04 reliability pass updated compatible lockfile resolutions without changing runtime dependency ranges. Re-run `npm audit` for current advisory status rather than treating a historical clean result as permanent.

SGLang, its Python/CUDA environment, and MiniMax H3 weights are optional machine-level dependencies for the Local MiniMax H3 provider. They are intentionally not npm dependencies; setup and shared-path mapping are documented in `minimaxH3-local.md`.

Pricing catalog parsing uses `marked` for official Markdown token tables and `parse5` for inert HTML table parsing. Provider page scripts and formulas are never evaluated.

PDF script import uses pinned pdfjs-dist 6.4.299 and its canvas dependency; Node.js 22.13+ is required for that feature. Other app requirements remain as listed.
