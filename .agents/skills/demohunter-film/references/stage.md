# The stage: code reference

`scenes/kit/stage.js` (layers, camera, light, particles) and `scenes/kit/move.js` (motion). Both come with `studio new` and `studio kit`. Read the head comment of each file for more. Everything is computed from `ms`; every frame starts again from the values that you gave before `play()`.

Contents: 1 Stage · 2 Layers · 3 Layer properties · 4 Bend and flow · 5 Particles, lines, text, film · 6 Camera, light, look · 7 Motion functions · 8 Recipes · 9 If it goes wrong

## 1. Stage

```js
const stage = createStage({ background: "#101318", fov: 34 });   // size of the page; background "transparent" for overlays
const p = await stage.picture("images/lake", { fit: "cover", focus: [0.5, 0.4] });
stage.play((ms) => { … });                                       // set only what differs from rest
```

If the page loads data before `createStage()`, give the load to `hold()`: `const data = await hold(fetch("data.json").then((r) => r.json()))`. Studio then waits as long as it takes; without it, 4 seconds.

`picture` options: `fit` "cover", "contain" or a number (stage px for one picture px); `focus` the point (0–1) that is centred; `x`, `y` move it **from there**; also `z`, `scale`, `rotation`, `rotX`, `rotY`, `opacity`, and `pivot` in stage px. The object that it returns has the same properties: move it and all its layers move. `p.toStage([x, y])` and `p.fromStage` change between picture px and stage px, with the `x y scale rotation` that the picture has at that moment. `p.info` is `picture.json`.

Several pictures can be on one stage. HTML text above the canvas is fine: use normal elements and `animate`.

## 2. Layers

| Call | Gives | Its x, y |
| --- | --- | --- |
| `p.part(name, o)` | a cut part, in its own place | picture px, moved from its place |
| `p.plate(name, o)`, `p.whole(o)` | the filled picture, the untouched picture | picture px, moved from its place |
| `stage.sprite(file, { width, … })` | any image, a canvas, or "soft", "dot", "square", "chip" | its middle on the stage |
| `stage.film(video, { width, … })` | a clip or a Blender shot; `layer.time` = ms | its middle on the stage |
| `stage.text(words, { font, color, … })` | words in the 3D space | its middle on the stage |
| `stage.line(points, { width, color, rough, taper })` | a stroke that can draw itself | moved from its points |
| `stage.particles({ … })` | dust, rain, paper, sparks | – |

The same part may be used twice (a glow copy, a night copy).

**Give each layer a `name` that a person understands** (`name: "left arm"`). The person can click it in Studio, move it, turn it and write a note on it, and the name comes to you with the note. Keep in one layer what moves as one thing, and put a limb in its own layer. Edits by hand lie on top of your motion: do not remove them when you change the code. The person can also change how a part moves (`motion` on its element in `edits.json`: other times, speed, amount, poses). To make that easy:

- **Use a real `parent`** for what sits on something else. A part whose code only copies another part's place comes loose when a person moves that one alone.
- **Let one part be one thing that moves**, with rests between its actions. The rests are where Studio finds the moves.
- **When you change a scene that has `motion` edits**, keep the layer's `name` and look at the result: the times in `motion` are those of the old code. When you build the same change into the code, take the edit away (`apply_element_edit` with `motion: null`).
- **For a small wish on one part** ("a bit later", "wider"), `motion` with `apply_element_edit` is enough. For a new action, change the code.

## 3. Layer properties

