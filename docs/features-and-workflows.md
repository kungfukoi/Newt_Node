# Features and workflows

Audited 2026-10-15 against checkout 4.5.0-beta.0. This describes the local implementation; it does not certify current vendor availability, prices, generation quality, or every provider/model combination. See the [audit record](documentation-audit-2026-10-15.md) for evidence and checks.

## Start here

Launch with the normal Windows/macOS launcher for a supervised production session. Use Settings to select active credentials, provider routes, enabled models and User Preferences. The development alternative is `npm run dev`; see [development](development.md). Each workspace/window keeps its own draft; the installation shares a backend, credentials, history and provider work limits.

Create a graph with typed ports, connect sources, then run the producer or a dependency-aware selection/Run All. Producer nodes own generation and results; Preview is a viewer. A displayed option may still require an enabled model, supported provider, active key, external service, and valid references. Failure never authorizes a new paid submission or automatic provider switch.

## Node catalog

The table follows `src/nodeRegistry.js` order. Legacy load-only nodes remain valid in saved workflows but do not appear as new palette choices. Image Selection is a generated Image node/result with embedded selection data, not an additional registered node type.

| Node | Internal type | Availability | Role |
| --- | --- | --- | --- |
| Text | `plainText` | Current palette | Author prompt text without a model call. |
| Text Model | `text` | Legacy load-only | Legacy AI text processing; use Text Agent for new work. |
| Text Agent | `textAgent` | Current palette | Conversational assistance with persistent messages and the selected Text Agent model. |
| Image Model | `imageModel` | Current palette | Generate reference-aware images; Style, Camera, Mood Board, Character and Director can guide them. |
| Video Model | `videoModel` | Current palette | Generate video, use supported reference routes, and recover durable Seedance jobs. |
| Audio Model | `audioModel` | Current palette | ElevenLabs TTS, dialogue/character voices, speech conversion, effects and music. |
| Preview | `preview` | Current palette | Inspect connected results; arrange mixed media in Layout and open/edit full-resolution images. |
| Explore | `explore` | Current palette | Develop art directions, resolve looks, favorite/refine results and resume unfinished queues. |
| Auto Aspect | `autoAspect` | Legacy load-only | Legacy standalone reframing; use Utility Image / Auto Aspect. |
| Coverage | `coverage` | Legacy load-only | Legacy standalone nine-angle generation; use Utility Image / Coverage. |
| Style | `style` | Current palette | Combine a written Style treatment with optional Grade/palette instructions. |
| Mood Board | `transfer` | Current palette | Build and lock a visual-reference collage. |
| Character | `character` | Current palette | Create/select identity and wardrobe sheets plus voice references; lock/activate for visual outputs. |
| Camera | `camera` | Current palette | Provide camera/framing/lens instructions to compatible consumers. |
| Composer | `composer` | Current palette | Block scenes, bind Characters and create guide frames; includes Frame It mode. |
| Frame It | `frameIt` | Legacy load-only | Legacy standalone figure-framing node; new work uses Composer modes. |
| Director | `skillDirector` | Current palette | Build staged scene packages, camera direction and shot lists; use per-scene Approach and audio policy. |
| Edit | `edit` | Current palette | Apply local image/video transforms, crop, timing, color, effects, text and supported inpainting workflows. |
| MoGraph | `mograph` | Current palette | Animate portraits or still images with Face Director and Warp Director, or remap video time with TimeSlice. |
| Timeline | `assembly` | Current palette | Assemble media-bin assets into multitrack video/audio with local FFmpeg rendering. |
| Storyboard | `storyboard` | Current palette | Plan and generate panels; revise, protect, restore versions, review and export. |
| Image | `image` | Current palette | Load image media and expose it downstream. |
| Video | `video` | Current palette | Load video media and expose it downstream. |
| Audio | `audio` | Current palette | Load audio media and expose it downstream. |
| 3D | `model3d` | Current palette | Generate Hunyuan/Rodin GLB assets from supported references or inspect loaded 3D media. |
| Output | `output` | Current palette | Choose explicit save targets and supported export/transcode formats. |
| Utility | `utility` | Current palette | Choose image/video tools; execution may be local, hosted, or external ComfyUI. |

