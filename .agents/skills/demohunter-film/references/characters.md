# Characters that turn, walk and act

One picture of a figure → a 3D actor with a skeleton → a performance → shots. Use this when a figure must turn, walk, dance, or show what it feels. For a figure that stays as drawn and only bends, cut parts instead (`pictures.md`); it is quicker and keeps the drawing.

Contents: 1 Tools · 2 The figure · 3 Motions · 4 The scene · 5 Shots · 6 Faces and speech · 7 Light · 8 Animals and things · 9 Flat pictures · 10 What looks cheap

## 1. The lab

The models run on this computer and are optional. `bun run studio lab` shows each tool, its size (3–13 GB) and its licence. Tell the person the size before `lab add <tool>`. Made for a Mac with Apple silicon; `motion`, `rig` and `sound` also start on Linux with an NVIDIA card, where nobody tested them.

| For | Tool |
| --- | --- |
| Draw the figure again, its back, its faces | `draw` |
| Picture → 3D model → skeleton | `model`, `rig` |
| Words → motion | `motion` |
| Words → sounds, a voice; what a sound is | `sound` |

Without the lab: `actor stand-in` (a plain figure), `actor add --model` (the person's own .glb), `motion --from` (animations from a file).

## 2. From the picture to the actor

1. `image <dir> add <file>`; look at it.
2. `actor <dir> stand <name> --from <picture>` when the figure sits, holds things, stands on a base, or its arms touch its body. Make 3 takes and choose with your eyes: whole figure, **arms away from the body, legs apart**, the same face, the same clothes.
3. `actor <dir> stand <name> --from <the take> --view back`. Without a back picture the model guesses the back, and it guesses badly.
4. `actor <dir> make <name> --from <front> --back <back> --height 1.7 --takes 3`, look at the picture of all takes, then `make <name> --choose <seed>`. Look for: two separate legs, hands with fingers, no holes, no seam at the side.
5. `actor <dir> look <name>`: all sides and joints.
6. Faces (§6). After you `make` an actor again, make its faces again.

A bad front picture makes a bad actor. Spend your time in step 2.

## 3. Motions

`motion <dir> <name> --text "a person waves shyly with the right hand" --seconds 3 --takes 3 --actor <actor>`, look at the takes, `motion <dir> <name> --choose <n>`.

- **One plain action per phrase**, written as "a person …". What the body does, not what the character thinks: "a person walks slowly on tiptoe with raised arms", not "Pierrot is afraid that the audience sees him". Two actions in one phrase become mud; use `;` between phrases or two motions.
- Feelings: name the body. "A person stands with hanging head and sinking shoulders" is sadness.
- `--path "0:0,0 3:1.5,0,90"` says where the figure is at which second. A walk covers 0.8–1.4 m/s, a sneak 0.3–0.6.
- Take 1 is rarely the best one. The difference between takes is large, and a take costs seconds.
- `--start other@end` continues from another motion's last pose.

## 4. The scene

```js
import { createStage } from "./kit/stage.js";
import { createSet, THREE } from "./kit/actor.js";
const stage = createStage({ background: "#10131c" });
const set = createSet({ stage, ownCamera: true, fov: 30 });      // a 3D set; metres
const hero = await set.actor("actors/hero.glb", { look: "real" });
await hero.act([
  { motion: "enter", at: 0, x: -3, facing: 80 },
  { motion: "startled", at: 4500, blend: 260 },                  // goes on where the last one ended
  { motion: "wave", at: 7000, facing: 0, blend: 500 },
]);
set.update = (ms, camera) => {                                    // after the actors have their poses
  const [x, y, z] = hero.where("Head");
  Object.assign(set.camera, { x: x + 0.4, y, z: z + 3, toX: x, toY: y - 0.2, toZ: z });
};
stage.live(set);
stage.play((ms) => { hero.lookAt = [0, 1.6, 6]; hero.lookAmount = ms > 5000 ? 0.8 : 0; });
```

- To stand an actor **in a picture**: `createSet({ stage, ground: [960, 940], metre: 380 })` and `stage.live(set, { depth: 0 })`. `ground` is the page point under the feet, `metre` is how many px one metre is there. `look: "soft"` or `"flat"` keeps the colours of a painting or print; `"toon"` and `outline` are for drawings.
- `where()` and `page()` work in `set.update` only.
- On top of a motion: `hero.joints.Head.yaw`, `lookAt`, `leftHand` / `rightHand` (a hand goes to a point), `leftFist`, `energy` (1.2 livelier, 0.8 calmer), `poses: 12` (on twos), `squash`, `swing([...bones])` for hair and tails. The `move.js` functions drive all of them.
- Own set pieces: `set.scene.add(new THREE.Mesh(…))`. A picture on a plane is a painted backdrop.
- Motions give the large movement. **You** give the eyes, the head, the blinks and the pauses; these make it a person.

## 5. One performance, many shots

Write the performance once, in one file that all shot pages import, with one table of moments (`CUE = { enter: 7800, startled: 12300, … }`). Each page is one shot: `createSet({ start: CUE.startled })` starts it at that moment, with its own camera. Then every cut is on action, and one change moves all shots, lights and sounds.

`act([{ …, cut: true }])` jumps to another place at a cut (feet and cloth do not reach over it).

Shots for acting: wide when a body moves through a room; from the waist up for gesture; close for a feeling; a detail (feet, hands) for tension. Go close at the turning point of the story, not before. Cut 80–200 ms into an action, not before it.

## 6. Faces and speech

`actor <dir> faces <name> --faces "blink=both eyes closed; happy=a warm open smile; sad=…; surprised=…"`, look at the board, then mix in the scene: `hero.face = { happy: 0.7, blink: 1 }`. Change over 150–500 ms (surprise 110, sadness 800). Blink for 100–170 ms every 2–5 s, and at each turn of thought. The face changes **before** the body.

Speech: `sound <dir> voice <line> --text "…"` writes the voice and the shapes of its mouth. Make faces `open`, `wide` and `round`, then `await hero.say("<line>", { at: 1200 })`, and put the .wav on the timeline at the same moment.

## 7. Light makes the actor belong

`set.light` has the main light, sky, rim and fill; `set.floor.shadow` is the contact shadow. Match the direction and colour of the light in the picture or set. Real lights: `new THREE.SpotLight(…)`, `castShadow = true`. Give a dark scene a rim light, or the figure disappears. Finish on the stage: `stage.look` has `bloom`, `halation` (0.2–0.4), `lens`, `grain`, `vignette` and `lut` (a `.cube` file).

## 8. Animals and things

- Four legs: `make` as above, then `await horse.go([{ at: 0, x: -4 }, { at: 5000, x: 3 }], { gait: "trot" })`: walk, trot or gallop, from its own legs.
- A thing in a hand: `set.model("props/hat.glb", { hold: [hero, "RightHand"] })`.
- Motions for people do not fit animals.

## 9. New drawings for flat pictures

- `image <dir> swap <picture> <part> --box … --words "her eyes are closed"`: the same place with one thing different, as a part that fits exactly. Fade it in and out: blinks, mouths, another hand.
- `image <dir> draw <new> --like <picture> --words "…"`: another view, a wider place, a hidden side. Say in the delivery note which pictures a model drew. Do not draw real people doing things that they did not do.

## 10. What looks cheap

- Arms that never come down, a figure that never stops: put 400–900 ms of near stillness between actions.
- The same dead face through all feelings.
- A figure that floats: no contact shadow, or light from another side than the set.
- Feet that slide: the walk is faster than its `--path`, or `speed` is over 1.3.
- The camera shows the back of the model for a long time, or the face fills the frame: at 1080p the skin is soft nearer than about a head and shoulders.
- Look at frames each 250 ms of every action (`studio sheet --every 250`): hands through the body, knees that turn in, a jump at a blend.
