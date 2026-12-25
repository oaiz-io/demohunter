# Changelog

All notable changes to DemoHunter are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.3.0] - 2026-12-25

The changes are in Studio. The `demohunter` npm package has the same code as 0.2.0.

### Added

- DemoHunter Studio (alpha): **edit how a part moves**. Select a part of a scene: drag its moves in time, stretch them, bend its path, change speed, amount and easing, or make a pose for one moment ("Only here", `K`). It works for layers of a drawn scene and for elements with a CSS or Web animation, and the scene's code stays as it is. Agents do the same with `motion` in `apply_element_edit`. Films made before need `studio kit <project> --refresh-kit` once.
- DemoHunter Studio (alpha): a note on a move knows the stretch of film that it is about.

### Fixed

- DemoHunter Studio (alpha): a layer with a **Delay** stays on its parent. Before, a jointed part could come loose or disappear for a moment.
- DemoHunter Studio (alpha): an export or a screenshot could wait for nothing at the start, in about 1 of 50 page loads.
- DemoHunter Studio (alpha): a quick second ⌘Z undoes the edit before, instead of a conflict message.

## [0.2.1] - 2026-12-25

The fix is in Studio. The `demohunter` npm package has the same code as 0.2.0.

### Fixed

- DemoHunter Studio (alpha): **Pause stops sound effects**, not only music and speech. A seek stops them too, and when you press Play in the middle of a long effect, you hear it from there.

### Changed

- The Studio desktop app has the same version number as the release.

## [0.2.0] - 2026-12-23

Everything since 0.1.0. The Studio changes are in this repository; the `demohunter` npm package does not contain Studio.

### Added

- **Skills for great films**: `creative-directions`, `film-storytelling`, `animation-craft` and `anti-slop`. They help a person find directions that differ, tell the story, choose how it moves and replace choices that nobody made. They work with any tool. Install them with `npx skills add oaiz-io/demohunter` or as the Claude Code plugin `film-craft`. Studio adds them to a repository together with its other skills.
- DemoHunter Studio (alpha): **edit drawn films by hand**. Click a layer of a stage scene to move, resize, turn, recolor, reorder, delay or rewrite it; Option-click selects what is behind. Notes and agents know the layer. Films made before need `studio kit <project> --refresh-kit` once.
- DemoHunter Studio (alpha): drag and trim sounds, music, overlays, camera moves and scenes on the timeline.
- DemoHunter Studio (alpha): **Speech keys**. Add an OpenAI or ElevenLabs API key once (Demos page or a demo's Script tab); every demo, `studio narrate` and the MCP `regenerate_narration` tool use it before `OPENAI_API_KEY` / `ELEVENLABS_API_KEY`. Keys are kept in the macOS Keychain, or elsewhere in a private per-user file. The CLI still reads the environment only.
- DemoHunter Studio (alpha): **films from images**. `studio image` cuts pictures into parts, rebuilds what was behind them and estimates depth, with models that run on your computer. The scene kit has a WebGL stage with a real camera (`stage.js`) and motion for things with weight (`move.js`). The film skill explains how to make such a film.
- DemoHunter Studio (alpha): **characters**. `studio actor` makes a 3D character with a skeleton from one picture and draws its faces; `studio motion` makes human motion from words and a path. `kit/actor.js` lets characters walk, look, reach, speak and show feelings in a scene, also in a 3D set of their own, and several shots can show one performance.
- DemoHunter Studio (alpha): **lab**. `studio lab` installs optional AI models that run on your computer (motion, rig, model, draw, sound). Nothing is downloaded before you ask. Made for Macs with Apple silicon.
- DemoHunter Studio (alpha): `studio image draw` and `swap` make a new view or a changed part of a picture; `studio sound make`, `voice` and `listen` make real sounds and speech from words and describe what is heard.
- DemoHunter Studio (alpha): film finish: colour tables (`.cube`), halation and lens on the stage, and `studio export --master` for a 10-bit ProRes file.
- DemoHunter Studio (alpha): `studio shot` renders a Blender Python script to a frame-exact, cached video for a scene. It uses your own Blender.
- DemoHunter Studio (alpha): `studio measure` describes the motion of a film in numbers and a picture of the paths, and compares two versions.
- DemoHunter Studio (alpha): `studio sound` makes wind, rain, thunder, sea, paper, clocks, metal, steps, a roar and more; `studio kit --hits` fits the score to moments of the film.
- DemoHunter Studio (alpha): `studio export --motion-blur` and `--shutter`. Errors in a scene page are reported by sheet and export.

### Changed

- DemoHunter is now an OAIZ Labs open-source project maintained by OAIZ AB.
- Public documentation is shorter and separates current guidance from historical product plans.

### Fixed

- DemoHunter Studio (alpha): a film can have any number of WebGL scenes (the browser's limit of 16 gave black pictures), an error late in a film is reported by export, and `studio sheet --full` writes full-size frames.
- DemoHunter Studio (alpha): on a busy Mac, a cut message from the render browser could stop an export or leave it waiting for ever. That browser is now replaced and the work goes on.
- DemoHunter Studio (alpha): the export dialog and `manifest.json` name the scenes that had an error.
- DemoHunter Studio (alpha): a `selection.json` that comes with a cloned project cannot make `get_selection` read files outside the project.
- DemoHunter Studio (alpha): a stopped export ends at once and removes its temporary files, and ffmpeg and the render browser do not get the speech API keys.
- DemoHunter Studio (alpha): exports, sheets and screenshots go to the edge of the picture. Before, each corner had some white pixels.
- DemoHunter Studio (alpha): `studio kit` does not replace a scene kit of another version; `--refresh-kit` does.
- DemoHunter Studio (alpha): `<video>` in a scene shows the exact frame in previews and exports, a scene's `seek` may be asynchronous, scenes may use WebAssembly, and exports are tagged and converted as BT.709.
- GitHub workflows now install the Chromium revision required by the lockfile's Playwright version.

## [0.1.0]

Initial public release.

### Added

- `demohunter init` — scaffolds `demohunter.config.ts`, `demos/sample.tour.ts`, and a sample site.
- `demohunter generate` writes a self-contained `.demohunter/.gitignore` so output stays out of source control without mutating the project-level `.gitignore`.
- `demohunter generate <tour>` — two-pass run that resolves narration, records video, and writes `.demohunter/<id>/{video.mp4,poster.jpg,captions.srt,captions.vtt,chapters.json,manifest.json,audio/}`.
- `demohunter cache list|prune|clear` — narration cache maintenance.
- `demohunter add-skill [--target claude|codex|both]` — installs the AI authoring skill into the selected agent directory.
- `demohunter --help` / `demohunter --version` — standard CLI flags.
- Single import surface: `import { defineTour, defineConfig } from "demohunter"`.
- OpenAI narration with deterministic local cache, atomic writes, sha256 integrity, and offline reuse.
- Portable Zod-validated `manifest.json` for downstream consumers.

[Unreleased]: https://github.com/oaiz-io/demohunter/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/oaiz-io/demohunter/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/oaiz-io/demohunter/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/oaiz-io/demohunter/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/oaiz-io/demohunter/releases/tag/v0.1.0
