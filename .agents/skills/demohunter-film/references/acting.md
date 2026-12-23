# How things move

The numbers here make one dialect: weighty, natural motion with overlap. For other dialects (held poses, a face that never changes, steps, two drawings) read the skill `animation-craft` first and let the chosen style overrule this file.

For anything with weight: figures, animals, cloth, water, machines, cameras. `motion.md` covers type, UI and layout. Numbers are at real speed, 24–30 fps.

Contents: 1 One action · 2 Weight · 3 Spacing · 4 Overlap · 5 Idle · 6 Figures · 7 Natural things · 8 Machines · 9 Camera · 10 Staging in time · 11 Style

## 1. One action has four parts

| Part | Time | What you see |
| --- | --- | --- |
| Anticipation | 150–400 ms (heavy: 600) | a small move the *other* way: 8–15% of the action |
| Action | 80–350 ms (heavy: 500–900) | most of the distance in the middle third |
| Overshoot, settle | 250–900 ms | 4–12% past the pose, then back, once or twice |
| Hold | 400 ms and more | the pose reads; only small life goes on |

```js
const lift = springs([[0, 0], [1200, -0.12], [1500, 1]], { settle: 700, bounce: 0.3 }); // anticipate, act, settle
```

Reads as nothing: two poses with an ease between them. Give the eye a cause before the action (a gust, a sound, a look).

## 2. Weight is time

A light thing starts and stops at once; a heavy thing starts late, moves slowly, and does not stop at once. Double the size → about 1.4 times the time for the same pose change.

| Thing | One swing or move | Settle | Bounce |
| --- | --- | --- | --- |
| Paper, leaf, feather | 200–500 ms | long, wandering | – |
| Hand, small bird | 200–350 ms | 300 ms | 0.2 |
| Arm, dog | 350–600 ms | 500 ms | 0.25 |
| Person's body, branch | 700–1200 ms | 900 ms | 0.2 |
| Horse, tree, boat | 1500–3500 ms | 1500 ms | 0.1 |
| Wave, ship, building | 4000–9000 ms | – | 0 |

Falling: distance grows with t². Use `"in"`, never `"inOut"`; a landing is a stop within 2 frames plus a reaction (squash 5–10%, dust, camera drift 4–8 px that dies in 300 ms).

## 3. Spacing and arcs

- Living things and thrown things move on arcs: `path([...])`, or `chain`, which turns around joints. Straight lines are for machines.
- Speed changes along the path: slow at the top of an arc, fast at the bottom.
- `measure` prints the speed of each layer. A clean action has one speed peak. Many equal peaks: jitter. A flat line: no weight.

## 4. Overlap: nothing starts or stops together

The body leads, the rest follows by lag:

| Follower | Lag |
| --- | --- |
| Head after body | 40–80 ms |
| Forearm after upper arm, hand after forearm | 60–100 ms each |
| Coat, hair, tail, ears | 120–250 ms, bounce 0.4–0.55 |
| Things carried | 80–160 ms |
| A second figure that reacts | 200–400 ms |

```js
const turn = springs([[800, 0], [1400, 1]], { settle: 800, bounce: 0.25 });
const head = lag(turn, 60), tail = lag(turn, 180);
```

In a crowd or a row, spread the starts by 60–200 ms, not evenly, and give each its own size of motion.

## 5. Idle: alive, not busy

Breathing: 2800–4200 ms, scaleY 1.004–1.012 around the feet, chest before shoulders. Weight shift: rotation 0.4–1.2° over 3–6 s. Blink: 100–140 ms, every 2–6 s, never regular. Use `drift` (random, smooth) and not `Math.sin` for more than one thing on screen. At least a third of the frame is still.

## 6. Figures from one picture

- Turn around real joints. Read shoulder, elbow, hip from the grid; put the `pivot` or `chain` points there.
- Safe ranges from a drawn pose: head ±8°, body ±6°, upper arm ±35°, forearm ±50°, leg ±20°, wing ±40°. More needs a second picture or a new drawing.
- A drawn face stays as drawn. Do not morph faces of real people. The turn of the head, the shoulders and the timing act.
- Walk in a flat picture: move the body in steps, not evenly. 430–520 ms a step, 6–12 px up between feet, 2° turn from side to side.
- Feet stay on the ground. Pivot at the contact point.

## 7. Natural things

- **Wind** is one force. Put it in one function (`const wind = springs([...])`) and let everything read it: near things strong, far things weak, light things first. Gust: rises in 300–600 ms, dies in 1500–3000 ms.
- **Water**: swells of different length on different layers (`swell`, periods 3–5 s near, 6–9 s far); foam breaks up while the mass moves slowly. A breaking wave rises slowly (3–6 s) and falls fast (0.6–1.2 s).
- **Fire, smoke**: goes up, turns, breaks up. `flow` on a plate or `particles` with `curl`; brightness flickers with `noise(ms / 90)`, 10–20%.
- **Cloth**: a wave that travels to the free end and grows (`flap`): 250–450 ms in strong wind, 900–1600 ms in a breeze.
- **Leaves, paper**: fall on a swing. `rotX`/`rotY` turn, slow when flat, fast when on edge.

## 8. Machines

Constant speed (`"linear"`), hard starts, exact ratios. Gears: speed ratio = tooth ratio, opposite directions. Ticking: a move of 60–90 ms, 6% overshoot, still until the next tick. A machine that wakes: one part, then the next that it drives; each start 15–30% quicker than the one before. Old mechanisms have play: a 40 ms delay between driver and driven part.

## 9. Camera

One move in a shot, with a reason: go to what matters, or show what was hidden. 3–9 s, `"inOut"` or `"sine"`; the cut comes while it still moves, or 400 ms and more after it stops. Follow a traveller with 200–400 ms lag and never exactly in the centre. Dolly (`z`, `x`) shows depth; `zoom` is flat: use it for a punch only. Hand-held: `drift` 3–8 px at 400–900 ms, only while something shakes the world. `orbitY` ±6–12° is enough for a cut-out picture; more shows that it is flat.

## 10. Staging in time

- The eye can follow one thing. When A acts, B holds. Hand over: A's settle ends as B's anticipation starts.
- Contrast: after a fast shot, 1–2 s of calm; before the largest action, 300–700 ms of stillness.
- Largest action once, at 60–80% of the film.

## 11. Style

Cut paper, print, woodcut: `twos(ms)` (12 poses a second) on figures while camera and light stay smooth; small paper shadows; no motion blur on figures. Painting: slow, soft, `flow`. Photograph: small moves, light does the work. Choose one per film and keep it.
