# Summary 261223: ready to merge

Three independent reviews (Studio editing, render engine, security), then a second review of the corrections. Every real finding is corrected; each one that can have a regression test has one (`engine.test.ts`, `layer-edit.test.ts`, `hardening.test.ts`).

The most important ones:

- Security: `selection.json` of a cloned project could make `get_selection` read files outside it. Lab tools could write through a link in a project. The lab's Python installation obeyed a `uv.toml` of the current folder, and its build tools were not pinned.
- Editing: typing a scene length digit by digit moved the sounds inside the scene. Two quick edits by one person conflicted. A click on the filmstrip took over the panel.
- Engine: an overlay could be missing over a page with many canvases. Characters did not work from a folder with a space in its name (the packaged app). A cut message from the browser could stop an export or leave it waiting for ever. A stopped `shot` left Blender running. State could stay between frames.
- Found by the second review in the corrections themselves: a texture that leaked for every frame, and music that lost its length.

Not tested, accepted by the owner: NVIDIA and Windows. Known cost: a page that imports `stage.js` or `actor.js` only for a helper function loads 4 s slower.
