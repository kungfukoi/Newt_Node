# Third-Party Notices

## MoGraph

Face Director adapts motion templates, curve shaping and depth behavior from [SYSTMS Pose](https://github.com/systms-ai/ComfyUI-SYSTMS-Pose), copyright 2026 SYSTMS, under the [MIT license](public/mograph/SYSTMS-LICENSE.txt). The mesh uses temples to approximate ear motion.

[MediaPipe Tasks Vision 0.10.22-rc.20250304](https://www.npmjs.com/package/@mediapipe/tasks-vision/v/0.10.22-rc.20250304), Google and MediaPipe contributors, is bundled with WASM and the [Face Landmarker float16 v1 task](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task). See the [Apache 2.0 license](public/mograph/vendor/Apache-2.0.txt) and [model documentation](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker).

## OpenReel Video

The Timeline node's timeline architecture is adapted from design patterns in
[OpenReel Video](https://github.com/Augani/openreel-video), including a single
master timeline clock, immutable command history, and separation between
timeline state, playback, media management, UI, and rendering.

Newt Node does not vendor the OpenReel application or replace its existing
React Flow graph. The Timeline implementation is native to Newt Node and uses
the existing serialized node architecture and FFmpeg runtime.

OpenReel Video is licensed under the MIT License:

Copyright (c) 2025 Augani Oy

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
