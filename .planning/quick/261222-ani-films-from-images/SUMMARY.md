---
status: complete
---
# Quick task 261222-ani: Films from images

An agent gets a set of images and makes an animated film from them with DemoHunter Studio. This is a part of Studio and of the film skill, not a new product.

- **Pictures** (`studio image`): cut parts (SAM 2.1, or exact outlines, colours, brightness and depth), rebuild what was behind them (LaMa in tiles, or texture from the picture itself, with one source area for each part), and estimate depth. The models run on the user's computer.
- **Stage** (`scene-kit/stage.js`, `move.js`): a WebGL2 camera with parts at real depths, bending, flow, light, shadow, focus, particles, lines, text and video. Each frame is a function of time only.
- **Blender** (`studio shot`): a Python script becomes a cached, frame-exact video, also with alpha. It uses the user's own Blender.
- **Numbers** (`studio measure`): what moves, how far, how fast, rests, jumps, and a comparison of two versions. It describes the film; it is not a gate.
- **Sound**: `studio sound` makes 17 sounds of the world with a force curve. `studio kit --hits` fits the score to moments of the film, and `--list` compares the moods.
- **Engine**: exact `<video>` frames, async `seek`, WebAssembly in scenes, BT.709, motion blur, more than 16 WebGL scenes in one film, and scene errors in every report.
- **Film skill**: four new references (pictures, stage, acting, Blender) and changes in the others.

- **Export**: pictures go to the edge (each corner had some white pixels), and a part is rendered again when the connection to a browser or to ffmpeg is lost.

Checks: two films. One was made by a new agent that had only the skill and seven photographs; the problems that it wrote down were fixed. An independent code review found 18 defects; all were fixed, and the reviewer's proof scripts were run again. Studio 244 pass, packages 283 pass, desktop 7 pass, typecheck clean. New tests: `animation.test.ts`, `pictures.test.ts`, `stage.test.ts`.

Known limits:

- Nobody has listened to the generated sounds. They were checked with loudness, peaks and spectra only.
- Large holes can be a little smoother than the print or photo around them. Small marks can stay where two cut parts touch.
- Playwright under Bun lost its pipe two times at the start of an export ("Unterminated string", "ENOBUFS"). A lost connection is now tried again one time; an error that stops the whole process is not caught.
- Blender on Windows was not tested.
- `studio shot` does not see changes in files that the script loads; use `--again`.