## Workflow recipes

### Import a workflow into the current project

Choose **File → Import as Canvases…** and select a NewtNode workflow JSON. Each source canvas gets a separate tab named for the workflow and canvas. Older single-canvas workflows open in one new tab. Switch back to any existing tab to continue editing it. Save the current project to keep the imported tabs.

### MoGraph Warp Director

Choose **Warp Director**, connect an image and open the editor. Click to place a point or choose a layout first. **Rows** adds concentric rings and **Columns** sets the number of points per ring. **Radius** sets the first ring’s distance, **Spacing** separates rings and **Arc** goes from a single ray at 0° to a full circle at 360°. Drag the center to place the cloud. These edits change its rest shape.

Scrub the timeline and Shift-drag the center to key the whole cloud, or drag a dot to key just that point. Motion sliders add keys automatically. Drag diamonds to retime keys. **Row delay** offsets successive rings in frames, so dragging a delayed point edits the earlier key driving it. Try **Ripple** with **Pulse**. Motion presets replace the selected cloud’s keys. **Save cloud preset** keeps a reusable copy with this node. Audio drivers can shape motion independently of **Listen** and the single **Output audio** track.

**Draw region** restricts deformation to a fixed outline on the still. An optional grayscale **Warp mask** multiplies that selection. White allows full movement and black holds pixels still. **Edit** shows handles. **Overlay** previews the clean warped image. Apply to node, then use **Image overlay** for the local animated MP4, **Control map** for point positions or **3D rig** for the displaced mesh. The paid **LTX 2.3 Quality · fal** option uses the original image and clean warped clip as references. The generated result may differ from the exact local deformation.

### MoGraph TimeSlice

In the TimeSlice editor, click **Randomize slices** to audition a different slice count, angle and spacing in the live preview. Dual also shuffles the A/B pattern. Click again for another layout or **Apply** to keep it.

Choose **TimeSlice** in MoGraph’s **Tool** dropdown, connect a clip to **Video A**, and click **Open TimeSlice**. The preview loops as you adjust the controls. Pause or scrub to inspect a frame. The editor prepares smaller preview frames once per source; long clips use sampled frames. **Apply** saves your settings to the node, and **Run** renders at source resolution. **Cascade** offsets adjacent bands in time, **Wave** moves a ripple through the clip, and **Dual** interleaves bands from A and B. Dual uses the shorter clip’s frame count and fits B to A’s dimensions. For a horizontal slit-scan, start with Cascade, 20 slices, 90°, and a one-frame offset.

Under **Slice settings**, adjust spacing, soften the boundaries with **Edge blend**, or set a seed for repeatable random spacing. Cascade and Dual can animate the slice count, angle and offsets. **Loop** wraps time, **Ping pong** reverses it at the ends, and **Trim** shortens the result. A white mask applies the effect, black preserves Video A, and gray blends the two. A still or moving mask can drive the effect.

