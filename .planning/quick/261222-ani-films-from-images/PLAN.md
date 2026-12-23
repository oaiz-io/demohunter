# Quick task 261222-ani: films from images

Goal: give an agent a set of images; it programs a film with professional motion from them, with DemoHunter Studio.
Reasons: `thoughts/research/2026-12-22-animation-engine/README.md`.

## Tasks

1. **Renderer.** Video frames exact; a scene's `seek` may return a promise and export waits; WebAssembly allowed in trusted
   scenes; BT.709 output; `export --motion-blur <samples>` (180° shutter, linear light, never across a cut).
2. **Image tools.** `studio image <project> add|view|cut|plate|depth`. Models in Chromium, pinned and cached; geometry and
   colour cuts without a model. Parts keep their place in the source picture (`scenes/images/<name>/picture.json`).
3. **Kit: `stage.js`.** WebGL2 picture stage: registered layers in 3D, groups and pivots, mesh deformation, puppet pins, bones,
   flow, depth relief, relighting, reveals, particles, ribbons, shadows, depth of field, grade, bloom, grain.
4. **Kit: `move.js`.** Keyed tracks, spring tracks, follow-through, paths, noise, stepped time.
5. **`studio measure`.** Per-part position, speed, size, rotation; still stretches; jumps; path picture; comparison with an
   earlier export.
6. **`studio shot`.** Blender script → cached image sequence that a scene plays exactly.
7. **Skill.** Films from images, the stage, acting, Blender shots.
8. **Prove it.** Make a film from the Hokusai prints and a film from the clockwork photographs. A fresh agent makes one film with
   only the skill. Correct the tools and the skill from what fails, and repeat.

## Rules

- No gates, scores or reviewer agents in the product: tools that the one agent calls.
- Restricted folders keep scene scripts off. Path containment, no symlink writes, atomic writes.
- No network in a render. Nothing is uploaded.
- Existing films render as before, except corrected video frames and colour tags.
- The set of failing tests must not grow; typecheck clean.
