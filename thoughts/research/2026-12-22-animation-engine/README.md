# DemoHunter as an animation engine: films from images

Date: 2026-12-22. Question: what must DemoHunter add so that a coding agent can take a set of images and program a film with
professional motion from them? This is a new level of DemoHunter, not a new product.

## 1. Answer

An agent already writes good code. It fails at three things: it gets flat pictures, it has no material to act with, and it
cannot measure motion. So DemoHunter needs:

1. **Image tools.** Cut a picture into parts, fill the hole behind them, and estimate depth. Local, no account.
2. **A picture stage.** A WebGL module in the scene kit that puts the parts back in register in a 3D space, and lets the agent
   bend, flow, light, reveal and film them. Every frame stays a pure function of time.
3. **Motion numbers.** Position, speed, size and stillness for each named part, and a picture of its path.
4. **An honest renderer.** Correct video frames, real motion blur, correct colour.
5. **Blender shots** for the cases that a picture stage cannot do.
6. **Craft in the skill.** How to find a story in images, plan the parts, act, light and cut.

There is no DSL. Scenes stay HTML and JavaScript, and three.js, Canvas, SVG and raw WebGL continue to work.

## 2. What the evidence says

| Source | Finding | Effect on the design |
|---|---|---|
| [VibePrevisBench](https://arxiv.org/abs/2611.15789) (242 Blender tasks, 11 agents) | Runs that looked at 3.3 times more images scored 0.8 points higher. 66% of low-angle shots became eye level; 4% of orbits stayed orbits. | Pictures alone do not correct an agent. Give numbers, and name the common choices that agents fall back to. |
| [MotionGraphicsBench](https://arxiv.org/abs/2611.10592) (100 SVG tasks, 32 models) | Best pass@1 is 68.0%. Failures: wrong pose 41.5%, wrong path 38.8%, wrong event order 32.4%. Programs agree with people 93.3%, model judges 80.6–88.9%. | Measure pose, path and order. |
| [ReelCodeBench](https://arxiv.org/abs/2611.36565) (420 videos) | Motion and timing are the main bottleneck. The best editor keeps about 60% of what must not change. | Show what an edit changed outside its target. |
| [Blender-VideoBench](https://arxiv.org/abs/2609.15478) | Best look score 88.6, but 53.7% of the facts kept. | A good-looking frame is not a correct frame. |
| [Adobe](https://www.adobe.com/learn/after-effects/web/animate-picture), [80.lv case](https://80.lv/articles/inside-the-making-of-2-5d-parallax-animation-for-music-artist) | Studios separate a still into planes, fill the holes, set the planes in depth, move a camera, then add small secondary motion with a puppet tool. | This is the procedure to put into tools. |
| [Blender Studio, Cat Purkour](https://studio.blender.org/blog/cat-purkour-combining-2d-animation-in-a-3d-environment) (search summary only) | Block in 3D first, then draw; three layers of tone. | Rough whole film first. |
| [Ordinary Folk](https://www.ordinaryfolk.co/process), [BUCK Illumina](https://buck.co/work/illumina) | Message, design, animation, audio. Mixed 2D, 2.5D and 3D. | Order of work in the skill. |

## 3. What exists

- [HyperFrames](https://github.com/heygen-com/hyperframes) (Apache-2.0) seeks GSAP, Lottie, Three.js and more. A list of
  runtimes is not a difference for us.
- [super-video-agent](https://github.com/ww-w-ai/super-video-agent) cuts one photo into three depth layers.
  [interactive-2-5d-parallax](https://github.com/Harshal-Patel-In/interactive-2-5d-parallax) needs layers that somebody made.
  Neither describes puppet deformation, flow or relighting in the text that I read.
- [Remotion](https://www.remotion.dev/docs/license/pricing) needs a paid licence for companies of more than three people.

## 4. Local models

Test: ONNX Runtime Web 1.31.1 in the headless Chromium that Studio already installs, M4 Max. All of these load with WebGPU and
with the CPU (WASM) fallback.

| Job | Model | Size | Licence |
|---|---|---|---|
| Cut by point or box | SAM 2.1 Hiera small (encoder fp16) | 103 MB | Apache-2.0 |
| Depth | Depth Anything V2 Small (fp16) | 50 MB | Apache-2.0 |
| Fill a hole | LaMa | 208 MB | Apache-2.0 code; trained on Places2, so the weights' status is disputed |
| Fill a hole | MI-GAN | 28 MB | MIT |

SAM 3 has its own Meta licence; the larger Depth Anything 3 models are non-commercial. Not used.

Decision: run the models in Chromium, not as npm packages (`onnxruntime-node` is 308 MB unpacked). The runtime and models
download once, when a tool needs them, into a per-user cache, pinned by commit and SHA-256. Images stay on the computer. Polygon,
colour and brightness cuts, and the texture fill, need no model and no network.

## 5. The engine today (commit 1e4e52e, M4 Max)

| Test | Result |
|---|---|
| three.js, 20,000 strokes, 1080p | Works. Two exports decode to identical frames. |
| `<video>` in a scene, 24 fps | **33 of 48 frames wrong.** Chromium shows the frame before when `currentTime` is exactly on a boundary. |
| Image sequence on a canvas | 48 of 48 correct. |
| WebAssembly in a scene | Blocked by the content security policy. |
| Export colour | Full-range BT.601 tags, not BT.709. |
| Motion blur | None. |
| Blender 5.3.1, headless, 1080p test scene | EEVEE about 1.5 s per frame, Cycles about 5.3 s. Repeats differ slightly (93–117 dB), so finished shots must be cached. |

## 6. Blender licence

`bpy` is GPL-3.0 ([PyPI](https://pypi.org/project/bpy/)). Blender's FAQ says that published scripts that call its Python API must
be GPL; the question for MIT scripts is disputed. So DemoHunter runs the Blender that the person installed, as a separate process.
It does not ship `bpy` or a helper library that uses it.