**Sliced video** keeps Video A’s audio and frame rate. Choose **Slice edges** for a boundary matte or **Mask** for the applied matte. Each run adds an MP4 to MoGraph’s results and the selected result feeds **Video** downstream. The renderer uses local CPU, FFmpeg and temporary disk space proportional to the decoded clip sizes. [SYSTMS TimeSlice reference](https://github.com/systms-ai/TimeSlice-Nodes)

### MoGraph and Face Director

**Eyebrow Wave** animates only the brows. At the default **Vertical offset** of 0%, the downward sweep leaves room above each upper eyelid. Positive values lower the entire wave and can carry it below the eyes. Negative values raise it. The percentage is relative to the distance between the eyes. Eye keys and audio assignments still control intentional blinks. Preview the wave in **Control** before a paid render. Each Motion FX layer has a numbered timeline row with its template name. Click its clip to edit the layer.

Face Director automatically saves an eye-corrected copy with its original audio after fal for **Keep open** or an eyebrow wave with an open-eye hold. The original and corrected versions appear in Results. The local pass tracks the eye corners and blends open eyes from the same clip over closing lids. It needs a clear open-eyed frame and a visible face throughout. Large turns, obstructions and changes in gaze can show seams. If tracking fails, the original fal clip remains available. No additional provider call is needed.

In **Eyes → Blinking**, **Keys first** gives eye keyframes and blink audio assignments priority over template blinks. **Keep open** suppresses all blinks in the guide without deleting keys or audio assignments. **Allow FX** lets templates such as **Strong Wink** add blinks. The automatic fal prompt follows these settings, though generated video may vary.

Connect several Audio nodes to the same MoGraph audio input. The card shows the track count and Face Director lists each source by name in Audio routing, Listen, Motion FX and Curve Shaper. Use **+** on the last audio input row to add a socket, or **−** to remove an unused one. Use stems that start at the same time. Assignments follow their source on that input when wires change order.

Open **Audio routing** in Face Director, pick a track and a control, and click **Assign**. For example, route kick to Nod, snare to Lift L and bass to Turn. A track can drive several controls. Each control accepts one live assignment. Change strength or click Curve to shape the response, offset its timing or add it to existing keys. Replacement preserves the original keys underneath. Mute or remove the assignment to see the keyed performance again. For independent right brow control, set brow symmetry to Independent.

Motion FX layers can each use their own audio source for strength or phase. Choose **Output audio** on MoGraph or in Face Director to include a single soundtrack. Silent is the default. Selecting the mix also cues it for monitoring. **Listen** can then audition a stem or mute playback without changing the output. Apply to node saves both choices. Other stems only drive animation. To add or replace the audio on an existing result, select that video on MoGraph and click **Save copy with audio · Local**. This saves a new MP4 without a provider call. Sound starts at frame zero, is trimmed or padded with silence to match the video, and stays local even for fal results. Reconnect or mute missing drivers before Run.


1. Connect an Image to Portrait or enable the fictional sample. For 3D head turns, connect a matching grayscale Depth image, such as Utility's depth output. Match the portrait crop. White means near unless you enable Invert. Without a map the editor uses the face mesh. Depth changes geometry during rotation. The underlying portrait stays still in Overlay.
2. Open Face Director. Key Turn, Nod and Tilt, drag brow handles in Brows, capture expressions or layer any of the 12 Motion FX templates. Face tracking defaults to CPU with an optional GPU delegate.
3. Curve Shaper accepts Beat, Sine, connected Audio amplitude or normalized existing keys. Choose Scale, Invert, Drop pulse, Bipolar alternate, Bipolar swing, Bipolar centered or Bipolar random. Apply as keys samples the entire target group at 24 fps. Use Undo before trying another curve.
4. Apply to node saves the take in the graph. Run exports Control map, Portrait overlay or 3D rig locally. LTX 2.3 Quality sends the portrait, a still clip, the guide and prompt to fal on Run with no extra prompt for approval. Run shows the estimate for the chosen dimensions and frame count. A price increase before submission stops the render. Check fal history before repeating an interrupted paid request.
5. Choose a result on the card to feed Video downstream or review the clips under Results in Face Director. Choose **4K**, **1080p**, **720p**, **480p**, or **640 px** and select an aspect ratio in Face Director’s **Output frame** section or the MoGraph card’s Settings. The preview and MP4 fit the complete portrait inside that frame. 640 px is the default and sets the long edge. The other presets set the short edge (2160 pixels for 4K). The default square frame is 640 × 640. Output runs at 24 fps with 73, 121, 169 or 241 frames. The guide describes motion. Generated footage may differ.


### Generate a still

Text → Image Model → Preview; optionally connect Image Prompt, Style, Camera, Mood Board, Character or a built Director. Check the expanded reference count and selected model/provider before Run. Director Still uses one drawable shot. A selected Character sheet remains the identity reference; a Mood Board is treatment guidance rather than a replacement scene. Save results through Output when a particular location or format is needed.

### Scout a location or cover a subject

Image → Utility (Image / Coverage) → Preview / Layout. Subject offers Standard, Dynamic or Insane nine-shot methods. Location offers Interior/Exterior plus Stay near reference or Explore unseen space, with nine cinematic scouting views. Style, Mood Board and Character are optional Utility Coverage inputs and affect every shot. Location excludes people unless Characters are connected. A single image cannot prove unseen geometry. See [Coverage steps](creative-workflows.md#coverage-and-location-scouting).

### Develop looks

Brief and optional references → Explore → favorite/refine selected directions. Explore can plan up to 25 directions; resolved style/grade choices remain fixed through resume/refinement. Check [Explore](explore-node.md) for task, reference influence and queue behavior. Generative reference influence is not an exact pixel lock.

### Direct a scene and storyboard it

Connect available Character, Location, Props, Mood Board and optional music/video references to Director. Lock Setup, Style, Camera, Scene Overview and Shot List in order, then Build and connect the package to Image Model, supported Video Model, or Storyboard. Earlier edits invalidate dependent stages. Reference-video Extend, Camera and Reference modes serve different purposes; do not combine them implicitly. Storyboard supports independent planning, panel protection/versions, Generate Missing and explicit revisions. QC can report Unreviewed and does not certify a panel when review is unavailable.

Current Director approaches: Cinematic, Vintage, Camcorder, Animation, Stop-Motion, Commercial, Photography, Music Video, Montage. Approach governs planning and execution as well as appearance. Style is a written treatment/grade preset; Found Footage is available there. Camcorder Approach directs first-person VHS horror with the operator's flashlight and spatially motivated whip-pan reveals. Still remains one static instant; audio follows the chosen policy.

### Generate exact dialogue for video

Character voices or manual speaker rows → Audio Model (Dialogue and character voices) → listen to the completed track → Video Model Reference Audio. Select Exact dialogue audio on supported Seedance/MiniMax H3 routes and enable audio. Use Reference Images, not Start/End Frames. One completed Audio Model/Audio source supplies exact speech; longer recordings use a managed first-15-second copy without changing the original. Voice samples (model dialogue) is a separate mode in which the model creates the speech. The removed inline Video dialogue editor/Prepare button is not the new-workflow path. See [dialogue details](creative-workflows.md#dialogue-and-character-voices).

### Work with drafts and long video jobs

Seedance 2.5 Draft generates a 480p preview. Choose Finish at 1080p or 4K on Krea and Atlas Cloud, or Finish at 1080p on Fal, within seven days using the original provider key. With Draft off, Krea, Atlas Cloud and Fal support direct 4K generation. Seedance Edit Existing Video accepts one managed 4–30 second source on these providers. Durable tracking recovers accepted jobs after reload/restart; investigate uncertain acceptance rather than resubmitting. See [recovery](remote-video-recovery.md).

In **Finish multiple drafts**, draft names turn yellow when starred in a connected Preview. The list highlights the current take and the drafts checked for finishing. Drag the lower-right handle to change the list height.

When Text Agent supplies a Video Model's prompt, select a take in the Video Model or its connected Preview before sending feedback in the agent. The agent uses that selected take and its saved generation prompt when available.

### Arrange and edit results

Preview Layout supports before/after tile insertion, full-resolution copies dragged to canvas, numbered image tiles, and a mixed image/video gallery opened by double-click. Left/Right follows current Layout order and wraps. Layout Export copies images and original video files in Layout order into a new folder under the chosen destination. Video-only Selects collections are supported; clips retain their format without rendering or transcoding.

The enlarged image editor provides object selection, boxes, drawing, contextual editing, and comparison. Under **Object Selection**, choose **Nano Banana 3** or **SAM 3.1**. **Segmentation model** controls clicks, prompts, and Boxes. **Full-image scan model** offers SAM 2 and Nano Banana 3, with SAM 2 selected by default. Opening Object Selection alone does not scan. Done saves local drafts by source content identity, including masks, boxes and drawing/prompt state; reopening can reuse them without a scan. Save selections and boxes creates an annotated PNG/Image Selection with portable metadata. Local draft/scan caches do not travel with packages. Boxes are model-guided scene edits; Keep regions provide the explicit pixel-preservation constraint. See [creative workflows](creative-workflows.md).

Choose **Nano Banana 3** as the segmentation model to use your selected Image Model provider for scans, click and prompt selection, and Boxes object selection. Boxes reuse a matching Nano Banana 3 scan mask when available. The Image Editor model independently controls **Separate layers** and edits. Use **Reselect object** to request a new targeted mask, and edit the box description to guide it.

Choose **Seedream 5.5** in Image Edit to use the existing Krea route with transparent PNGs, 1K or 2K, aspect ratio, and reference images. **Separate layers** shows the outputs returned by Atlas, including its base image. Atlas receives the prompt as entered, or uses its default behavior when the prompt is blank. Set a maximum of 1 to 99 layers, along with resolution and text recognition. Optionally describe what to separate. The editor translates returned Chinese names using the browser's built-in translator when available and uses numbered names if translation is unavailable. Image Edit keeps one stack per source. Separate the source again to add cutouts, or use **Separate Selected Layer** in the stack header to replace it with its parts in the same stack. Select a layer to target the shared tools while the canvas continues showing every layer whose eye is on. The editor opens with the base layer ready for drawing. Choose **Move** on the left toolbar to transform layers. With **Move** active, drag inside the transform box to move the selected layer, drag a corner to scale it, or use the round handle to rotate it. Copy a box or object selection with **Add to New Layer** or **Add to Existing Layer**. Double-click a layer name to rename it. **Apply to Layer** updates opaque pixels and keeps the layer’s existing alpha and position. Use the undo and redo buttons beside **Layer stack** to reverse or restore changes during the current editor session. Shift-click selects a range of visible rows. Ctrl-click or Command-click toggles individual layers. The active layer remains the target for image-editing tools. Use the trash button beside **Layer stack** to remove the selected layers in one undoable step. The stack keeps at least one layer. Drag a layer above or below another layer to reorder it. Create a folder and drag layers onto it to group them. Folders can collapse in the list. Use the folder eye to hide or show its contents while keeping individual layer visibility. PSD exports preserve both folder and layer visibility. Use the position, scale, rotation, and opacity sliders to adjust the selected layer. **Done** applies edits and saves the editable layer stack in the current browser. **X** closes the editor and discards edits from the current session. PSD export renders transforms into each layer's pixels. **Export PSD** in the Image Edit toolbar downloads the current stack as editable raster layers, including hidden layers. **Save composite as Image** adds a flattened PNG to the canvas. **Add Layers to Canvas** imports the original outputs as individual Image nodes. [Atlas Seedream 5.5 layer API](https://www.atlascloud.ai/models/bytedance/seedream-v5.5/layer-decomposition)

### Assemble, composite and deliver

Video/image/audio sources → Timeline bin → tracks → edit and preview → local FFmpeg render. Drag the Timeline node’s bottom-right handle to widen it as far as needed. Each connected video input contributes one bin entry for its current output. Replacing the source video updates that entry and the clips that use it. Successive video drops append independent snapshots. Drag the media bin’s right edge to resize it; the width is saved with the timeline. Marquee-select clips and drag any selected clip to move the selection together in time or across compatible tracks. Click **S** beside a Timeline track to solo it in Preview and Extract Frame. Click it again to return to the regular track mix. Timeline owns transport/playhead and can feed Preview. Extract Frame saves the composition at the current playhead as a full-resolution PNG at the top of its media bin, independently of In/Out render markers. Drag a bin item onto the canvas to create a media node, or onto a compatible Timeline track to create a clip. Use Utility Composite Video for an ordered 2–32 layer stack with blend, opacity and optional masks; its live thumbnail is an approximation, while Run renders the result. Use Output for PNG/JPEG stills or H.264 MP4/ProRes 422 HQ MOV video. A 10-bit ProRes transcode does not restore missing source precision or create HDR.

### Save and reuse

File Save/Save As creates portable workflow packages with inputs, outputs and dependencies. Dirty packaged workflows also maintain rotating autosaves without replacing the main saved JSON. Save As creates a new package identity. Newt Presets stores reusable selected graph fragments with fresh IDs on insertion; deletion removes the preset library entry while retaining dependencies still referenced by workflows. See [Newt Presets](newt-presets.md).

The project output rail has a permanent project catalog independent of the bounded recent-history cache and deleted source nodes. Stats Local uses retained history plus the installation's durable ledger, not complete lifetime/cross-machine spending. Global reflects provider-reported billing support and key permissions, with its own date boundaries. Unknown cost remains unpriced. See [Stats](stats-analytics.md).

## Providers and models

Image catalog: Z-Image, Seedream 5.0 Pro, Seedream 5.5, Nano Banana 2, Nano Banana Pro, OpenAI Image 2.6 Flare, OpenAI Image 2.6 Sunburst, OpenAI Image 2, Ideogram 4.5, Flux 3, Nano Banana 3, Nano Banana 2.1, REVE 2.1, Krea 2 Large.

Video catalog: Seedance 2.0, Seedance 2.5, MiniMax H3, Kling O3 Pro, Kling O3 4K, Gemini Omni Flash, Wan 2.7 Reference-to-Video, Creatify Aurora.

Provider support below is the configured source contract from `src/modelProviderRouting.js`, not a live vendor promise. Tools may expose a narrower model subset; enabled preferences and credential validation apply. With the Google image preference, Nano Banana Pro and Nano Banana 3 use Google. Other supported image models route directly to Fal. A failed request stays on its original provider. The separate image-editor model preference can have narrower routes than general image generation.

| Route | Provider | Configured model support |
| --- | --- | --- |
| Image Generation | fal | Z-Image, Seedream 5.0 Pro, Nano Banana 2, Nano Banana Pro, OpenAI Image 2.6 Flare, OpenAI Image 2.6 Sunburst, OpenAI Image 2, Ideogram 4.5, Flux 3, Nano Banana 3, Nano Banana 2.1, REVE 2.1, Krea 2 Large |
| Image Generation | google | Nano Banana Pro, Nano Banana 3 |
| Image Generation | krea | Z-Image, Seedream 5.0 Pro, Seedream 5.5, Nano Banana 2, Nano Banana 2.1, Nano Banana 3, Nano Banana Pro, OpenAI Image 2.6 Flare, OpenAI Image 2.6 Sunburst, OpenAI Image 2, Krea 2 Large |
| Image Generation | atlas | OpenAI Image 2.6 Flare, OpenAI Image 2.6 Sunburst, OpenAI Image 2, Nano Banana 2, Nano Banana Pro, REVE 2.1 |
| Seedance | fal | Seedance 2.0, Seedance 2.5 |
| Seedance | krea | Seedance 2.0, Seedance 2.5 |
| Seedance | atlas | Seedance 2.0, Seedance 2.5 |
| Video Model (persisted `veo`) | fal | Gemini Omni Flash, Kling O3 Pro, Kling O3 4K, Wan 2.7 Reference-to-Video, Creatify Aurora |
| Video Model (persisted `veo`) | google | Gemini Omni Flash |
| Video Model (persisted `veo`) | krea | Gemini Omni Flash, Kling O3 Pro, Kling O3 4K |
| MiniMax H3 | fal | MiniMax H3 |
| MiniMax H3 | krea | MiniMax H3 |
| MiniMax H3 | atlas | MiniMax H3 |
| MiniMax H3 | local | MiniMax H3 (576P) |
| Text | fal | GPT-5.6 Terra, GPT-6.2 Astra, GPT-6 Astra, GPT-5.6 Sol |
| Text | atlas | GPT-5.6 Luna, GPT-6.2 Astra, GPT-6 Astra, GPT-5.6 Sol |
| Text | krea | GPT-5.6 Luna, GPT-6.2 Astra, GPT-6 Astra, GPT-5.6 Sol |
| Text | openai | GPT-5.6 Luna, GPT-6.2 Astra, GPT-6 Astra, GPT-5.6 Sol |

Nano Banana 2.1 has distinct Fal/Krea payloads, aspect ratios and estimates; Krea supports up to 14 references and excludes 8:1, while the integrated Fal schema does not specify a reference-count ceiling. Atlas 2.1 remains unsupported. Fal's integration-only availability note is dated 2026-10-06, not rechecked by this audit. Pricing is request/provider-specific and should come from the app's current estimates and recorded History rather than a static guide.

Audio Model uses ElevenLabs: Text to Speech (including Eleven v4), Dialogue and character voices, Speech to Speech, Sound Effects and Music. Configure ElevenLabs credentials separately from generic text-model routing. 3D offers Hunyuan 3D 3.1 Pro via Fal/Krea and Rodin 2.5 via Fal.

## Utility inventory and prerequisites

Image options in the current catalog: Auto Aspect, Coverage, Color ID to Matte, Image to Color ID, Qwen Camera Edit, Grab Still Frame, DWPose, Depth Anything, Topaz Image Upscale, Patina, BiRefNet Image, SAM 3.1 Image.

Video options in the current catalog: Extract Frame, Color ID to Matte, Composite Video, DWPose Video, Depth Anything Video, WanBlend, WanWarp, WanSegment, Wan VACE Mask-to-Video, Wan VACE 14B Inpainting, Wan 2.2 A14B LoRA Text-to-Video, Wan 2.2 A14B LoRA Image-to-Video, Wan 2.2 VACE Fun A14B Depth, Wan 2.2 VACE Fun A14B Pose, Wan 2.2 VACE Fun A14B Inpainting, SAM 3.1 Video, VOID Video Inpainting, BiRefNet Video, RIFE Video, Bytedance Video Upscaler, Flux Video Upscale, Topaz SDR to HDR, Topaz Video Upscale.

SAM 3.1 routes serve the Utility segmentation models and the image editor’s point/prompt selection when SAM 3.1 is selected. The separate Image Model and Video Model segmentation choices remain feature-gated. The SAM 2 automatic object scan uses its existing route. VOID’s built-in prompt-to-mask step is managed by Fal and has no SAM version selector. Retired/legacy names such as Wan Fun Control are compatibility paths, not new callable choices.

| Execution | Examples | Prerequisites |
| --- | --- | --- |
| Local media | Grab Still Frame, Extract Frame, Color ID to Matte, Composite Video, Edit, Timeline, Output transcode | Bundled FFmpeg/FFprobe and readable managed media; no paid inference for these operations |
| Hosted tools | Coverage, Auto Aspect, Image to Color ID, Qwen Camera Edit, DWPose/Depth, BiRefNet, Patina, hosted Wan/VACE, RIFE/upscalers | Supported provider/key, required source media, and model-specific limits; generation can be paid |
| External ComfyUI | WanBlend, WanWarp; WanSegment defines segment configuration | Reachable ComfyUI, required custom nodes/weights/templates and valid local mappings; see [manifest](comfyWan-requirements.yaml) |
| Optional local model service | MiniMax H3 Local | Separate SGLang/Python/CUDA environment, weights and media mapping; see [setup](minimaxH3-local.md) |

Newt's npm dependency preflight does not install ComfyUI models or SGLang weights.

With Fal selected in Settings for Utility Video, connect a video and choose one of these LTX-2.5 models.

- **Alpha Gen** returns a grayscale MP4 matte and a ProRes 4444 MOV cutout with straight alpha. Use the result arrows to select which video goes downstream. [Fal Alpha Gen](https://fal.ai/models/lightricks/ltx-2.5/alpha-gen)
- **Reframe** expands the scene to a new aspect ratio at 720p or 1080p. Choose it as a Utility Video model or under **Video Outpaint → Outpaint model**. Connect the source and click **Edit placement** to play or scrub the clip, set output size and safety checker, and choose an anchor or **Custom placement**. Drag the source or set its left, top and width as percentages of the output. The source keeps its proportions and stays inside the frame at up to 2× its original size. Stripes mark the area to fill. Click **Apply placement** to save the settings for the next Fal run. [Fal Reframe](https://fal.ai/models/lightricks/ltx-2.5/reframe)
- **Upscale** takes H.264 or HEVC video and offers 1080p, 4K and 8K. Fal's maximum input frame count depends on the output resolution. [Fal Upscale](https://fal.ai/models/lightricks/ltx-2.5/upscale)
- **SDR to HDR** processes the connected clip in batches of up to 65 frames. A single run assembles one full-length video with source audio and one downloadable ZIP of sequential 16-bit half-float OpenEXR frames in the selected color space. Progress shows the current batch. [Fal SDR to HDR](https://fal.ai/models/lightricks/ltx-2.5/hdr)

## Stops, errors and limits

The global red X stops active canvas waits and queued work, preserves completed results, and dismisses durable video tracking. It does not promise cancellation/refunds from a provider; accepted remote/local work may finish. Unsupported provider/model pairs, missing keys, invalid media and over-limit references must fail explicitly. Inspect History and recovery state before repeating a paid request.

Documentation describes implemented behavior. Mocked browser checks verify controls/contracts, not output quality; a passing local Windows check is not native macOS, GPU/ComfyUI, external service, or paid-provider validation.

## Reviewing takes, voice casting and local layer edits

- In Text Agent, select a downstream Image Model take in **Review take**, enter the change and send. The first revision uses the prompt saved with that image. Further messages revise the response. Run the image node when you want another render.
- In Audio Model, select **Dialogue** and wire Text nodes into **Text lines** in speaking order. Name each Text node for its speaker. Repeated names reuse the same voice. The speaker selector can override the ElevenLabs catalog match. Ambiguous names need an explicit voice. With no Text wires, use the existing dialogue editor.
- In Image Edit, the layer thumbnail selects pixels and the adjacent mask thumbnail selects visibility. **Add layer mask** starts white or uses the active selection. Paint on the main canvas with black to hide or white to reveal. The shape tool can fill a mask with an ellipse or rectangle. The layer stack’s **Add layer** icon creates a transparent layer above the selected row. PSD export retains the editable mask and layer pixels.
- Double-click an image to open the Image Editor. Its left toolbar includes crop, horizontal and vertical flip, 90° clockwise rotation, text overlay, brush inpaint, brightness, contrast, saturation and RGB curves. Inpaint keeps its brush size and prompt in the top toolbar. Color Adjustments and Text Overlay open **Tool Properties** directly below **Layer properties** in Details. RGB curves appear above the tonal sliders. These tools preserve the canvas view. The yellow **Crop Image** button applies a crop. Apply changes the selected layer. Done saves the result to the canvas.
- The left toolbar owns **Move** and **Clone Stamp**. Move drags the selected layer or layers. For a drawing, drag the mark itself. For a selected object, Move lifts it onto its own layer and leaves a transparent opening in the source. Clone Stamp samples the selected layer with a click or Alt/Option-click. Enable **Aligned sample** to keep the offset across strokes. Right-click the shape tool or use its arrow to choose Rectangle, Circle or Arrow.
- Layer properties includes seven blend modes from Normal through Multiply, Screen and Soft Light. The live canvas, flattened composite and PSD use the selected blend. Drawing controls sit above the canvas. Layer stack appears above Generation and Layer properties and Output settings sit at the bottom. Original, Compare and Edit are in the bottom bar.
- Storyboard planning recognizes a locked hand-only insert followed by a documented withdrawal. It corrects stale visibility metadata for the withdrawn hand while preserving the authored framing and action.
