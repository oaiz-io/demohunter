# Summary: skills for story, animation, creative directions and anti-slop

Done.

- `skills/`: `creative-directions` (with eleven decks of cards and `draw.mjs`), `film-storytelling`, `animation-craft`, `anti-slop`. Each has its sources and their limits.
- Install: `npx skills add`, the Claude Code plugin `film-craft` (`.claude-plugin/marketplace.json`), and Studio's skill install. The desktop package includes them.
- `demohunter-film` points to them. Its list of "banned defaults" is now a list of defaults to keep with a reason, change or remove.
- Tests: `tests/skills/film-craft-skills.test.ts`; Studio's install tests.
- Research and the test of the skills: `thoughts/research/2026-12-23-story-and-animation-skills/`.

Not done: `npx demohunter add-skill` still installs only the tour skill, because it ships in the npm package. The public install commands work only after a merge to `main`.
