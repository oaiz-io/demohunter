# Bringing in a film made in React or Remotion

A film already written as React components (for example a Remotion composition) opens in Studio
without rewriting it. Studio needs each frame to be a pure function of time, and a React film
whose components take the frame as input already is. You add a scene page that renders the film
at the frame Studio asks for. The film's own source stays the single source of truth: change the
components, rebuild the page, and Studio refreshes.

## The scene page

Studio calls `window.demohunterScene.seek(localMs)` on every frame and takes the picture straight
after the call returns. So the page must render synchronously:

```tsx
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

const root = createRoot(document.getElementById('film')!);
let current = -1;
const render = (frame: number) => {
  if (frame === current) return;
  current = frame;
  flushSync(() => root.render(<FrameProvider value={frame}><Film /></FrameProvider>));
};
const frameAt = (ms: number) => Math.min(to - 1, from + Math.floor((ms * FPS) / 1000 + 1e-6));
render(from);
window.demohunterScene = {
  seek: (ms) => render(frameAt(ms)),
  ready: fontsLoaded, // Studio waits for this, document.fonts and <img> before the first frame
};
```

- Render with `flushSync`; a normal `root.render` paints a frame late.
- Images used only from CSS (`mask-image`, `background-image`) are not in `document.images`:
  decode them and add them to `ready`.
- Studio pauses and seeks CSS and Web Animations itself; React films usually have none.

## Remotion

Bundle the page with esbuild and alias the two Remotion modules the film imports to small local
modules, so the same components run without Remotion's player:

- `remotion` → a module with `useCurrentFrame` (read from your `FrameProvider` context),
  `useVideoConfig`, `AbsoluteFill` (an absolutely positioned flex column `<div>`), `Img` (`<img>`),
  `staticFile` (a URL beside the bundle under `scenes/`) and `Html5Audio`/`Audio` returning
  `null` (the sound is the project's track, below). Add only what the film imports; an import that
  is missing fails the build, which is what you want.
- `@remotion/fonts` → `loadFont` with `FontFace`, added to `document.fonts`.

Copy the files the film loads through `staticFile()` beside the bundle.

## Clips and sound

- One scene clip per scene of the film, each a small page with the scene's first and last frame
  (`data-film-from`/`data-film-to` on `<html>`), all loading the same bundle. `durationMs` is
  `frames × 1000 / fps`. The clips must cover every frame once.
- A finished mix is one `audio.music[]` item over the whole film with `volume: 1`,
  `fadeInMs: 0`, `fadeOutMs: 0` and `duck: 1` (no ducking, there is no Studio narration). Copy the
  file into the project's `audio/`.
- Write a build script that regenerates the bundle, pages, `clips` and the master track from the
  film's own timeline, and keeps every other part of `edits.json` (notes, overrides, overlays).

## Check it

Export at the film's frame rate and compare with the film's own render: frame count, SSIM per
frame (`ffmpeg -lavfi ssim`) and the audio offset. A faithful import matches frame for frame;
anything else is a bug in the page, not in Studio.
