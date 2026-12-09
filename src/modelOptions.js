import { openAiImage26Models, isOpenAiImage26Model, normalizeOpenAiImage26Model } from "./openAiImageModels.js";
import {
  seedance25AspectRatioOptions,
  seedance25DurationOptions,
  seedance25ModelName,
  seedance25ResolutionOptions
} from "./seedance25.js";
import { topazSdrToHdrOutputFormatOptions } from "./topazSdrToHdr.js";
import { ltxVfxModelNames, ltxVfxModels } from "./ltxVfx.js";
import {
  fluxVideoUpscaleCreativityOptions,
  fluxVideoUpscaleSafetyToleranceOptions
} from "./fluxVideoUpscale.js";
import { happyWanModelName } from "./happyWan.js";
import { magi2ModelName } from "./magi2.js";
import { minimaxH3ModelName } from "./minimaxH3.js";

export { reve21AspectRatios, reve21ResolutionOptions } from "./reve21.js";
export {
  seedance25AspectRatioOptions,
  seedance25DurationOptions,
  seedance25ResolutionOptions
};

export const characterTraitOptions = ["serious", "pleasant", "happy", "angry", "sad", "silly", "confident", "content", "excited", "passionate", "fanatic", "anxious", "scared", "arrogant", "stubborn", "curious"];
export const batchOptions = ["1", "2", "3", "4"];
export const imageBatchOptions = Array.from({ length: 9 }, (_value, index) => String(index + 1));
export const imageModelAutoAspectRatio = "Auto";
export const imageModelNames = {
  zImage: "Z-Image",
  seedream5Pro: "Seedream 5.0 Pro",
  seedream55: "Seedream 5.5",
  nanoBanana2: "Nano Banana 2",
  nanoBananaPro: "Nano Banana Pro",
  openAiImage2: openAiImage26Models.flare,
  openAiImage26Flare: openAiImage26Models.flare,
  openAiImage26Sunburst: openAiImage26Models.sunburst,
  legacyOpenAiImage2: "OpenAI Image 2",
  ideogram45: "Ideogram 4.5",
  flux3: "Flux 3",
  nanoBanana3: "Nano Banana 3",
  nanoBanana21: "Nano Banana 2.1",
  reve21: "REVE 2.1",
  krea2Large: "Krea 2 Large"
};
export const legacyOpenAiImage2ModelName = imageModelNames.legacyOpenAiImage2;
export const legacyGptImage26ModelName = "GPT Image 2.6";

export const isGptImage26Model = isOpenAiImage26Model;

export function isLegacyOpenAiImage2Model(value) {
  return String(value || "").trim().toLowerCase() === legacyOpenAiImage2ModelName.toLowerCase();
}

