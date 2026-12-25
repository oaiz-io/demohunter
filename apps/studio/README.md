# DemoHunter Studio (alpha)

> **Alpha.** Studio, its desktop app and the in-Studio agents are early: expect rough edges and breaking changes to the editor, its APIs and the replay format. Keep your demos in git. The DemoHunter CLI and SDK outside `apps/studio` are not affected.

An open-source, local-first application for captured browser demos. Explore recordings on your filesystem, preview and edit without rendering video, work with your preferred agent, and export the saved result for CI or sharing. No account, hosted backend or built-in language model.

## Start

From this source workspace, with Bun 1.3 or newer (Bun 1.2 cannot launch Playwright's browsers), Playwright Chromium and FFmpeg installed:

```sh
bun install
bun run studio
```

The library scans the current repository for saved captures and .tour.ts source files and links each recording to its tour. It shows the repository name, branch and one card per recording with a first-frame thumbnail, duration, path, last edit and one status: open notes, or a tour changed after capture. Search by title or path, open a recording and return to the library. Test and fixture captures are left out. When the folder you open is a git repository's top level (the main checkout or any linked worktree), Studio also lists every worktree of that repository from `git worktree list`: the Projects sidebar nests that project's worktrees (those with demos; the rest fold away) with branch, uncommitted changes and ahead/behind, badges worktrees with new or updated demos, and cards show which worktree a demo lives in. "New" means not opened yet; "Updated" means re-captured or changed by an agent since you last opened it (your own edits don't count). In the desktop app the sidebar also lists recent projects and has an Open… button. Studio never searches for repositories on its own; subfolders and plain folders are scanned as before. Viewing a demo records it for agents connected in the opened folder and in the demo's own worktree, and Connect agent points at the demo's worktree. Studio does not record: make and re-record demos with the CLI below; new captures appear automatically. Choose another workspace with `bun run studio /path/to/repo`. There is one way to open Studio; open a demo from the library. The service defaults to localhost:4310; --host and --port support private development previews.

```sh
bun run studio demo
bun run studio capture demos/example.tour.ts --project .demohunter/replays/my-demo
bun run studio list
```

### Films without a recording

Explainers, essays, data stories and shorts have no app to record. Start them with `new`:

```sh
bun run studio new .demohunter/replays/tides --title "Why tides turn" --size 1080x1920
```

The project has only HTML scene clips. `--size` takes any `WxH` from 100 to 8192 (default 1920x1080; for example 1080x1920 or 1080x1080). `new` writes the project files, the scene kit in `scenes/kit/`, a plain starter scene `scenes/opening.html` and a `PLAN.md` to fill in. The destination must be new. It prints JSON with the project path and the next commands. Add scenes and overlays in `edits.json` or through MCP, add music with `kit --mood …`, check the film with `sheet` and export it as usual. Tools that need a recording (`lift`, edits on recorded elements) refuse with a clear message; MCP element reads return empty results.

### Films made in React or Remotion

A film written as React components opens in Studio as it is. Start a project with `new`, then add one scene page per scene that renders the film's components at the frame Studio seeks to (`window.demohunterScene.seek(ms)` rendering with `flushSync`), and put the finished mix on the sound track. For Remotion, alias `remotion` and `@remotion/fonts` to small local modules when bundling the page. Preview, notes, agents, contact sheets and export then work on the real film. The [film skill](../../.agents/skills/demohunter-film/references/existing-films.md) has the page, the build and the frame-for-frame check.

### Films from images

Give an agent a set of images and ask for a film: it can cut the pictures into parts, rebuild what was behind them and animate the parts in front of a camera. The [film skill](../../.agents/skills/demohunter-film/references/pictures.md) has the method; the commands are:

```sh
bun run studio new films/harbour --title "Harbour"
bun run studio image films/harbour add photos/*.jpg --credit "Own photographs"
bun run studio image films/harbour view boats                       # a grid in source pixels to read positions from
bun run studio image films/harbour cut boats sail --box 820,310,420,900
bun run studio image films/harbour plate boats --without sail --as clean
bun run studio image films/harbour depth boats
```

- `add` copies pictures (upright, at most 4096 px) into `scenes/images/<name>/`. `view`, `parts` and every cut write a JPEG to look at under `.studio/looks/`.
- `cut` selects with boxes and points (SAM 2.1), or with outlines, colours, brightness or depth, which need no model. `plate` removes parts and fills the holes (LaMa for the structure, then texture from the picture itself; `--like [part:]x,y,w,h` says which area to copy from). `depth` estimates a depth map (Depth Anything V2 Small).
- **The models run on your computer**, in Studio's headless Chromium (WebGPU, else WASM). They are downloaded once, when a command first needs one, from pinned URLs with a fixed SHA-256, to the user cache (`DEMOHUNTER_MODELS` changes the folder, also for the lab). Pictures are never uploaded.
- In a scene, `kit/stage.js` puts the parts at different depths in front of a real camera (WebGL2) with bending, flow, light, shadow, particles, lines, text and video, and `kit/move.js` has keyed motion, springs, follow-through and deformers. Both are plain JavaScript in the project. A frame is a pure function of time.

### Characters

A picture of a figure can become an actor that turns, walks and shows what it feels. The [character reference](../../.agents/skills/demohunter-film/references/characters.md) of the film skill has the method.

```sh
bun run studio lab                                                   # what there is, sizes and licences
bun run studio lab add model                                         # also: draw, rig, motion, sound
bun run studio actor films/play stand clown --from clown.png         # draw it again, standing free; then --view back
bun run studio actor films/play make clown --from <front> --back <back> --takes 3
bun run studio actor films/play faces clown --faces "blink=both eyes closed; happy=a warm smile"
bun run studio motion films/play wave --text "a person waves with the right hand" --seconds 3 --takes 3 --actor clown
```

- **The lab** is a set of optional local AI tools. Nothing is downloaded before `lab add`. Each tool gets its own Python environment (made with [uv](https://docs.astral.sh/uv/)) in the user cache, with pinned sources, packages (also those that only build others) and weights, each with its SHA-256: motion 3.4 GB, rig 2.6 GB, model 12.5 GB, draw 9.6 GB, sound 12.9 GB. `lab remove` deletes one. They are made for a Mac with Apple silicon; `motion`, `rig` and `sound` also have a Linux install for NVIDIA cards, which we did not test. The tools run without your speech keys in their environment, and nothing is uploaded.
- **Results are plain files** in the project: `scenes/actors/<name>.glb`, `scenes/actors/motions/<name>.json`, pictures and WAV files. A film renders without the lab. Your own rigged `.glb` (`actor add`) and animations from a file (`motion --from`) work in the same way; `actor stand-in` makes a plain figure without any model.
- In a scene, `kit/actor.js` plays the actors with three.js: motions with blends, feet that stay in place, gaze, hands that reach, faces, speech, and walk, trot and gallop for four legs. An actor stands in a picture of the stage or in a 3D set of its own. Several shots can show one performance (`createSet({ start })`).
- `image draw` and `image swap` draw new pictures and changed places (closed eyes, another hand) from the pictures that you have.
- `sound make` makes a sound from words, `sound voice` speaks a line with the shapes of its mouth, and `sound listen` says what a listener model hears in a sound or in an export.

The licences of the models are in the list that `studio lab` prints. The person who makes the film must have the right to use the pictures, also for what a model draws from them.

`shot` renders a Blender Python script to a video that a scene plays frame by frame:

```sh
bun run studio shot films/harbour shots/wheel.py --duration 4000 --alpha   # --still 1 --draft: one quick frame
```

It starts the Blender that you installed (4.2 or newer; `BLENDER_PATH`), without your speech keys in its environment. A script is code: run only scripts you trust. Results are cached; add `--again` when only a file that the script loads has changed.

`measure` gives numbers about motion: what moves, from where to where, how fast, when it rests, sudden jumps, a picture of the paths, and with `--against <motion.json>` what changed since an earlier version. It describes a film; it does not pass or fail it.

`sound` makes sounds of the world (wind, gust, rain, thunder, sea, crash, fire, paper, clock, ratchet, bell, clang, knock, thump, skid, creak, roar) of any length, with a force curve that follows the picture. `kit --hits <ms,ms>` fits the tempo and start of the score to moments of the film. Both are synthesised and licence-free.

`sheet --at <ms> --full` writes single frames at the film's full size.

Export has `--motion-blur <samples>` (2–64; 8 is good, 16 for very fast motion) and `--shutter <0–1>` (default 0.5). `--master` also writes `master.mov` (ProRes 422 HQ, 10-bit, from lossless frames) for an edit suite or a grade. The stage can grade the picture itself: `lut` (a `.cube` file), `halation`, `lens`, `bloom` and `grain`.

### Contact sheets

`sheet` shows the whole film in a few images, so an agent can look at it:

```sh
bun run studio sheet .demohunter/replays/tides              # start and middle of every clip and overlay
bun run studio sheet .demohunter/replays/tides --cuts       # frames −200 … +200 ms across every seam
bun run studio sheet .demohunter/replays/tides --at 0,4200,9000 --phone
bun run studio sheet .demohunter/replays/tides --every 2000 --output .context/sheets
```

Frames come from the same renderer as export and `get_screenshot`, in one browser. Each tile has its time and its clip and overlay ids under the picture. Tiles are about 480 px (portrait films: 480 px tall); `--phone` renders each frame 360 px wide and shows it 1:1. A sheet holds at most 30 tiles; more tiles make more numbered JPEGs. Sheets go to `--output` (a new folder) or to a new folder under the project's git-ignored `.studio/sheets/`. The command prints JSON with the sheet files and each tile's time, clip, overlays and position. A 2-minute film takes about 3 seconds. MCP `get_film_sheet` takes the same options and returns the images and the tile list; it only reads.

`demo` creates a realistic four-scene invoice workflow with local sample speech when FFmpeg flite is available; --sample fractions creates a math lesson. Captures stop the built-in source app before playback. Capture uses DemoHunter's current two-pass tour runtime and rrweb; it does not record pixels or invoke a speech provider. The capture destination must be new.

## Work with your agent

Select an element, then press **Edit** in its toolbar. You can also open the **Edit** panel and click an element. Drag to move it. Drag a corner to resize it; hold Shift to keep its proportions. Change text, text color, background color, font size, opacity, position, scale, width or height in the panel. Arrow keys move the selected element by one pixel (Shift: ten). **Hide** keeps its space; **Remove** closes the space. Find hidden elements in the element list, then choose **Restore** or **Reset edits**.

To rewrite text, double-click it on the canvas. An editor opens over the text in the same font, size and wrapping, with the text selected; playback pauses. The preview updates as you type. **Enter** saves, **Shift+Enter** adds a line break, **Esc** cancels and clicking outside saves. **Tab** saves and moves to the next text on the frame in reading order (**Shift+Tab**: previous). Studio edits the innermost element that holds the clicked text, so double-clicking a bold word changes only that word. Unchanged words keep their formatting and links. Double-click a recorded input to change the value it shows; the recorded typing no longer replaces it. A text edit applies to that element for the whole video. A warning appears when the new text no longer fits the original box. While you hover the canvas in the Edit panel, dashed outlines mark rewritten text.

The same controls work on recorded page elements, HTML scenes and overlays. Changes appear at once and save to `edits.json`. They apply wherever the element appears. The source recording and HTML stay intact. Undo restores saved changes. If an agent changes the project during an edit, Studio keeps your draft and asks you to apply it to the latest version or use the saved version. Export waits for pending element edits to save.

### Edit a drawn film

A scene that draws on the stage (`kit/stage.js`) is edited the same way. Every sprite, part, text, line and video on the stage is a layer. Click what you see: Studio selects the top layer that is opaque at that point. **Option-click** selects the layer behind it. Then drag it, resize it with a corner (it keeps its proportions; Shift frees them) or turn it with the round handle. Double-click a text to rewrite it. The Edit panel also has color and font size (texts and lines), rotation, **Delay** (the layer plays this many ms later), **Bend** (less or more of its bending, when it bends), **Bring forward** and **Send back**. The scene keeps its own motion. Your change lies on top of it for the whole scene, in the preview and in the export. To change how it moves, see below.

Give layers a clear `name` in the code: it is the name in Studio. Edits belong to that name. A film with an older copy of the kit must be updated first: `bun run studio kit <project-dir> --refresh-kit`.

### Edit how a part moves

Select a part of a scene. The strip above the timeline shows its moves at the scale of the scene, and the picture shows its path. This works for every layer of a drawn scene, however its code is written, and for elements with a CSS or Web animation.

- **When:** drag a move to start it earlier or later. Drag an end to make it slower or faster. The other moves stay where they are. An end holds on to the playhead and to sounds; hold Option to turn that off.
- **How:** in the Edit panel, **Speed** changes all its motion, **Amount** makes it move more or less, and **Starts and stops** makes a move softer or livelier.
- **One moment:** turn on **Only here** (`K`), go to the moment, then drag, turn or resize the part. That makes a pose; before and after it the part is as made. Drag its diamond to change when, press Delete on it to take it away.
- **The path:** drag a dot on the path to bend it there.
- **What goes with it:** when the code ties other parts to this one, "With it" names them and changes them too. Clear it to change one part alone. After you move a move, a button offers to move its sounds.

**Reset motion** takes all of it away, and ⌘Z undoes one step. Everything saves as `motion` in `edits.json`; the scene's code stays as it is, and the export shows the same as the preview. For a new action, a new joint or a feeling ("make it look tired"), click the move and write a note: your agent gets the part, its lines of code and the stretch of time.

### Edit the timeline

Drag a sound, music, an overlay or a camera move to another time. Drag its end to trim it, where it has a length (music that starts later still starts at its beginning). Drag the end of a scene to change its length: everything that starts after the scene moves with it, and what starts in a part that you cut off stays in the scene, at its end. A block holds on to the playhead and to other blocks; hold Option to turn that off, press Esc to cancel. Click a block (double-click a scene, or press Enter on a focused block) to see its name, start, length and volume in the Edit panel. A typed value is saved when you press Enter or leave the field. A longer scene does not slow down what it draws. **⌘Z** undoes each change.

Press `C` and click an element to add a **note** with its element and time. The selection toolbar has **Edit**, **Note** and **Copy for agent**. `V` returns to selection; double-click text to rewrite it in place. The editor has Edit, Notes, Script and Agents panels. Your agent can use the same saved overrides through MCP or project files.

### Agents inside Studio

The **Agents** panel runs your own Claude Code or Codex inside Studio, with no setup. Open the panel and your preferred agent starts in the demo's worktree, which is the repository checkout or linked worktree the demo lives in, so it works on that branch's files. The panel shows where it runs (folder and branch). The agent talks to Studio over the [Agent Client Protocol](https://agentclientprotocol.com). Studio hands the session its own MCP server, so the agent can use every DemoHunter tool on the demo you have open. Studio never asks for keys and never calls a model itself.

Pick the **model** (for example Opus, Fable, Sonnet or Haiku for Claude Code; your configured GPT models for Codex) and the **mode** (Manual, Plan, Accept edits…) next to the agent. The choices come from the agent itself and are remembered per worktree. Codex runs your own `codex` when it is on your PATH, so it matches your login, config and models; otherwise its bundled copy. **Terminal** opens the same agent in Terminal, in the same worktree, with Studio's tools and the chosen model.

If an agent isn't signed in, the panel says so where it happens and offers **Sign in…**. That opens Terminal with the agent's own sign-in (Claude Code's `auth login`, `codex login`). Then press **Start again**. Folders the desktop app hasn't trusted don't start agents, because agents run code there; the panel offers **Trust this folder…**.

Each message carries Studio's view: the time on screen, the selected element and any notes you send, shown as chips under your message. Replies, plans and tool calls stream into the panel. The agent asks before running its own tools or changing the demo: approve or deny from the card in the thread (the tab shows a yellow dot while it waits). DemoHunter tools that only read the demo don't ask. **Stop** cancels the current turn. One agent session runs per worktree and agent kind; it stops when Studio closes.

Notes have **Send to agent**. Turn on **Send new notes to … automatically** under the composer to hand every new note to the agent as you add it. These preferences live in `.demohunter/studio/agents.json`, which is git-ignored. Replies render Markdown (built as page elements, never as HTML, so nothing an agent writes can run). Tool calls fold into one line per turn, and a turn that changed the demo ends with a receipt: what changed, **Review** and **Undo**. Drag the panel's left edge to make it wider (double-click resets it). **Changes**, next to the agents, lists what every agent changed by turn, including agents you connect yourself (below).

### Connect an outside agent

**Connect agent** shows the exact `claude mcp add …` and `codex mcp add …` commands (or JSON for other clients) for one server per repository. It edits the demo you have open in Studio (or one the agent names with `project`), plus the prompt to start with. No agent settings are changed automatically.

Each note shows its stable comment ID. Click the ID to copy it, use **Copy link** to copy a link to that exact note, or use **Copy for agent** to copy the note, replies, ID, link and element context. Double-click the note text to copy the same agent context. These actions stay available after replies and resolution. Canvas, timeline and note-card pins open the matching note. Your agent can pass a copied link or comment ID to MCP `resolve_reference`.

While an agent works, Studio shows it from real activity records only: the title bar pill, a target outline on the canvas (a light scan while it reads, a marching outline while it edits, a short settle when it is done, red when a call fails), stripes on the scene it changes and a checklist of tool calls in the related note. Your playhead and selection never move unless you press **Show on canvas**. Notes show their state: open, agent working, agent replied, resolved.

**Changes** in the Agents panel groups tracked agent changes into turns (one MCP session without a long pause) with a readable change list. **Undo turn** undoes the newest turn in one locked step and refuses to overwrite later direct-file edits.

```sh
bun run studio mcp            # the workspace; follows the demo open in Studio
bun run studio kit .demohunter/replays/my-demo --mood calm
bun run studio resolve .demohunter/replays/my-demo '<copied-element-link>'
bun run studio contract
```

An MCP agent can inspect selection/HTML/styles, edit elements, clips/camera/highlights/animations, add HTML intro/outro scenes and overlays, music and sound effects, handle comments, edit/regenerate narration, render screenshots and contact sheets, and undo. Direct file changes refresh too, but cannot be attributed to an agent automatically.

## Scenes, music and sound

Intros, outros and chapter cards are HTML pages in the demo's `scenes/` folder, placed in the timeline like clips; overlays sit on top of the recording. Studio drives every animation from the timeline, so preview and export are frame-exact. `lift` copies a real element of the recording (a card, a button) into `scenes/lifts/` (a revision-checked scene-file write, like `write_project_file`; MCP `lift_element` takes `expectedRevision`) so an overlay can pick it up from the page, bring it to the camera and animate it while the page blurs behind it. `kit` adds the scene helper (`scenes/kit/motion.js`) and a generated, license-free score with sound effects in the same key; the timeline's Sound track shows the music bed and every effect, including sounds a scene declares. Export mixes narration, music (ducked under the voice) and effects and normalises loudness to −16 LUFS. It renders in parallel (one browser per four cores, up to four; `--workers` to change) and joins the segments without re-encoding: a 67 s 1080p film exports in under 30 seconds.

The kit's `motion.js` lists its helpers at the top. Three help with films: `fitText(element, {max, min})` sets and returns the largest font size (px) at which the text fits the element's box (measured again once fonts load); `readTime(text)` gives the milliseconds a line must stay settled to be read (500 + 300 per word, at least 800); `kenBurns(element, {from, to, at, dur, easing})` is a seekable pan and zoom (`from`/`to` are `{x, y, scale}`; without `dur` it runs to the end of the scene).

The [agent skill](../../.agents/skills/demohunter-replay/SKILL.md) and each new project's AGENTS.md explain file editing. The browser holds the last valid preview through partial writes. UI/MCP edits check revisions. Narration cards autosave and preserve same-field conflicts for an explicit choice.

## Narration and export

Edit transcript cards, see real waveforms, and regenerate a segment or all speech. Voice settings and timing live in project.json and narration.json (or go through your agent). Each segment's speech is its own file, `audio/<segment-id>-<key>.mp3`, so one line can be found, played or replaced on its own; export stitches them. Old speech is marked stale and suppressed. Provider settings live in project.json. API keys: add each one once under **Speech keys** (on the Demos page, or in the Script tab of any demo); every demo, `studio narrate` and the MCP `regenerate_narration` tool then use it. Studio keeps keys in the macOS Keychain (service "DemoHunter Studio"); on other systems, or when `DEMOHUNTER_SPEECH_KEYS_FILE` names a file, in `$XDG_CONFIG_HOME/demohunter/speech-keys.json` (default `~/.config/demohunter/`), readable only by you. A saved key is used before `OPENAI_API_KEY` / `ELEVENLABS_API_KEY`, which still work. Narration reads a key only when a segment is not cached; the dialog reads saved keys when you open it. Studio never shows a saved key again (only its last four characters) and lets only this computer change keys. Studio keeps `OPENAI_API_KEY` from the coding agents it starts (Codex would sign in with it), so agent narration with OpenAI needs a saved key. Synthesis reuses DemoHunter's validated cache (`<workspace>/.demohunter/cache` by default, or `--cache-dir`); complete cache hits work offline. Sample flite audio is clearly labeled.

Playback waits for active speech to load before advancing the timeline. Small audio timing differences use a gradual speed correction; timeline seeks reposition speech once. Removed or stale speech stops immediately. If the browser blocks audio, click Play again to retry.

```sh
bun run studio narrate .demohunter/replays/my-demo --fit
bun run studio export .demohunter/replays/my-demo \
  --output .demohunter/exports/my-demo --fps 24 --strict-audio
```

Or choose **Export video** in the editor (24 fps; missing speech is left silent). Both routes render the saved replay through the same player and produce video.mp4, captions.vtt, captions.json and a checksummed manifest.json. The source app is not revisited. Current speech is mixed; stale/draft speech is omitted unless --strict-audio makes that an error. Captions still carry the current script. Export refuses existing destinations and cancels if project content changes mid-render. Preview and agent inspection can continue. Exporting frames takes time; ordinary editing/preview does not encode video.

[CI example](ci-example.yml) documents capture → optional narration → export. CI can export a committed portable capture without running its original app. Upload/publish artifacts using your own pipeline; Studio never publishes automatically.

## Contract and boundaries

New recordings store their immutable DOM, assets and element index in one
`capture.dhcapture` ZIP file. Keep edits, narration text, comments, overrides and
scene code as normal Git files. Inspection HTML is generated on request.
Migrate an existing project with `bun run studio pack <project-directory>`.
This preserves its capture identity and edits; it does not record the app again.

For shared repositories, track `**/capture.dhcapture`, project audio and master
video files with Git LFS. Commit the generated `.gitattributes`. Install Git LFS
on collaborators' machines and use `git lfs pull` after checkout; CI jobs that
render demos must fetch LFS objects too. LFS is optional for local projects.
Keep runtime state and export working directories ignored. Publish the chosen
video encode through the website's normal asset pipeline. Do not mark all scene
and edit files as generated: these files need readable diffs.

[Format and protocol](FORMAT.md) fixes filenames, identity, time semantics, revision rules and compatibility; [JSON Schemas](schemas/) support tools. [Architecture](ARCHITECTURE.md) describes the browser/service/storage boundaries and the desktop/hosting path.

This is an application workspace under apps/studio. The macOS desktop app (apps/desktop, alpha) wraps the same service in an Electron window; its workflow builds an unsigned Apple-silicon app on each push and publishes a GitHub pre-release only when run by hand. The local service has no account/auth layer; use localhost or a trusted private network. Hosting with multiple users requires authorization and tenant scoping. Studio answers only loopback host names (DNS-rebinding guard) unless started with an explicit `--host`. Scene pages are project code and run their scripts; `--restricted` (used by the desktop app for folders you haven't trusted) renders them without scripts. Captured assets are served as inert data and the replay player ships with Studio, never from a project folder.

Replay captures visible DOM rather than the JavaScript heap/backend. Original app scripts do not execute. Text edits do not recompute calculations. Captured HTML does not identify original React/HTML source unless the app supplied provenance. Refs survive edits, not recapture. HTML/SVG work best; canvas/WebGL, cross-origin frames and native media have fidelity limits. Captured assets have a 10 MB resource limit. Text the tour types is recorded as shown; fields that look secret are masked (passwords, one-time codes, card fields, names like token or API key, and anything inside `data-dh-mask`). Keep demo data appropriate for sharing.

Clips use source milliseconds; effects use output milliseconds. Speech follows clip IDs. Fitting speech extends holds and does not move absolute effects. Source dimensions stay fixed; camera zoom does not reflow. A camera window that starts where the one before it ends travels from that framing to its own and does not return to the full frame between them. Space plays, arrows seek, Escape exits selection, Focus enlarges preview.

## Check

```sh
bun run test:studio
bun run typecheck:studio
bun run test:desktop      # macOS (or Linux with a display): Electron end-to-end tests
bun run build
```

The application uses skipLibCheck for rrweb ambient declarations; application code stays strictly checked. Restart the service after changing application source; recording files refresh automatically.
