# A film from pictures

The person gives you images: paintings, photographs, drawings, scans, product shots. You make them act. This is not a slideshow with slow zooms. You cut the pictures into parts, rebuild what was behind them, put the parts at different depths in front of a real camera, and animate the parts as a puppet animator does.

Read this first, then `stage.md` (the code) and `acting.md` (how things move). `blender.md` is only for a shot that needs real 3D.

Contents: 1 Look · 2 The idea · 3 Shots · 4 Cut · 5 Plates · 6 Build one shot · 7 Join the shots · 8 Sound · 9 What makes it look cheap · 10 Order of work

## 1. Look at every picture first

`bun run studio image <dir> add <files…> [--credit "<source and licence>"]`, then `image <dir> view <picture>` for each. The view has a grid in **source pixels**: all numbers you write later (boxes, pivots, pins) are read from it. Use `--box x,y,w,h` to look closer.

Write for each picture, in `PLAN.md`:

- **What wants to move.** Find the stored energy: the arm that is up, the wave before it falls, the hat already in the air, the wheel, the hair, the flame. A picture is one frozen moment of an action. What came 2 s before it, and what comes 2 s after?
- **What holds still.** The ground, the mountain, the wall. Movement is visible only against rest.
- **Which way things go.** Gaze, wind, slopes, light. Motion that goes against the drawn direction looks wrong.
- **How it is made.** Ink line, oil, halftone, silver print, studio photo. The motion belongs to the medium: a woodcut moves like cut paper, a studio photo like an object under a light.
- **What the pictures share.** A colour, a shape, a direction, a thing. That is your cut from one to the next.

## 2. One idea that joins them

Do not show the pictures one after the other. Find one thing that goes through all of them and that the viewer follows without words. Write three, choose one:

- **A traveller.** One small thing (a hat, a bird, a ball, a spark, a letter) enters every picture and leaves it for the next.
- **A force.** Wind, light, water, music or time starts in picture 1 and grows until the last.
- **One event.** All pictures are the same moment seen from different places.
- **A machine wakes up.** Parts start one by one, each starts the next, then all run together, then stop.
- **Into the picture.** The camera falls through a detail of one picture into the next.

**Go through the picture, do not start from it.** The strongest moment of such a film is when all moving parts arrive, together, exactly where the artist put them. The world stops for 0.7–1.1 s, the viewer recognises the picture, then it goes on. So start each shot *before* the picture and end it *after*. §6 has the code.

Never write facts about a picture that you did not get from the person or a named source.

## 3. Shots

3–6 pictures make 25–50 s. One picture can give two or three shots (wide, detail, reverse angle in depth); six pictures do not need six equal shots. Vary the length: 3 s, 9 s, 5 s, 11 s. For each shot write: start state → cause → action → the picture → what goes on → exit. If a shot has no cause and no change, it is a slideshow page; cut it or give it one.

## 4. Cut the parts

`bun run studio image <dir> cut <picture> <part> …` writes a transparent part and a look at it on magenta. **Open the look every time.** A bad cut cannot be animated away. For the edge close up: `image <dir> view <picture> --part <part> --box x,y,w,h`.