export function normalizeGptImage26Model(value, fallback = "", variant = "flare") {
  return isLegacyOpenAiImage2Model(value) ? imageModelNames.openAiImage2 : normalizeOpenAiImage26Model(value, variant) || fallback;
}
export const imageModelOptions = [
  imageModelNames.zImage,
  imageModelNames.seedream5Pro,
  imageModelNames.seedream55,
  imageModelNames.nanoBanana2,
  imageModelNames.nanoBananaPro,
  imageModelNames.openAiImage2,
  imageModelNames.openAiImage26Sunburst,
  imageModelNames.legacyOpenAiImage2,
  imageModelNames.ideogram45,
  imageModelNames.flux3,
  imageModelNames.nanoBanana3,
  imageModelNames.nanoBanana21,
  imageModelNames.reve21,
  imageModelNames.krea2Large
];
export const storyboardImageDefaultModel = imageModelNames.openAiImage26Flare;
export const storyboardImageModelOptions = [storyboardImageDefaultModel, imageModelNames.openAiImage26Sunburst, imageModelNames.legacyOpenAiImage2, imageModelNames.seedream5Pro, imageModelNames.flux3, imageModelNames.nanoBanana21, imageModelNames.nanoBanana3];
export const nanoImageAspectRatios = ["21:9", "16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "4:5", "5:4"];
export const openAiImageAspectRatios = nanoImageAspectRatios;
export const krea2AspectRatios = ["16:9", "1:1", "4:3", "3:2", "2.35:1", "4:5", "2:3", "9:16"];
export const krea2CreativityOptions = ["raw", "low", "medium", "high"];
export const imageResolutionOptions = ["2K", "1K", "4K"];
export const seedream5ResolutionOptions = ["2K", "1K"];
export const seedanceVideoDurationOptions = ["15 seconds", "10 seconds", "5 seconds"];
export const seedanceVideoResolutionOptions = ["720p", "480p", "1080p", "4k"];
export const seedanceVideoAspectRatioOptions = ["16:9 (Landscape)", "21:9", "9:16 (Portrait)", "1:1"];
export const klingO3ProDurationOptions = Array.from({ length: 13 }, (_value, index) => `${index + 3} seconds`);
export const klingO3ProResolutionOptions = ["1080p"];
export const klingO3ProAspectRatioOptions = ["16:9", "9:16", "1:1"];
export const klingO34kDurationOptions = klingO3ProDurationOptions;
export const klingO34kResolutionOptions = ["4K"];
export const klingO34kAspectRatioOptions = klingO3ProAspectRatioOptions;
export const geminiOmniDurationOptions = Array.from({ length: 8 }, (_value, index) => `${index + 3} seconds`);
export const geminiOmniResolutionOptions = ["720p"];
export const geminiOmniAspectRatioOptions = ["16:9", "9:16"];
export const happyHorseDurationOptions = Array.from({ length: 13 }, (_value, index) => `${index + 3} seconds`);
export const voidVideoFrameOptions = [69, 77, 85, 93, 101, 109, 117, 125, 133, 141, 149, 157, 165, 173, 181, 189, 197];

export const stylePresetPrompts = {
  None: "",
  "Cinematic Indie":
    "High-end cinematic still frame from an indie film, shot on 35mm film, soft prime lens, high dynamic range. High quality refurbished vintage lens. Any captured motion within the composition needs to have realistic motion blur based off of a 24fps film. Must have dynamic framing, atmospheric cinematography, subtle halation. Realistic low contrast and muted color grade. Shallow depth of field, gentle lens bloom, heavy 35mm film grain, realistic lens edge distortions, atmospheric haze, imperfect real-camera texture, high production value, classic film look.",
  "Cinematic Standard":
    "High-end cinematic still frame, shot on ARRI Alexa 35, high quality prime lens, high dynamic range, shallow depth of field, atmospheric cinematography, subtle halation, gentle lens bloom, fine film grain, realistic lens softness, slight atmospheric haze, imperfect real-camera texture, high production value, feature film look.",
  "Cinematic Commercial":
    "Polished commercial image, premium advertising style, shot on ARRI Alexa, high quality prime lens, high dynamic range clean composition, bright refined lighting, shallow depth of field, elevated brand look, modern campaign aesthetic, crisp details, visually appealing.",
  "Vintage 8mm":
    "Cinematic still frame from a vintage film, shot on 8mm film, soft lens. Slightly refurbished film. Any captured motion within the composition needs to have realistic motion blur based off of a hand cranked film camera. Must have dynamic framing, atmospheric cinematography, and halation. Realistic low contrast and muted color grade. Shallow depth of field, Lens bloom, heavy 8mm film grain. Realistic lens edge distortions, blurs, and vignetting. Atmospheric haze, imperfect real-camera texture, classic film look.",
  "UGC Device":
    "UGC, Low-end phone photo, shot on iPhone, standard lens, realistic, imperfect real-phone capture, low production value, social media look, User Generated Content. No graphics. No foreground phone seen.",
  "Found Footage":
    "Raw found-footage frame captured on a consumer camcorder, worn VHS tape, or body-mounted camera. First-person POV, improvised handheld framing, awkward off-center composition, occasional tilted horizon, partially obstructed views, and subjects caught at imperfect moments. Available light only, harsh on-camera light when needed, clipped highlights, crushed shadows, limited dynamic range, inconsistent white balance, autofocus hunting, and uneven exposure. Low-resolution video texture, chroma noise, color bleeding, subtle interlacing, tape dropout, and restrained VHS tracking distortion. Wide-angle lens with mild barrel distortion; body-cam views have a chest-height perspective and stronger edge distortion. Incidental motion blur from walking, sudden turns, and unstable camera movement. Unpolished documentary evidence, mundane physical detail, believable recording imperfections, accidental visual storytelling. No cinematic lighting, polished color grade, artificial film grain, visible camera device, or decorative glitch overlays. No timestamps, recording icons, subtitles, or text unless requested.",
  "Photography Color":
    "High-end digital color photography image, shot on a mirrorless medium-format body, high quality vintage lens, high dynamic range, fine film grain, realistic lens softness, high end print campaign, slight atmospheric haze, imperfect real-camera texture, high production value, high resolution system, polished commercial image, premium advertising style.",
  "Photography B&W":
    "High-end digital black and white photography image, shot on a mirrorless medium-format body, high quality refurbished vintage lens, high contrast, film grain, realistic lens softness, high end print campaign, slight atmospheric haze, imperfect real-camera texture, high production value, high resolution system, polished commercial image, unique style.",
  "Photography Film":
    "High-end color photography image with refurbished vintage lens, shot on real analog camera with real photography film, fine film grain, realistic lens softness, slight atmospheric haze, imperfect real-camera texture, natural and authentic artistic image with unique compositions and style.",
  "Painterly 3D":
    "Cinematic painterly 3D animation with expressive hand-painted textures, graphic 2D accents layered over dimensional animation, sculpted features, slightly exaggerated proportions, visible brushwork, dramatic chiaroscuro lighting, rich jewel tones contrasted with smoky shadows, atmospheric haze, elegant steampunk-fantasy design, emotionally intense, dynamic asymmetrical composition, concept-art finish, sophisticated prestige-animation aesthetic, no text, no watermark.",
  "80s Animation":
    "Hand-drawn 2D animation inspired by 1980s Saturday-morning cartoons, bold black outlines, simplified features, airbrushed cel shading, saturated color palette, painted background, very subtle film grain, very subtle analog VHS softness, retro-futuristic atmosphere, dynamic composition, authentic animation-cel appearance, no text, no watermark.",
  "90s Animation":
    "Hand-drawn 2D animation inspired by 1990s television cartoons, clean varied linework, angular and expressive design, bright flat colors, minimal cel shading, exaggerated action, colorful painted background, playful attitude, crisp animation-frame composition, very subtle broadcast-era texture, no text, no watermark.",
  "Pixel Art":
    "Polished 16-bit pixel art, crisp deliberate pixel clusters, limited color palette, strong readable silhouette, detailed sprite shading, dramatic pixel lighting, retro video-game environment, layered background, authentic 1990s console aesthetic, nearest-neighbor sharpness, no smoothing, no anti-aliasing, no text, no watermark.",
  Storyboard:
    "Minimal hand-drawn digital storyboard frame, clean black ink line drawing, simple shapes, light grayscale blocking only, open white negative space, production-planning clarity, readable silhouettes, clear visual storytelling. A black and white line drawing. No color. No pencil or charcoal sketches. Not a realistic black-and-white photograph, not photorealistic grayscale, no photographic skin texture, no photo lighting, no heavy shading, no dense detail, no 3D render. No text or numbers unless described. No frame borders.",
  Anime:
    "Stylized anime illustration, clean linework, expressive design, cinematic art lighting, vibrant controlled color palette, detailed background art, dynamic framing, polished animated look, emotionally engaging atmosphere.",
  Claymation:
    "Handmade claymation style, stop-motion look, sculpted clay characters, environment, and props, tactile surfaces, visible handmade imperfections, miniature set design, soft lighting, charming handcrafted aesthetic.",
  "2D Animation":
    "Clean 2D animation style, bold graphic shapes, smooth color blocking, expressive poses, simplified forms, clear silhouettes, modern animated design, playful and readable composition.",
  "3D Animation":
    "Stylized 3D animation look, polished modeling, soft global illumination, appealing textures, expressive forms, cinematic framing, animated feature quality, clean rendering, vibrant and dimensional.",
  "Dark as Fuk":
    "Haunting atmospheric style, eerie stillness, very disturbing and unsettling mood, quiet tension, ghostly lighting, muted colors, shadows, liminal spaces, subtle surreal details, lonely composition, restrained horror tone, dreamlike unease, beautiful but disturbing visual atmosphere.",
  "Pop as Fuk":
    "Poppy fun style, bright bold colors, playful composition, energetic, upbeat mood, glossy visual polish, cheerful, vibrant contrast, whimsical details, modern campaign-ready look, colorful and instantly engaging, super poppy music video vibes.",
  "Sexy as Fuk":
    "High-fashion edgy style, natural, anatomy allure, elegant sensuality, bare skin, bare anatomy, minimal, sculptural, flattering dramatic lighting, skin highlights, premium fashion photography, magnetic presence, sophisticated mood, form and shape, soft skin texture, risky high fashion, edgy.",
  "Strange as Fuk":
    "Strange surreal style, offbeat visual logic, unexpected shapes, odd proportions, unusual textures, dreamlike atmosphere, slightly unsettling but playful tone, surreal composition, imaginative art direction, weird in a smart and intentional way, strange morphs, unexpected abstract realism."
};
export const stylePresetNames = Object.keys(stylePresetPrompts);
export const styleNodePresetNames = stylePresetNames.filter(name => name !== "Found Footage");

export function normalizeStylePresetName(value, fallback = "None") {
  const migratedValue = value === "Cinematic" ? "Cinematic Standard" : value;
  return stylePresetNames.includes(migratedValue) ? migratedValue : fallback;
}

export const shotPresetPrompts = {
  None: "",
  CU: "A close up shot.",
  MS: "A medium shot.",
  WS: "A wide shot.",
  ECU: "An extreme close up shot.",
  EWS: "An extreme wide shot."
};
export const lensPresetPrompts = {
  None: "",
  "8mm": "Shot on a very wide fisheye 8mm prime lens.",
  "18mm": "Shot on a wide 18mm prime lens.",
  "35mm": "Shot on a wide 35mm prime lens.",
  "50mm": "Shot on a 50mm prime lens.",
  "85mm": "Shot on a long 85mm prime lens.",
  "120mm": "Shot on a long 120mm prime lens."
};
export const typePresetPrompts = {
  None: "",
  Macro: "Shot on a macro probe lens. Extremely close with very shallow depth of field and extremely detailed textures.",
  "Low Angle": "A low angle shot.",
  "High Angle": "A high angle shot.",
  "Extreme High": "A top view from extremely high angled shot.",
  "Bird's Eye View": "A TRUE BIRD'S EYE VIEW: THE CAMERA POSITIONED DIRECTLY ABOVE THE SUBJECT, POINTING STRAIGHT DOWN, SO WE LOOK directly DOWN ONTO THE TOP OF the subject AND THE FLOOR FILLS MOST OF THE FRAME. THE SUBJECT IS SEEN FROM DIRECTLY OVERHEAD, FORESHORTENED, ON THE GROUND BELOW.",
  "Extreme Low": "A worm's eye view from extremely low angled shot.",
  Portrait: "A portrait shot.",
  Profile: "A profile shot.",
  Selfie: "A selfie taken from a mobile device. We do not see the device, only the person/s taking the selfie picture."
};
export const shotPresetNames = Object.keys(shotPresetPrompts);
export const lensPresetNames = Object.keys(lensPresetPrompts);
export const typePresetNames = Object.keys(typePresetPrompts);

export const qwenCameraDefaults = {
  horizontalAngle: 90,
  verticalAngle: 0,
  zoom: 5,
  additionalPrompt: "",
  loraScale: 1,
  guidanceScale: 4.5,
  numInferenceSteps: 28
};

export const videoModelNames = {
  seedance: "Seedance 2.0",
  seedance25: seedance25ModelName,
  minimaxH3: minimaxH3ModelName,
  happyWan: happyWanModelName,
  magi2: magi2ModelName,
  kling4: "Kling 4.0 Image-to-Video",
  klingO3Pro: "Kling O3 Pro",
  klingO34k: "Kling O3 4K",
  flux3Max: "FLUX 3 Max",
  geminiOmni: "Gemini Omni Flash",
  happyHorse: "Happy Horse",
  wanFunControl: "Wan Fun Control",
  wan27Reference: "Wan 2.7 Reference-to-Video",
  aurora: "Creatify Aurora",
  sam3Video: "SAM 3.1 Video"
};
export const videoModelOptions = [
  videoModelNames.seedance,
  videoModelNames.seedance25,
  videoModelNames.minimaxH3,
  videoModelNames.happyWan,
  videoModelNames.magi2,
  videoModelNames.kling4,
  videoModelNames.klingO3Pro,
  videoModelNames.klingO34k,
  videoModelNames.flux3Max,
  videoModelNames.geminiOmni,
  videoModelNames.wan27Reference,
  videoModelNames.aurora
];
export const videoWorkspaceModelOptions = videoModelOptions.filter((model) => ![videoModelNames.aurora, videoModelNames.flux3Max].includes(model));
export const wan27ReferenceDurationOptions = ["2 seconds", "3 seconds", "4 seconds", "5 seconds", "6 seconds", "7 seconds", "8 seconds", "9 seconds", "10 seconds"];
export const wan27ReferenceResolutionOptions = ["1080p", "720p"];
export const wan27ReferenceAspectRatioOptions = ["16:9", "9:16", "1:1", "4:3", "3:4"];

export const model3DNames = {
  hunyuanPro: "Hunyuan 3D 3.1 Pro",
  rodin25: "Rodin 2.5",
  tripoH35: "Tripo H3.5"
};
export const model3DOptions = [model3DNames.hunyuanPro, model3DNames.rodin25, model3DNames.tripoH35];
export const model3DViewInputs = [
  { id: "frontImageIn", view: "front", label: "Front" },
  { id: "backImageIn", view: "back", label: "Back" },
  { id: "leftImageIn", view: "left", label: "Left" },
  { id: "rightImageIn", view: "right", label: "Right" },
  { id: "topImageIn", view: "top", label: "Top" },
  { id: "bottomImageIn", view: "bottom", label: "Bottom" },
  { id: "leftFrontImageIn", view: "leftFront", label: "Left Front" },
  { id: "rightFrontImageIn", view: "rightFront", label: "Right Front" }
];
export const model3DDescription =
  "Generates a GLB 3D model from connected view images. Front is required; Back, Left, Right, Top, Bottom, Left Front, and Right Front are optional.";

export const utilityImageModelNames = {
  autoAspect: "Auto Aspect",
  coverage: "Coverage",
  colorIdMatte: "Color ID to Matte",
  imageToId: "Image to Color ID",
  qwenCameraEdit: "Qwen Camera Edit",
  stillFrame: "Grab Still Frame",
  dwpose: "DWPose",
  depthAnything: "Depth Anything",
  topazUpscaler: "Topaz Image Upscale",
  patina: "Patina",
  sam3Image: "SAM 3.1 Image",
  birefnetImage: "BiRefNet Image"
};
export const utilityImageModelOptions = [
  utilityImageModelNames.autoAspect,
  utilityImageModelNames.coverage,
  utilityImageModelNames.colorIdMatte,
  utilityImageModelNames.imageToId,
  utilityImageModelNames.qwenCameraEdit,
  utilityImageModelNames.stillFrame,
  utilityImageModelNames.dwpose,
  utilityImageModelNames.depthAnything,
  utilityImageModelNames.topazUpscaler,
  utilityImageModelNames.patina,
  utilityImageModelNames.birefnetImage,
  utilityImageModelNames.sam3Image
];
export const utilityImageToIdPrompt = `Create a professional Cryptomatte-style ID matte / segmentation map from the input image.

Analyze the entire image and separate every distinct object, character, prop, material group, clothing element, foreground object, background object, and environmental region into individual flat-color masks.

CRITICAL REQUIREMENT — GLOBALLY UNIQUE OBJECT COLORS:
Each distinct object instance or independently selectable region must receive its own unique solid RGB color across the ENTIRE image. NEVER reuse an ID color for another object anywhere in the image, even when the objects are far apart, do not touch, look identical, or share a material or category. This is instance segmentation, not category-based coloring. Global color uniqueness is the highest-priority requirement.

Selecting any ID color must isolate exactly one intended object or region and nothing else. If a color selects multiple unrelated objects, the matte is contaminated and the result is invalid. For example, each chair, window, leaf, person, and clothing element needs a separate ID; do not assign all chairs or all windows the same color. Background regions must not reuse any foreground object's color.

Assign a fresh color to every new ID; never cycle through a small repeating palette. Keep all ID colors widely separated in RGB space, including nonadjacent objects, so color-picker tolerance does not select another ID. A barely different RGB value is not sufficient separation. Disconnected visible parts of the SAME object or region may retain that object's ID color; disconnected parts of DIFFERENT objects must never share it.

IMPORTANT EDGE SEPARATION RULES:

* Every object must have its own completely unique solid RGB color.
* Different objects anywhere in the image must NEVER use identical or near-identical colors; maximize hue and value separation across the entire palette.
* Neighboring segmentation regions must maintain crisp separation.
* Prevent color bleeding between objects.
* Preserve ultra-clean object boundaries.
* Prioritize matte extraction usability over artistic appearance.
* Do not merge touching objects into one region unless they are truly the same object.
* Separate tightly packed objects using distinct fill colors without adding gaps, outlines, or altering their silhouettes.
* Ensure thin objects, overlapping objects, and touching surfaces remain independently isolated.
* Preserve internal negative space and holes accurately.
* Complex intersections like hair, fingers, cables, reflections, transparent objects, paint splashes, smoke, cloth folds, and layered surfaces should still produce readable isolated IDs.

STYLE RULES:

* Flat colors only.
* No gradients.
* No shading.
* No lighting.
* No texture.
* No reflections.
* No transparency.
* No glow.
* No antialiasing blur.
* No outlines or artificial separator colors.
* No labels, text, numbers, symbols, or UI.
* No artistic stylization.

TECHNICAL GOAL:
The result is a flat RGB object-ID image for color-based matte extraction in compositing software such as Nuke, Fusion, or After Effects, not an EXR with Cryptomatte metadata.

The output should:

* allow fast color-based object selection
* isolate objects cleanly with magic wand or color picker tools
* maximize clean keyability
* maintain stable object regions
* prevent same-color and near-color contamination between different objects anywhere in the image
* preserve original object silhouettes precisely

VISUAL STYLE:
flat segmentation map, cryptomatte preview, object ID matte, VFX utility render pass, machine vision segmentation map, semantic segmentation visualization, clean RGB object isolation pass.

Before producing the final image, check the complete object-to-color assignment across the whole frame. Replace every reused or near-duplicate color assigned to different objects with a fresh, clearly separated color. Verify that selecting each color isolates only its assigned object or region, including small details and distant background objects.

The final output should resemble a professionally rendered object-ID pass with one globally unique color per independently selectable object or region.`;
export const colorIdToMatteImageEditPrompt = `Use the connected image labeled "Original RGB source image" as the original image when it is available. Otherwise, use the user's other connected RGB/source image reference as the original image. Use the connected black-and-white image labeled "Color ID to Matte edit mask" as the edit mask for this Image Model run.

The user's prompt describes the desired change. Apply that change only inside the white matte region. Treat black regions as locked original-image content. Treat gray or softened edge pixels, if present, as feathered transition pixels.

Do not render the matte itself. Do not add visible mask outlines, halos, seams, borders, glow, blur rings, color fringes, or hard edges. Blend the edited region naturally into the original image by matching lighting, color, texture, shadows, reflections, camera perspective, depth of field, grain, and compression. Preserve all unmasked subjects, objects, background areas, framing, resolution, and aspect ratio.`;
export const patinaMapOptions = [
  { id: "basecolor", label: "Basecolor" },
  { id: "normal", label: "Normal" },
  { id: "roughness", label: "Roughness" },
  { id: "metalness", label: "Metalness" },
  { id: "height", label: "Height" }
];
export const utilityVideoModelNames = {
  corridorKey: "CorridorKey 2.0",
  wanFunControl: "Wan Fun Control",
  extractFrame: "Extract Frame",
  colorIdMatte: "Color ID to Matte",
  compositeVideo: "Composite Video",
  videoOutpaint: "Video Outpaint",
  dwposeVideo: "DWPose Video",
  depthAnythingVideo: "Depth Anything Video",
  wanBlend: "WanBlend",
  videoStitch: "WanWarp",
  transitionBuilder: "WanSegment",
  wanVaceMaskToVideo: "Wan VACE Mask-to-Video",
  wanVaceInpainting: "Wan VACE 14B Inpainting",
  wan22A14bT2v: "Wan 2.2 A14B LoRA Text-to-Video",
  wan22A14bI2v: "Wan 2.2 A14B LoRA Image-to-Video",
  wan22VaceDepth: "Wan 2.2 VACE Fun A14B Depth",
  wan22VacePose: "Wan 2.2 VACE Fun A14B Pose",
  wan22VaceInpainting: "Wan 2.2 VACE Fun A14B Inpainting",
  sam3Video: "SAM 3.1 Video",
  voidVideoInpainting: "VOID Video Inpainting",
  birefnetVideo: "BiRefNet Video",
  rifeVideo: "RIFE Video",
  bytedanceUpscaler: "Bytedance Video Upscaler",
  fluxVideoUpscale: "Flux Video Upscale",
  topazSdrToHdr: "Topaz SDR to HDR",
  topazUpscaler: "Topaz Video Upscale"
};
export const utilityVideoModelOptions = [
  utilityVideoModelNames.corridorKey,
  utilityVideoModelNames.colorIdMatte,
  utilityVideoModelNames.compositeVideo,
  utilityVideoModelNames.videoOutpaint,
  utilityVideoModelNames.dwposeVideo,
  utilityVideoModelNames.depthAnythingVideo,
  utilityVideoModelNames.wanBlend,
  utilityVideoModelNames.videoStitch,
  utilityVideoModelNames.transitionBuilder,
  utilityVideoModelNames.wan22A14bT2v,
  utilityVideoModelNames.wan22A14bI2v,
  utilityVideoModelNames.wan22VaceDepth,
  utilityVideoModelNames.wan22VacePose,
  utilityVideoModelNames.wan22VaceInpainting,
  utilityVideoModelNames.sam3Video,
  utilityVideoModelNames.voidVideoInpainting,
  utilityVideoModelNames.birefnetVideo,
  utilityVideoModelNames.rifeVideo,
  utilityVideoModelNames.bytedanceUpscaler,
  utilityVideoModelNames.fluxVideoUpscale,
  utilityVideoModelNames.topazSdrToHdr,
  ...ltxVfxModelNames,
  utilityVideoModelNames.topazUpscaler
];

export const retiredUtilityVideoModels = [utilityVideoModelNames.extractFrame, utilityVideoModelNames.wanVaceMaskToVideo, utilityVideoModelNames.wanVaceInpainting];
export function isRetiredUtilityVideoModel(model) {
  return retiredUtilityVideoModels.some(name => name.toLowerCase() === String(model || "").trim().toLowerCase());
}

export const modelPreferenceGroups = {
  image: imageModelOptions,
  video: videoModelOptions,
  utilityImage: utilityImageModelOptions,
  utilityVideo: utilityVideoModelOptions
};
export const defaultModelPreferences = Object.fromEntries(
  Object.entries(modelPreferenceGroups).map(([kind, options]) => [
    kind,
    Object.fromEntries(options.map((model) => [model, model !== imageModelNames.nanoBanana2 && model !== imageModelNames.reve21]))
  ])
);
export function normalizeModelPreferences(value = {}) {
  const normalized = {};

  Object.entries(modelPreferenceGroups).forEach(([kind, options]) => {
    const incoming = value?.[kind] && typeof value[kind] === "object" ? value[kind] : {};
    normalized[kind] = Object.fromEntries(options.map((model) => [model, Boolean(incoming[model] ?? (isGptImage26Model(model)
      ? incoming[model.replace("2.6", "2.5")] ?? incoming["OpenAI Image 2.6"] ?? incoming["GPT Image 2.6"] ?? incoming["OpenAI Image 2.5"] ?? incoming["GPT Image 2.5"]
      : undefined) ?? (model.startsWith("SAM 3.1 ") ? incoming[model.replace("SAM 3.1 ", "SAM 3 ")] : undefined) ?? defaultModelPreferences[kind]?.[model])]));
    if (!Object.values(normalized[kind]).some(Boolean) && options[0]) normalized[kind][options[0]] = true;
  });

  return normalized;
}
export function enabledImageModelOptions(preferences) {
  const normalized = normalizeModelPreferences(preferences);
  return imageModelOptions.filter((model) => normalized.image[model]);
}
export function enabledVideoModelOptions(preferences, { workspaceOnly = false } = {}) {
  const normalized = normalizeModelPreferences(preferences);
  const options = workspaceOnly ? videoWorkspaceModelOptions : videoModelOptions;
  return options.filter((model) => normalized.video[model]);
}
export function enabledUtilityImageModelOptions(preferences) {
  const normalized = normalizeModelPreferences(preferences);
  return utilityImageModelOptions.filter((model) => normalized.utilityImage[model]);
}
export function enabledUtilityVideoModelOptions(preferences) {
  const normalized = normalizeModelPreferences(preferences);
  return utilityVideoModelOptions.filter((model) => normalized.utilityVideo[model]);
}
export function firstEnabledImageModel(preferences) {
  return enabledImageModelOptions(preferences)[0] || imageModelNames.zImage;
}
export function firstEnabledVideoModel(preferences, { workspaceOnly = false } = {}) {
  const enabledModels = enabledVideoModelOptions(preferences, { workspaceOnly });
  if (enabledModels.includes(videoModelNames.seedance25)) return videoModelNames.seedance25;
  return enabledModels[0] || videoModelNames.seedance25;
}

export const birefnetModelOptions = ["General Use (Light)", "General Use (Light 2K)", "General Use (Heavy)", "Matting", "Portrait", "General Use (Dynamic)"];
export const birefnetResolutionOptions = ["1024x1024", "2048x2048", "2304x2304"];
export const depthAnythingVideoModelOptions = ["VDA-Small", "VDA-Base", "VDA-Large"];
export const depthAnythingVideoColormapOptions = ["grayscale", "turbo", "inferno", "magma", "viridis"];
export const depthAnythingVideoResolutionOptions = ["auto", "360p", "480p", "720p", "1080p"];
export const bytedanceUpscalerResolutionOptions = ["1080p", "2k", "4k"];
export const bytedanceUpscalerFpsOptions = ["30fps", "60fps"];
export const bytedanceUpscalerPresetOptions = ["general", "ugc", "short_series", "aigc", "old_film"];
export const bytedanceUpscalerTierOptions = ["fast", "standard", "pro"];
export const bytedanceUpscalerFidelityOptions = ["high", "medium"];
export const topazImageUpscalerModelOptions = [
  "Low Resolution V2",
  "Standard V2",
  "CGI",
  "High Fidelity V2",
  "Text Refine",
  "Recovery",
  "Redefine",
  "Recovery V2",
  "Standard MAX",
  "Wonder",
  "Wonder 3"
];
export const topazImageUpscalerOutputFormatOptions = ["png", "jpeg"];
export const topazImageUpscalerSubjectOptions = ["All", "Foreground", "Background"];
export const topazImageUpscalerEnhancementStrengthOptions = ["auto", "low", "medium", "high"];
export const topazUpscalerModelOptions = [
  "Proteus",
  "Artemis HQ",
  "Artemis MQ",
  "Artemis LQ",
  "Nyx",
  "Nyx Fast",
  "Nyx XL",
  "Nyx HF",
  "Gaia HQ",
  "Gaia CG",
  "Gaia 2",
  "Starlight Precise 1",
  "Starlight Precise 2",
  "Starlight Precise 2.5",
  "Starlight HQ",
  "Starlight Mini",
  "Starlight Sharp",
  "Starlight Fast 1",
  "Starlight Fast 2"
];
export const topazUpscalerFpsOptions = ["source", "30", "60"];
export const topazUpscalerBillingTierOptions = [
  ["auto", "Auto"],
  ["up-to-720p", "Up to 720p"],
  ["720p-1080p", "720p to 1080p"],
  ["above-1080p", "Above 1080p"]
];
export {
  fluxVideoUpscaleCreativityOptions,
  fluxVideoUpscaleSafetyToleranceOptions
};
export { topazSdrToHdrOutputFormatOptions };
export const colorIdMatteVideoOutputOptions = [
  ["mp4", "MP4 mask"],
  ["webm", "WebM mask"],
  ["mov", "ProRes mask"]
];
export const compositeVideoBlendModeOptions = [
  ["normal", "Normal"],
  ["multiply", "Multiply"],
  ["screen", "Screen"],
  ["overlay", "Overlay"],
  ["softlight", "Soft Light"],
  ["hardlight", "Hard Light"],
  ["darken", "Darken"],
  ["lighten", "Lighten"],
  ["dodge", "Color Dodge"],
  ["burn", "Color Burn"],
  ["difference", "Difference"],
  ["exclusion", "Exclusion"],
  ["addition", "Add"],
  ["subtract", "Subtract"],
  ["divide", "Divide"]
];
export const wan22A14bResolutionOptions = ["480p", "580p", "720p"];
export const wan22A14bT2vAspectRatioOptions = ["16:9", "9:16", "1:1"];
export const wan22A14bI2vAspectRatioOptions = ["auto", "16:9", "9:16", "1:1"];
export const wan22A14bAccelerationOptions = ["regular", "none"];
export const wan22A14bInterpolatorOptions = ["none", "film", "rife"];
export const wanVaceResolutionOptions = ["480p", "580p", "720p"];
export const wanVaceAspectRatioOptions = ["auto", "16:9", "9:16"];
export const wanVaceInpaintingResolutionOptions = ["auto", "240p", "360p", "480p", "580p", "720p"];
export const wanVaceInpaintingAspectRatioOptions = ["auto", "16:9", "1:1", "9:16"];
export const wanVaceSamplerOptions = ["unipc", "dpm++", "euler"];
export const wanVaceAccelerationOptions = ["regular", "low", "none"];
export const wanVaceInterpolatorOptions = ["film", "rife"];
export const wanVaceTransparencyOptions = ["content_aware", "white", "black"];

export const utilityModelDescriptions = {
  [utilityVideoModelNames.corridorKey]: "Runs the separately installed local CorridorKey 2.0 CUDA engine. Extracts a straight-alpha ProRes cutout, matte and foreground, with optional matte hints, despill and temporal-memory controls.",
  [utilityImageModelNames.autoAspect]: "Reframes one connected image into selected delivery aspect ratios while preserving the subject and composition.",
  [utilityImageModelNames.coverage]: "Generates a standard nine-angle coverage set from one connected reference image.",
  [utilityImageModelNames.colorIdMatte]: "Creates a black and white matte from a picked source-image Color ID.",
  [utilityImageModelNames.imageToId]: "Uses OpenAI Image 2.6 to convert a connected image into a flat Cryptomatte-style RGB Color ID pass.",
  [utilityImageModelNames.qwenCameraEdit]: "Reframes a connected image with Qwen camera controls.",
  [utilityImageModelNames.stillFrame]: "Extracts a still PNG frame from a connected video locally, without an API call.",
  [utilityImageModelNames.dwpose]: "Creates pose/control maps from a source image for character and body-guided generation.",
  [utilityImageModelNames.depthAnything]: "Extracts a depth map from an image for depth-aware control and composition.",
  [utilityImageModelNames.topazUpscaler]: "Upscales and enhances a connected image with Topaz image enhancement models.",
  [utilityImageModelNames.patina]: "Generates PBR texture maps such as basecolor, normal, roughness, metalness, and height.",
  [utilityImageModelNames.sam3Image]: "Segments prompted objects and returns black and white masks, with a masked preview for inspection.",
  [utilityImageModelNames.birefnetImage]: "Removes an image background with BiRefNet and can optionally return the mask.",
  [utilityVideoModelNames.wanFunControl]: "Legacy Wan Fun Control alias. New runs route to Wan 2.2 VACE Fun A14B Depth.",
  [utilityVideoModelNames.extractFrame]: "Captures the current frame from a connected video and outputs it as a still image.",
  [utilityVideoModelNames.colorIdMatte]: "Creates a black and white matte video from picked source-video Color IDs.",
  [utilityVideoModelNames.videoOutpaint]: "Expand video to a new frame. Prepare the canvas, analyze or write a prompt, then Run. Analyze and Run reuse the last canvas until you explicitly prepare another. Environment and Wardrobe references guide appearance. Advanced contains repeats, source restoration, color matching, local finishing, and blending.",
  [utilityVideoModelNames.compositeVideo]: "Composites an ordered stack of images and videos with a blend method, opacity, and optional image or video mask for each layer.",
  [utilityVideoModelNames.dwposeVideo]: "Creates a pose/control-map video from a connected source video with selectable body, face, hand, or mask drawing modes.",
  [utilityVideoModelNames.depthAnythingVideo]: "Creates a temporally consistent depth-map video from a connected source video with Video Depth Anything.",
  [utilityVideoModelNames.wanBlend]: "Runs the local ComfyUI context-smashing attention-mask workflow from connected color-region images and a color-mask video.",
  [utilityVideoModelNames.videoStitch]: "Runs the local ComfyUI WanWarp workflow from connected WanSegment configs or refines a WanBlend video with motion/depth controls.",
  [utilityVideoModelNames.transitionBuilder]: "Defines one WanWarp segment: keyframe, prompt, schedule, and optional motion/depth sources.",
  [utilityVideoModelNames.wanVaceMaskToVideo]: "Uses Fal Wan VACE to create a prompted video from a reference image inside a connected mask video.",
  [utilityVideoModelNames.wanVaceInpainting]: "Uses Fal Wan VACE 14B with source video, mask video, prompt, and optional reference images for masked video generation.",
  [utilityVideoModelNames.wan22A14bT2v]: "Uses Fal Wan 2.2 A14B text-to-video with optional LoRA weights, frame interpolation, guidance, and quality controls.",
  [utilityVideoModelNames.wan22A14bI2v]: "Uses Fal Wan 2.2 A14B image-to-video with optional LoRA weights from a connected start image and optional end image.",
  [utilityVideoModelNames.wan22VaceDepth]: "Uses Fal Wan 2.2 VACE Fun A14B Depth for prompted video generation from a source or precomputed depth video.",
  [utilityVideoModelNames.wan22VacePose]: "Uses Fal Wan 2.2 VACE Fun A14B Pose for prompted video generation from a source or precomputed pose video.",
  [utilityVideoModelNames.wan22VaceInpainting]: "Uses Fal Wan 2.2 VACE Fun A14B for prompted masked video generation with optional first/last frames and references.",
  [utilityVideoModelNames.sam3Video]: "Segments prompted objects through a video and returns a mask video.",
  [utilityVideoModelNames.voidVideoInpainting]: "Removes an object from a video and inpaints the affected background over time.",
  [utilityVideoModelNames.birefnetVideo]: "Removes a video background with BiRefNet and can optionally return the mask video.",
  [utilityVideoModelNames.rifeVideo]: "Interpolates in-between frames with RIFE optical-flow style motion estimation to smooth low-FPS video.",
  [utilityVideoModelNames.bytedanceUpscaler]: "Upscales video with Bytedance's Fal upscaler using resolution, FPS, preset, tier, and fidelity controls.",
  [utilityVideoModelNames.fluxVideoUpscale]: "Upscales short video with Black Forest Labs FLUX 3 in source-faithful precise mode or prompt-guided creative mode.",
  [utilityVideoModelNames.topazSdrToHdr]: "Converts SDR video to 10-bit HDR with Topaz Hyperion 2.5 while preserving source resolution and frame rate.",
  ...Object.fromEntries(Object.values(ltxVfxModels).map(({ displayName, description }) => [displayName, description])),
  [utilityVideoModelNames.topazUpscaler]: "Very blocky / YouTube-like source: Compression 0.35, Noise 0.25.\nSoft but relatively clean source: Compression 0.10, Noise 0.10, Detail 0.40.\nWaxy or plastic result: lower Noise to 0.10; add Grain 0.01–0.02.\nVisible bright outlines: raise Halo gradually to 0.20–0.30.\nDo not raise Detail too high on tiny footage—it blends the original low-res artifacts back in."
};

export const sam3SegmentationModelsEnabled = false; // Flip back to true when revisiting SAM 3.1 segmentation.
