# Summary 261223: edit drawn films by hand in Studio

Done. A layer that `kit/stage.js` draws is now an element in Studio: click, move, resize, turn, recolor, rewrite, reorder, delay, bend less or more, hide, note, undo. Option-click selects what is behind. Notes, selection, agent chat and MCP carry the layer's name. Scenes, sounds, music, overlays and camera moves can be dragged and trimmed on the timeline; what stands after a scene moves with it.

Found with a real film and corrected: the selection box now fits the ink of a cut-out, not its empty margin; a page's code is no longer shown as its text; the scene at the playhead stays marked after an agent's change.

Limits: an edit holds for the whole scene, not from one moment to another. A longer scene does not slow down what it draws. The Script panel does not list voices that are sounds. Films made before need `studio kit <project> --refresh-kit`; Studio says so when such a scene is clicked.

Tests: Studio, packages, skills, end to end and desktop pass; typecheck is clean.
