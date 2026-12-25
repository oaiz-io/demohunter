# Studio: edit how a part moves — summary

Finished on 2026-12-25. All steps of PLAN.md are done.

## What it is

Select a part of a scene in Studio. A strip shows its moves, and the picture shows its path. By hand: move and stretch a move, speed, amount, easing, a pose for one moment ("Only here", `K`), a dot of the path. Parts that the code ties together change together. New actions go to the agent with a note that knows the stretch of time.

The scene's code is not touched. The change is `motion` on the part's edit in `edits.json` (`apps/studio/FORMAT.md`). `apps/studio/motion-edit.ts` has all of the maths; the preview, the export and the editor use the same functions.

## Checked

- Unit tests for the maths (`motion-edit.test.ts`), and Studio in a browser (`motion-ui.test.ts`): strip, poses, path, ties, sounds, undo, Escape, a second writer, page elements, export.
- Three real films edited by hand: 16 compared frames are the same, pixel by pixel, in the preview and the export.
- The same three films without motion edits: 45 of 45 frames are the same with the old and the new kit.
- Three independent reviews found 25 faults (15, 5 and 5). All are corrected. The last one also looked at security and found no hole.
- Reading a part's motion takes 60–180 ms, also in a scene of 33 s with 120 layers.

## Also corrected

- A delay on a jointed part made it come loose for a moment (0.2.0).
- A quick second undo gave a conflict message.
- Export waited for the page's "load", which the browser sometimes never reports (about 1 of 50 loads, also in 0.2.0).

## Limits

- A film with an older kit needs `studio kit <project> --refresh-kit` once.
- 3D characters: the motions inside the actor's list are not on the strip.
- An element whose code moves it from script (not CSS or Web animations, not the stage) shows no moves; poses still work on it.
