# Quick task 261225: edit motion by hand in Studio

Research: `thoughts/research/2026-12-25-motion-editing/README.md`.

**Goal:** click a part of a drawn or HTML scene and change how it moves, with the feeling Studio has today. Notes to the agent stay the way for new or connected motion.

## Decisions

1. **Storage:** `motion` on the element edit. The scene code does not change.
   - `time`: `[[ms, madeMs, ease?], …]` — at `ms`, show the part as it was made at `madeMs`. 1:1 before and after the list.
   - `amount`: `{ prop: { by, around } }` — distance from a resting value.
   - `keys`: `{ prop: [[ms, value, ease?], …] }` — added on top: x, y, rotation add; scaleX, scaleY, opacity multiply. Same rules as the kit's `track()`.
   - `fps`: move on steps (12 = on twos), for parts that already do.
2. **One implementation of the maths** (`motion-edit.ts`), used by preview, export, frame images and the editor. The stage gets plain numbers for each frame, so older copies of the kit still get the time and the poses.
3. **Own values:** a part takes only its own values from the other moment. Parents, camera and light stay in the present. `--layer-delay` uses the same way, which corrects Delay on jointed parts.
4. **Curves are read from the running scene.** No code is parsed. Moves, resting values, ties and steps are found in the samples.
5. **Where:** the motion strip is in the transport row, at the scale of the scene. Nothing on the page changes size when a part is selected.
6. **A drag is for the whole scene.** "Only here" (`K`) makes it a pose at the playhead. Off by default.
7. **Ties:** parts that share their path in the code are changed together, in one save. The person sees the names and can turn it off.
8. Person, agent and MCP write the same field, with the same undo and conflict check.

## Steps

- [x] engine: own values from another time, amount, steps (`stage.js`, `move.js`); sampling for the editor
- [x] model: schema, patch, several targets in one save, MCP, FORMAT.md, JSON schema
- [x] HTML scenes: time and poses on the browser's animations
- [x] Studio: motion strip (move, stretch, poses), path on the picture, Motion group, "Only here", ties, sounds that start with the move
- [x] notes carry the time range of the chosen move
- [x] tests: maths, engine (joint, cut, twos, seek order), Studio in a browser, export equals preview
- [x] docs, skill, changelog
- [x] proof: edit three real films by hand; independent review and correction

## Not in this task

Controls that a scene names itself, recording a move with the pointer, the motion list of 3D characters.