- **Place:** `x y z`, `depth` (rest place: + near, − far; changes nothing at the rest camera), `scale scaleX scaleY skew`, `rotation` (degrees), `rotX` (tips back), `rotY` (like a door), `pivot: [x, y]` picture px, `order` (drawn later when larger; default is depth), `parent` (moves, turns and scales with it; a sprite's `x y` then count from the parent's middle), `pin: [x, y]` (ride on a point of the parent's bent surface).
- **Bend:** `deform` (one function or a list), `mesh: [columns, rows]` (28×28; 48+ for fine bends of large parts).
- **Surface:** `opacity visible blend` ("normal", "add", "multiply", "screen"), `blur`, `brightness contrast saturation`, `tint` + `tintAmount`, `glow: { color, amount, above }`, `shadow: { x, y, blur, opacity, color }`, `ripple: { amount, length, speed, angle }`, `flow`, `relief` (px; plates and whole, needs `image depth`), `lit bump shine`.
- **Appear:** `reveal: { t: 0–1, how: "ink" | "spread" | "wipe" | "noise", from: [x, y], angle, soft, rough, edge }`.
- **Own shader:** `glsl: "vec4 paint(vec4 c, vec2 uv, vec2 px, float ms){ … }"`, `uniforms: { u_name: value }`. `c` is not premultiplied: to fade, return `vec4(c.rgb, c.a * k)`.
- **Past the picture's border:** `bleed` (share of the picture) goes on there, `beyond: "mirror"` (landscape, texture) or `"ground"` (a photograph on a plain ground: soft border colours, no second wing).
- `layer.point([px, py])` → where that point is on the page now: attach a spark, a line or an HTML label.

## 4. Bend and flow (points in picture px)

```js
const arm = chain([[shoulder], [elbow], [hand]], { reach: 90 });   layer.deform = arm;   // in play: arm.bend([12, -20])
const pose = pins([[x, y], …], { stiffness: 1.6 });                layer.deform = pose;  // pose.move(i, dx, dy) or pose.set(i, x, y)
sway({ from: root, to: tip, amount, period })        // tree, hair, hanging sign
flap({ from, to, amount, length, period })           // flag, coat, sleeve
flutter({ from, to, height, length, period })        // paper, toward the viewer
swell({ height, length, period, direction })         // water
field({ area: [top, bottom], amount, length, speed }) // grass
plate.flow = flow([{ path: [[x, y], …], speed: 50, radius: 300 }], { hold: [[x, y, r], …], period: 3500 });  // sky, river, smoke
```

`amount` and `height` may be functions of `ms`; `clock: (ms) => …` slows or stops the wobble. `reach` in a chain: points further from the chain follow less, so the body stays still. Points behind the root never move. Two parts that must bend as one (a wave and its foam) share the same deform list. Your own deformer is `(p, ms) => { p.x += …; p.z += …; }`.

Pins: put them on the joints, the tips **and** on what must stay. 6–14 are enough.

## 5. Particles, lines, text, film

```js
stage.particles({ count: 400, sprite: "streak", from: [-200, -300, 2300, 300], depths: [-300, 400], angle: 100, spread: 3,
  speed: 2000, life: 900, size: 8, align: true, opacity: 0.35 });                        // rain
stage.particles({ count: 60, sprite: "soft", from: [0, 600, 1920, 500], angle: -90, speed: 25, curl: 60, life: 9000, size: 260, opacity: 0.12 }); // mist
stage.particles({ count: 90, sprite: [leafA, leafB], tumble: 0.6, gravity: 60, curl: 90, depths: [0, 500] });            // cut parts as sprites
stage.particles({ count: 200, at: (i, ms, r) => null || { x, y, z, size, rotation, tip, turn, opacity, color } });       // full control; r = 12 fixed dice of particle i
line.line.to = between(ms, 400, 1600);                                                    // draw a stroke
```

## 6. Camera, light, look

- `stage.camera`: `z` (px toward the picture: parallax), `x y`, `zoom` (lens, flat), `roll orbitX orbitY` (degrees, `around` a depth), `focus` (the sharp depth) and `aperture` (0 off, 1 clear, 3 strong).
- `stage.light`: `x y z color strength ambient reach` for layers with `lit`.
- `stage.look`: `exposure contrast saturation warmth shadows highlights` (colours that tint the darks and lights), `bloom bloomAbove`, `vignette vignetteColor`, `grain`, `paper`, `fringe`, `rays raysFrom raysColor`, `fog fogColor fogFrom fogReach`, `flash flashColor`.

Usual: `{ grain: 0.1, paper: 0.3, vignette: 0.25 }` on prints; `{ grain: 0.08, bloom: 0.3, vignette: 0.4 }` on photographs. A look is a finish, not an effect: nobody should see it.

## 7. Motion functions

| Function | Use |
| --- | --- |
| `track([[ms, value, ease], …])` → f(ms) | keyed value; the ease is how it **arrives** at that key; `"flow"` passes through without a stop. Numbers, arrays, #colours |
| `springs(keys, { settle, bounce })` → f(ms) | the same keys with weight |
| `lag(f, ms)`, `speed(f, ms)` | follow-through; px a second for tilt or squash |
| `between(ms, a, b, ease)` | 0–1 progress |
| `path(points)` | `.at(0–1)`, `.angle(0–1)`, `.length` |
| `drift(ms, period, seed)`, `noise(x, y, seed)`, `wave(ms, period)` | life |
| `twos(ms, 12)` | stepped time |
| `E` | `linear out soft in inOut sine anticipate over drop hold` |

Make `track`, `springs`, `path` once, outside `play`.

## 8. Recipes

**The picture as a stop on the way** (`pictures.md` §2). A clock that brakes to 0 at the picture and starts again:

```js
const clock = (ms, at = PRINT, hold = HOLD, slow = 700) => {
  if (ms < at) { const d = at - ms; return d < slow ? -(d * d) / slow / 2 : slow / 2 - d; }
  if (ms < at + hold) return 0;
  const d = ms - at - hold; return d < slow ? (d * d) / slow / 2 : d - slow / 2;
};
```

**Night to day:** two copies of a part, the upper one with `reveal: { how: "wipe", angle: 90, soft: 0.4, t }`.
**A light goes over metal:** `lit: 0.8, shine: 0.7`. A photograph has light in it already: start at `stage.light.strength = 0.5` and `z = 850`, or gold and white burn out. `stage.light.x = track([[0, -300], [2600, 2200, "sine"]])(ms)`.
**Focus pull:** `aperture: 1`, `focus = track([[0, 200], [900, -400, "inOut"]])(ms)`.
**A clock hand:** cut it, `pivot` on its axis, `rotation = 6 * (n + springStep)`.
**A globe or a wheel seen from the side:** cut the disc, `flow` along its surface with the rim as another part above it.
**Exit through material:** particles that come to the camera (`z` up to 700) and cover the frame in 700–1000 ms, then `flash` to the paper colour in the last 300 ms.
**Drawn line first, colour after:** `whole()` with `reveal: { how: "ink" }`.

## 9. If it goes wrong

- `sheet` and `export` print `problems`: errors in the page, with file and line. An empty or black frame has one.
- A wrong property name stops the scene with a message. That is on purpose.
- A part is in the wrong place at rest: something is not 0 at that time. Print it, or set `PRINT` in `sheet --at`.
- A part shows a hole at its joint: cut it larger, or bend it less.
- A drawn figure stretches like rubber (an ear follows the arm, a face follows the hair): do not bend the whole picture. Cut the limb or the hair as its own stiff piece, give it `parent` and a `pivot` in the joint, and turn it. Hide the cut end behind the body (`order`), or under the same colour. Leave a slightly smaller copy of the hair on the head, so that no hole opens. Bend cloth, water, grass and smoke; turn paper, wood, limbs and printed hair.
- The picture slides against its plate when the camera moves: that is parallax. Bring the two `depth` values together.
- An overlay has no picture: `background: "transparent"`.
