---
gsd_state_version: 1.0
milestone: v1.0
milestone_name: milestone
status: milestone_complete
stopped_at: v1.0 archived; no active milestone
last_updated: "2026-10-15"
last_activity: 2026-10-15 -- Final Studio review; full deterministic suite and delivery checks passed
progress:
  total_phases: 6
  completed_phases: 6
  total_plans: 24
  completed_plans: 24
  percent: 100
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-04-14)

**Core value:** Developers can turn normal Playwright automation into portable narrated demo assets locally, without depending on a hosted backend.
**Current focus:** No active milestone

## Current Position

Phase: none — milestone archived
Plan: none
Status: v1.0 complete
Last activity: 2026-11-19 - Completed quick task 261119-luj: Studio speech keys
Progress: [██████████] 100%

## Performance Metrics

**Velocity:**

- Total plans completed: 24
- Milestone plans completed: 24/24
- Total execution time: approximately 6 days from kickoff to archive

## Quick Tasks Completed

| Date | ID | Task | Summary |
| --- | --- | --- | --- |
| 2026-12-23 | 261223-rea | Ready to merge | Three independent reviews (Studio editing, engine, security) and a second review of the corrections; all real findings corrected with regression tests. |
| 2026-12-23 | 261223-story-and-animation-skills | Add installable film craft skills | Added creative-directions, film-storytelling, animation-craft and anti-slop with sources, a card draw tool, a plugin marketplace file and tests; Studio installs them and the film skill uses them. |
| 2026-12-23 | 261223-lay | Edit drawn films in Studio | Stage layers are editable elements (move, turn, text, order, delay, notes, agents); drag and trim on the timeline. Tests pass; typecheck clean. |
| 2026-12-22 | 261222-max | Characters and lab | `studio lab` (optional local models, Mac first), `studio actor` (picture → 3D character with skeleton and faces), `studio motion`, `kit/actor.js`, `image draw`/`swap`, `sound make`/`voice`/`listen`, stage grade (LUT, halation, lens), `export --master`, new skill reference. Tests: studio 259, packages 283, desktop 7 pass; typecheck clean. |
| 2026-12-22 | 261222-ani | Films from images | `studio image` (cut parts, rebuild plates, depth; local models), WebGL stage and motion kit, `studio shot` (Blender), `studio measure`, `studio sound`, `kit --hits`, motion blur, exact video frames, more than 16 WebGL scenes, four new film skill references. |
| 2026-11-19 | 261119-luj | Studio speech keys | Speech keys dialog (Demos page, Script tab): OpenAI/ElevenLabs keys saved once in the macOS Keychain (0600 file elsewhere), used before the environment by editor, `studio narrate` and MCP. Key read only on cache miss; never in responses, argv, child env or MCP. Loopback-only JSON routes. Security review: no HIGH/MEDIUM, one LOW fixed. Critical review (no blockers; all fixed). Tests: 519 pass + desktop 7 pass; typecheck clean. |
| 2026-11-17 | 261117-flm | General film tools for agents | `studio new` (scene-only film on a blank v2 capture, kit, starter scene, PLAN.md), `studio sheet` and MCP `get_film_sheet` (labelled contact sheets; default sheet of a 2-minute film about 2.5 s), kit `fitText`, `readTime`, `kenBurns`. New → edit → sheet → export of a 116.5 s film: 1920x1080 export 30 s, 1080x1920 19 s. Tests: studio 190 pass, desktop 7 pass; typecheck clean. |
| 2026-11-17 | 261117-spd | Studio speed fixes | Eight measured fixes: incremental library scan (cold 2,341 -> 271 ms), warm renderer and visual-key thumbnails, lazy capture reads, HTTP caching and smaller bundles, one seek per action, lighter frame loop, 304 polls, parallel desktop start. `useVirtualDom` and `checkoutEveryNms` not adopted (replay correctness). Tests: studio 178 pass, desktop 7 pass. |
| 2026-11-17 | 261117-m45 | Product assessment research | Measured causes of Studio slowness, comparison with open-source video tools, four Rust spikes with prototypes, and a work plan in `thoughts/research/2026-11-17-product-assessment/`. Verdict: TypeScript fixes first, no Rust now. Documents only. |
| 2026-10-20 | 261020-l51 | Capture bundles and BYOK Git LFS migration | Studio v2 ZIP captures; v1 pack migration; frozen refs and edits preserved. Full verify: 467 passed, 1 skipped; final focused checks pass. BYOK film: 6,900 to 77 files; PR 99 files. Fresh LFS clone and full 1080p30 export verified. |
| 2026-10-16 | 261016-moj | Restore direct element editing | Research/plan/implement loops: drag, resize, text/colors, hide/remove/reset, scene targets, disk autosave, revision-safe conflicts and undo. Full verify: 369 passed, 1 skipped; final browser regression and typecheck passed. |
| 2026-10-20 | 261020-jl7 | Restricted library never runs git status | Security fix: untrusted desktop folders ran `git status` (a repository clean filter) in the main or sibling worktrees before they were restricted. LocalLibrary now restricts all listed worktrees and skips git status; regression test. |
| 2026-10-16 | 261016-exp | Faster Studio export | Parallel chunked rendering in new-headless Chromium, JPEG frames, still-frame reuse, one-pass loudness prepared during render: 67 s 1080p30 export 482 s → ~23 s. 66 Studio tests pass. |
| 2026-10-16 | 261016-dsk | Desktop app | Electron shell with icon, welcome/loading/error pages, window memory, single instance, Dock drop, `.app` bundle builder; 4 Electron e2e tests pass. |
| 2026-10-17 | 261017-wtl | Worktree libraries | Repository roots list every git worktree (sidebar with branch/changes); agent session follows the demo's worktree; library no longer rebuilds every poll (no flicker); pinned Bun, export Open/Show in Finder, review fixes. |
| 2026-10-17 | 261016-txt | Inline text editing | Double-click text on the canvas to rewrite it in place (whole video, formatting kept, form values, overflow warnings, Tab navigation). |
| 2026-10-17 | 261017-rdy | Alpha readiness review | Three review→fix rounds (security, correctness, UI, hygiene); downloadable desktop alpha via GitHub pre-release; PR labelled alpha. |
| 2026-10-17 | 261017-agt | Agents inside Studio | Claude Code/Codex run in the demo's worktree over ACP with Studio's MCP attached; chat, approvals, Send to agent / auto-send notes; scripted-agent + headless UI tests; real Claude smoke passed. |
| 2026-10-20 | 261020-agx | Agents work on first run | New Codex adapter (own codex, current models), model/mode pickers, start on panel open, Trust/Sign in/Terminal in the panel, error notices in the thread; real Claude + Codex verified through the UI. |
| 2026-10-16 | 261016-lft | Lift and commercial kit | Lift real UI out of the recording into scenes, overlay backdrop, kit show.js (liftShow, click-safe cursorClick, flip) with browser regression test, demohunter-commercial skill. |
| 2026-10-15 | 261015-mot | Motion scenes, music and sound | HTML intro/outro scenes and overlays seeked per frame, music/SFX with ducking and −16 LUFS export, procedural score kit, workspace MCP following the open demo; OAIZ docs launch film exported. Studio tests 63 passed. |
| 2026-10-15 | 261015-nsz | Final Studio review and delivery | Fixed undo across direct-file edits and accurate agent activity labels; full suite 322 passed, 2 skipped; builds, typechecks and publish dry-run passed. |
| 2026-10-15 | 261015-ms5 | Clear comment IDs and agent links | Copy ID/link/context in every note state; MCP comment resolution and reliable canvas/card/timeline pins. Studio: 22 passed; typecheck passed. |
| 2026-10-15 | 261015-onc | One Studio command | `bun run studio [workspace]` always opens the full library; removed `open`, `library` and the `replay` alias. Studio tests 21 passed. |
| 2026-10-15 | 261015-smp | Simplify the Studio surface | Studio as a window onto code-made demos: removed recording, filters, find/replace, manual edit, Element/Timing panels, Keep/follow and export options (~2,750 lines). Fixed font bundling, stuck render queue, example ports. Full suite 317 passed, 1 skipped. |
| 2026-10-15 | 261015-hrx | Implement the proof-desk Studio design | Paper design in apps/studio: attributed agent history, undo by turn, git status, local fonts, scene thumbnails, timeline, Notes/Script/Agent panels, agent motion, repo library. |
| 2026-10-15 | 261015-fpz | Simplify Studio around preview and comments | Paper-inspired canvas-first editor, contextual controls, simpler library, comment-to-agent handoff and updated skill. Fixed blank renderer/posters and library back navigation. Full suite: 312 passed, 2 skipped; build/typechecks passed. |
| 2026-10-15 | 261015-er8 | Productize local-first Studio | Promoted apps/studio with recording library, versioned format/schemas, real MCP activity, isolated project routes and UI/CI MP4 export. Full suite 312 passed, 2 skipped; final Studio suite 17 passed. |
| 2026-10-15 | 261015-dey | Build agent-native replay Studio | Added real MCP, stable element links/HTML provenance, comments, animations, revision-checked undo, conflict-safe narration editor and realistic narrated invoice capture. Replay: 13 passed; build/typecheck and affected E2E reruns passed. |
| 2026-10-15 | 261015-cqj | Prototype editable DOM replay and live file editor | Added isolated real DOM capture, local playback/editor, agent-editable project files and skill, narration regeneration/cache reuse, and source-independent math demo. Full suite: 303 passed, 2 skipped. |
| 2026-09-02 | 260902-m9p | Align documentation and licensing with OAIZ Labs | Named OAIZ AB in license and package metadata, moved public links to `oaiz-io`, shortened the README, separated current docs from historical plans, and added contribution and security guidance. |
| 2026-06-12 | 260612-jackson | Generate DemoHunter GitHub demo | Added a root DemoHunter tour for the GitHub README and example source flow, regenerated it with ElevenLabs Bella narration, and exported a 1.10x `video-1.10x.mp4` at 25.08 seconds. |
| 2026-06-12 | 260612-frj | Implement automatic ElevenLabs narration continuity | Added automatic adjacent narration context for compatible ElevenLabs clips, serialized `previous_text` and `next_text`, skipped unsupported `eleven_v3` stitching, and verified with focused tests, typecheck, and full verification. |
| 2026-06-11 | 260611-lsi | Review and fix natural text entry implementation until clean | Ran full verification and iterative subagent review, added strict type-text replay events, hardened runtime validation, preserved sleep-only type compatibility, and added SDK/CLI consumer declaration fixtures. |
| 2026-06-11 | 260611-l8l | Add natural text entry API for narrated typing | Added `typeText` inside `narrateWhile` with deterministic paced Playwright typing, replay timing support, public types, docs, and focused runtime/replay/type tests. |
| 2026-06-11 | 260611-kc0 | Fix TTS language review findings | Normalized narration language in core/provider requests, added config-level language fallback coverage, clarified ISO 639-1 docs, and reran review plus full verification. |
| 2026-06-11 | 260611-jyk | Make narration language explicit and not env-driven | Updated starter/getting-started guidance to use explicit `tts.language` or per-call `language`, and added regression coverage proving `DEMO_LOCALE` does not influence TTS language. |
| 2026-06-11 | 260611-j3z | Add configurable narration language for OpenAI and ElevenLabs TTS | Added `tts.language` and per-call `language` overrides, mapped ElevenLabs to `language_code`, steered OpenAI through voice instructions, included language in cache identity, and updated docs/tests. |
| 2026-05-26 | 260526-jmt | Add ElevenLabs live integration test | Added a gated real ElevenLabs synthesis test that verifies cache persistence and offline cache reuse after removing `ELEVENLABS_API_KEY`. |
| 2026-05-26 | 260526-hky | Add ElevenLabs TTS provider support | Added configurable ElevenLabs narration with provider defaults, per-call voice/model/format/settings overrides, cache-keyed provider options, docs, and tests. |
| 2026-05-20 | 260520-hgz | Add npm propagation retry to release traceability verification | Added a bounded retry around `npm view demohunter@$VERSION version` so final release verification tolerates brief npm propagation lag after publish. |
| 2026-05-20 | 260520-h5r | Fix release workflow for npm trusted publishing | Switched the release workflow to Node 24 tokenless npm trusted publishing and added existing-tag recovery so `bump=current` can publish the already-tagged `v0.1.1`. |
| 2026-05-20 | 260520-ggc | Fix release version bump workspace protocol failure | Added `--workspaces=false` to the release workflow `npm version` step so npm bumps only `packages/cli` instead of failing on Bun `workspace:*` dependencies. |
| 2026-05-20 | 260520-c80 | Fix GitHub/npm release traceability | Made the release workflow idempotently validate and create matching npm versions, git tags, GitHub releases, and release-body traceability links. |
| 2026-05-19 | 260519-ql8 | Implement GitHub issue #5 | Added `narrateWhile` timed narration choreography, replay timing support, caption span timing, docs, and skill guidance. |

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table.

### Pending Todos

None yet.

### Blockers/Concerns

None yet.

## Session Continuity

Last session: 2026-04-14T10:14:45+02:00
Stopped at: v1.0 archived; define next milestone when ready
Resume file: .planning/PROJECT.md
