# DemoHunter at full power: characters, new views, real sound, film finish

Date: 2026-12-22. Question: the first level makes films from flat images. What stops it from doing what a professional animator
does, and what removes each limit? Continues `thoughts/research/2026-12-22-animation-engine/`.

## 1. Answer

Four limits remain. Each now has an open model or a known technique that runs on the person's own computer:

| Limit | What removes it | How the agent uses it |
|---|---|---|
| Only what is in the picture can move | An image model that edits with references (new pose, closed eyes, other side) | `studio image … draw` and `… swap` |
| No turn, no body | Image → textured 3D model → skeleton with skin weights | `studio actor … make` |
| No acting | Text → human motion, with a path, key poses and several phrases; IK, look-at, breath and secondary motion on top | `studio actor … motion`, `scene-kit/actor.js` |
| Only synthetic sound; 8-bit finish | Text → 48 kHz sound effects; voice with mouth shapes; colour LUT, lens and 10-bit output | `studio sound make`, `studio sound voice`, `export --master` |

The agent stays the director: these are tools that it calls, and every result is a file in the project that it can look at,
change or replace. A film never needs a model at render time.

## 2. Models: licence first

Licence and gate read from the Hugging Face API and the repositories on 2026-12-22.

| Job | Chosen | Licence | Not chosen, and why |
|---|---|---|---|
| Draw / edit an image | FLUX.2 klein 4B | Apache-2.0 | Qwen-Image 2.1: research licence. FLUX 3 Image Klein: own licence, gated. Qwen-Image-Edit-2511: Apache-2.0, 58 GB |
| Image → 3D | TRELLIS.2 4B | MIT; its image encoder DINOv3 has Meta's DINOv3 licence | Hunyuan3D 2.1: own licence. AniGen (mesh and rig in one step): MIT, needs an NVIDIA GPU |
| Skeleton and skin | SkinTokens | MIT | UniRig: MIT, the older version of the same work |
| Text → motion | Kimodo SOMA RP 1.2 | NVIDIA Open Model License (commercial use permitted) | Kimodo SMPL-X: research only |
| Kimodo's text encoder | Qwen3-Embedding 0.6B + adapter | Apache-2.0 | Llama 3 8B: 16 GB, gated |
| Sound effects | MOSS-SoundEffect 2.0 | Apache-2.0 | Stable Audio: limit on yearly revenue. AudioGen: non-commercial |
| Voice | Kokoro 82M | Apache-2.0 | The person's OpenAI or ElevenLabs key stays the first choice |

[TRELLIS.2](https://github.com/microsoft/TRELLIS.2), [Mac port](https://github.com/sanchez-kim/trellis-silicon),
[SkinTokens](https://github.com/VAST-AI-Research/SkinTokens), [Kimodo](https://github.com/nv-tlabs/kimodo),
[text encoder adapter](https://github.com/ubaada/kimodo-qwen-adapter), [mflux](https://github.com/filipstrand/mflux),
[MOSS-SoundEffect](https://huggingface.co/OpenMOSS-Team/MOSS-SoundEffect-v2.0), [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M).

Generated video (Wan 2.2, LTX-2, Veo, Kling, Seedance) is not part of the core. It gives frames, not a scene: the agent cannot
change one arm of it, and two runs differ. An agent can already put such a clip into a film as a video layer.

## 3. Decisions

1. **Optional.** Each model is a separate install that the person agrees to (`studio lab add <name>`), with its size and licence
   shown first. Nothing downloads on its own. Films, kit and tests work without any of them.
2. **Own process, own environment.** `uv` makes one Python environment per tool in the user cache; source and weights are pinned.
   DemoHunter ships small driver scripts, no model code and no weights.
3. **The result is a plain file.** A `.glb` with a skeleton, a motion as JSON, a PNG, a WAV. A character from another program works
   in the same way.
4. **Characters play in the browser.** `actor.js` draws the skinned model with three.js in the scene page, so the editor, sheets and
   exports show it, and time stays a pure function. For ray-traced light the same actor and motion go to Blender as one `.glb`.
5. **Faces are drawn, not sculpted.** A generated mesh has no mouth. As in replacement animation, the face is a set of drawn
   states (blink, mouth shapes, smile) that the actor changes. The states are edits of the model's own front picture, so they fit.
6. **No reviewer agents, scores or gates.**

## Measured (M4 Max, 64 GB, 2026-12-22)

| Step | Time |
|---|---|
| Three takes of a motion, 3 s each | 21 s |
| One changed place in a picture (`image swap`) | 51 s |
| Character from a front and a back picture: model, paint, skeleton | 3 min 17 s |
| One sound (`sound make`), any length to 30 s | about 40 s |
| 48 s film, 1080p at 24 fps, 8 blur samples, with 10-bit master | 4 min 22 s |

What changed during the work: the raw 3D model has holes and wrinkles, so `lab/surface.py` makes a closed, even skin and paints it from the
drawn pictures. The sound model needs its full 30 s window; shorter windows gave wrong sounds. A small audio classifier was added, because
an agent cannot hear: about half of the sound takes were not what the words asked for, and it finds them.
