# Quick task 261222-max: characters, new views, real sound, finish

Goal: one image of a character → it turns, walks and shows emotion in a film. And: new poses and hidden parts for flat pictures,
real sound, film finish. Reasons: `thoughts/research/2026-12-22-max-capability/README.md`.

## Tasks

1. **Prove each model on this Mac** (draw, 3D, rig, motion, sound). Drop what fails.
2. **`studio lab`** — list, add, remove optional tools; size and licence before a download; pinned source and weights; `uv`.
3. **`studio image … draw | swap`** — a new picture from pictures; a changed area as a part that fits exactly (blink, mouth, pose).
4. **`studio actor`** — `make` (image → model → skeleton → `scenes/actors/<name>.glb` and its look), `motion` (text, path, phrases),
   `faces`, `look`, `bake` (actor and motion as one `.glb` for Blender).
5. **`scene-kit/actor.js`** — three.js actor as a stage layer or a full 3D set: motion clips with blends and root path, joint control
   with `move.js` tracks, look-at, reach (IK), planted feet, breath, secondary motion, faces, lip shapes, styles, shadows.
6. **Sound** — `studio sound make` from words; `studio voice` with mouth shapes.
7. **Finish** — LUT, halation, lens distortion and flare in the stage; `export --format` with 10-bit HEVC and ProRes from lossless frames.
8. **Skill** — characters, drawing, directing motion.
9. **Prove it** — a film where one character from one image turns, walks and shows emotion. Look, correct, repeat.

## Rules

As in `261222-ani`: tools for one agent, no gates; nothing uploaded; no network at render; projects from before render the same.
Models load only in their own process. Child processes get no API keys.