| The part | Use |
| --- | --- |
| An object, person, animal | `--box x,y,w,h` close around it (margin under 5%). Several `--box` make one part. |
| The model takes too much or too little | `--point x,y` on it, `--not x,y` on what is wrong, `--level small\|large` |
| Flat colour shapes (print, poster, logo) | `--outline "x,y x,y …" --colour #rrggbb [--tolerance 12]` or `--dark` / `--light` |
| A drawn thing cut as lines only | add `--solid`: it fills what the line encloses |
| Land, sea, buildings against sky | `image <dir> depth <picture>` first, then `--near 40` or `--far 30` |
| Plain ground shows through a handle or between legs | add `--drop #rrggbb` (the ground's colour from `view`) |
| A corner is missing, or a crumb is left | `--add "x,y …"`, `--erase "x,y …"` |
| A region of water, cloth, ground | `--outline "…" --no-model` |

`confidence` under 0.5: the box is too wide or the part is not one thing. Say what you want with points.

**Cut what moves on its own, and only that.** For a figure: body, plus each limb that must travel far. A small bend needs no cut (`chain` and `pins` bend a whole part). Cut a limb with 20–40 px of extra material under the joint, so the joint does not open. Everything that stays in place stays in the plate.

`image <dir> parts <picture>` shows all parts in one image. Do this before you animate.

## 5. Plates: what was behind

`image <dir> plate <picture> [--without a,b] --as <name>` removes parts and fills the holes. Look at the plate alone: it must read as a real picture with nothing missing.

- **Work from front to back.** Remove the front part, then cut the next one with `--from <that plate>`, then remove that one too. Then each layer is whole behind the layer before it.
- The fill took the wrong material (sky in the water): `--like x,y,w,h` copies only from the area that you point at. With a part name it is for that hole only: `--like dog:x,y,w,h --like cat:x,y,w,h`. `--no-model` copies only the texture of the picture itself: try it when the model fill looks soft.
- **Where two cut things touch** (a paw on a clock), a gap of some px shows on a dark set. Cut the upper one, make the plate, and cut the lower one `--from` that plate, so that it goes on under the upper one; `--grow 3` on the upper one helps.
- A part that only trembles 5 px needs no perfect plate. A part that flies away does.
- Shadows on the ground belong to the thing: cut them with it, or remove them and use a layer `shadow`. To remove a soft shadow, cut a second part around thing and shadow (`cut <picture> smudge --outline "…" --no-model`), then `plate --without smudge`. `--grow` alone leaves the grey.

## 6. Build one shot

```html
<!doctype html><html><head><meta charset="utf-8"><meta name="demohunter:duration" content="9000"></head>
<body style="margin:0"><script type="module">
import { createStage } from "./kit/stage.js";
import { E, track, springs, between, chain, sway, mix } from "./kit/move.js";

const PRINT = 5200, HOLD = 900;                         // the picture itself
// 0 while the picture stands still, 1 away from it: multiply every wobble by it.
const free = (ms) => ms < PRINT ? 1 - between(ms, PRINT - 700, PRINT) : between(ms, PRINT + HOLD, PRINT + HOLD + 700);

const stage = createStage({ background: "#e9dcbd", fov: 34 });
const p = await stage.picture("images/orchard", { focus: [0.5, 0.5] });
const back = p.plate("clean", { depth: -500 });         // everything that stays
const tree = p.part("tree", { depth: -40, deform: sway({ from: [900, 2300], to: [1100, 300], amount: (ms) => 26 * free(ms) }) });
const boy = p.part("boy", { depth: 120, pivot: [1650, 2380], shadow: { x: 8, y: 14, blur: 16, opacity: 0.25 } });
const arm = chain([[1700, 1700], [1820, 1560], [1930, 1390]], { reach: 90 });
boy.deform = arm;
const reach = springs([[0, 0], [2600, -0.35], [3000, 1], [PRINT + HOLD, 1.25]], { settle: 900, bounce: 0.3 });

stage.play((ms) => {
  const r = reach(ms);
  arm.bend([-38 * (1 - r), -22 * (1 - r)]);             // r = 1: as in the picture
  boy.rotation = -5 * (1 - r);
  stage.camera.z = track([[0, 420], [PRINT, 0, "inOut"], [PRINT + HOLD, 0], [9000, 380, "in"]])(ms);
  stage.camera.x = track([[0, -120], [PRINT, 0, "inOut"], [PRINT + HOLD, 0], [9000, 90, "in"]])(ms);
  Object.assign(stage.look, { paper: 0.3, grain: 0.1, vignette: 0.25 });
});
</script></body></html>
```

- **Rest = the picture.** Every value 0 (scale 1) gives the source picture at any depth. Write each motion as "away from rest", and it lands exactly.
- **Depth.** Spread layers over 400–1200 px: far sky −600, ground −300…0, figures 50–200, foreground 250–500. Then a camera move of 200–500 px in `z` and 80–200 px in `x` shows real space.
- **Keep the camera inside the picture.** Layers go on mirrored past the picture's border for 20–30%; wider moves show it. Come closer (`camera.z` > 0) before you move sideways.
- **Life in the background.** Sky or water that streams: `plate.flow = flow([...])`. Grass: `field`. Leaves, dust, spray, rain, sparks: `stage.particles`.
- **Light.** Photographs of objects: `lit`, `shine`, and a `stage.light` that travels. It is the cheapest strong effect on metal, glass and skin.

Tune with `sheet <dir> --at …` at 6–12 times across the shot, then read `measure` (`look-at-it.md` §5).

## 7. Join the shots

Cut on motion: the thing leaves frame right at speed and enters the next picture from the left at the same speed and size. Or let the shot's own material cover the frame: paper, spray, mist, a wing, a flash of light. Use one kind of transition for the film, two at most. A crossfade between two full pictures is a slideshow.

Camera speed must match at the cut: end with `"in"` (accelerating), start the next with `"out"`.

## 8. Sound

`references/sound.md`, plus the world: `bun run studio sound <dir> wind --seconds 9 --force "0:0.1 2.8:1 5.2:0.05"` makes a bed that follows the picture's own curve. When the world stops at the picture, stop the wind too; one bell or silence there is stronger than music. `studio kit … --hits 5200,13700` fits the score's bars to the moments that you name; move the moments the last 100–200 ms to the bars it prints.

## 9. What makes it look cheap

- The whole picture zooms, nothing in it moves.
- Everything moves all the time, with the same sine. Give each thing its own period, and rest.
- Parts slide without weight: no anticipation, no overshoot, no delay between body and cloth.
- Cut edges: halos, a hard border, a second copy of the thing in the plate. Fix the cut, not the motion.
- Glow, particles and lens effects over a weak action.
- One bend over a whole figure. It pulls the parts beside it: see "stretches like rubber" in stage.md.
- Stretched faces. Bend at joints; turn heads by 3–8 degrees at most.
- A camera that never stops, or stops at the same time as everything else.
- Text over the picture that says what the picture shows.

## 10. Order of work

1. Look at all pictures. Write the idea, the shots and each shot's before → picture → after.
2. Make **one** shot complete: cuts, plates, motion, camera, look. Take the most difficult one. If it is not beautiful, the plan is wrong; change it now.
3. Make the other shots rough, all at the right length. Look at the whole film.
4. Refine the motion (`acting.md`), then the joins, then light and look.
5. Sound. Export with `--motion-blur 8`; use 16 if a fast thing shows separate copies of itself. Look at the exported file, also at its fastest frames.
