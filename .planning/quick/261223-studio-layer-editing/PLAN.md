# Quick task 261223: edit drawn films by hand in Studio

**Goal:** in a film that a scene draws on a canvas (`kit/stage.js`), a person clicks one layer and edits it, the same way as an HTML element: move, size, turn, text, colour, order, hide, delay. Notes and agents know the layer. Sounds and scenes can be moved on the timeline.

## Decisions

1. **A layer is an element.** The stage puts one invisible `<stage-layer data-layer="name">` over each layer, at its place in this frame. Selection, outline, element list, inline text, notes and MCP use it as they use any scene element: `{ scene, selector }`.
2. **The stage applies the edits**, not CSS: after the scene set its frame and before it is drawn. So parallax, parents, shadows, sheets and exports are right. `edits.elements` keeps its form. Layer-only settings are custom properties: `--layer-bend`, `--layer-delay`, `--layer-above`, `--layer-below`.
3. **Clicks see what is drawn:** the stage draws each layer at the clicked pixel, from the top, until one is opaque there.
4. **Delay** draws one layer from another moment of the scene. The scene's code does not change.
5. **Notes** keep a scene target. The agent gets the file, the layer and the lines that name it.
6. **Timeline:** drag and trim sounds, music, overlays and camera moves; trim scene lengths. What stands after a scene moves with it.
7. Old copies of the kit keep their look. Studio says how to refresh them.

## Steps

- [x] kit: handles, pick, edits, delay, order, text
- [x] Studio: pick, hover, drag, turn, inspector, conflict and undo as today
- [x] notes, selection, MCP and agent chat with scene targets
- [x] timeline: move, trim, sound and scene settings
- [x] tests, docs, skill, changelog
- [x] a real film, edited by hand in Studio
