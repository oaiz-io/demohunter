# Editing motion by hand in Studio

Date: 2026-12-25. Status: research, nothing is built. Plan: `.planning/quick/261225-studio-motion-editing/PLAN.md`.

**Question:** a person can click a part of a drawn scene and move, size, turn, hide or delay it. The motion itself can only be changed in the code. What is reasonable to edit by hand, and what should the agent do?

## Answer

Edit the **result** of the motion, not the code. Studio reads how a part moves from the running scene, shows it as keys on the timeline and a path on the picture, and stores the person's changes in `edits.json` on top of the code. This works for each part that the stage moves, however its code is written.

- **By hand:** everything about how *one part, or a few selected parts,* moves: when, how long, how fast, how far, which way, how it starts and stops, a pose at one moment.
- **By the agent:** what the motion *means* or what needs new code or pictures: a new action, a new joint, parts that react to each other, many scenes, "make it feel tired".
- There is no locked middle. If a part moves in a complex way, the simple controls (start, length, amount, a change at one moment) still work. Only its list of keys gets long.

## What others do

| Tool | How | Limit |
| --- | --- | --- |
| [Remotion Studio](https://www.remotion.dev/docs/studio/interactivity) | Move, scale, turn, keys and easing, written back to the source | The code must have [plain inline values](https://www.remotion.dev/docs/studio/interactivity-best-practices). Values from maths, constants or variables cannot be edited |
| [HyperFrames](https://hyperframes.heygen.com/studio/canvas) | Keys as diamonds, a path on the picture, gesture recording, all in the source. "Unroll to edit" turns supported loops into keys | Some values say "Computed value. Edit it in the Code tab", or ask the agent. Automatic keys are on by default, and its own guide warns that a small move "can quietly become an animation" |
| [Theatre.js](https://www.theatrejs.com/docs/0.5/manual/sequences) | The code names the properties. The keys are data beside the code | Only what the code gave to it |

Two studies support strong hand editing. Both are small.

- [Direct manipulation and natural language, together](https://arxiv.org/abs/2608.26359) (18 people): with both available, 6.14 % of the edits were in natural language. Both kinds of edit used one shared edit language.
- [Keyframer](https://arxiv.org/abs/2402.06071) (13 people): people worked part by part, and mixed prompts with direct edits.

## What we measured

Three finished films, 13 drawn scenes, 255 parts. 168 parts move, with 313 moving properties.

**1. Writing keys back to the code would cover too little.** The scenes have 55 `track` or `springs` lists. Only 28 have plain numbers in all keys. The rest use constants or maths, and much motion is not a list at all (sines, noise, sums).

**2. The result is readable.** We sampled each property 24 times a second, removed small shake, and fitted the fewest keys.

| Keys needed | Properties |
| --- | --- |
| 4 or fewer | 120 (38 %) |
| 5–8 | 75 (24 %) |
| 9–15 | 91 (29 %) |
| 16 or more | 27 (9 %) |

So 62 % read as a short list of keys. The long ones are mostly motion that repeats or drifts. There, "faster" and "smaller" are better controls than keys.

**3. It is cheap.** One evaluation of a scene without drawing takes 0.02–0.27 ms. All curves of a scene can be read when a person clicks. Eight parts, each with its own time, cost 0.4 ms per frame.

**4. A prototype works.** On a jointed arm in a real scene, without a change to its code: twice as fast, 40 % as wide, and one extra pose at one moment. The rest of the scene stayed as it was. The same time gave the same picture again after a jump to another time.

**5. Today's Delay has a fault.** It draws the part from another moment of the *whole* scene, thus also with its parent as it was then. With a 400 ms delay on the arm, the body rose without an arm. The correction is the same mechanism as the prototype: take only the part's **own** values from the other moment, and let the parent stay in the present.

## The model

One optional field on an element edit, beside `transform` and `style`:

```json
"motion": {
  "time": [[2750, 2750], [4000, 5250]],
  "amount": { "rotation": { "by": 0.4, "around": -16 } },
  "keys": { "rotation": [[3000, 0], [3400, -45, "inOut"], [3900, 0]] }
}
```

- `time`: at this moment, show the part as it was made at that moment. Start, speed, hold and reverse are all this list.
- `amount`: how far it moves, measured from its resting pose.
- `keys`: a difference that is added to what the code does.

These are changes on top, not a copy. Small shake and other detail stay, and if the agent later changes the code, the edit still applies. A click on "Reset motion" removes the field. People, agents and MCP write the same field, so undo and conflicts work as today.

## The feeling in Studio

- Click a part. Its motion shows as a row on the timeline that is there today, and as a path on the picture.
- Drag the ends of a move to change start and length. Drag a key in time. Drag a point of the path to change the pose.
- The inspector gets a Motion group: start, length, amount, easing.
- A drag on the picture means **the whole scene**, as today. A clear switch, **Only here**, makes it a pose at the playhead. It is off by default, because of the HyperFrames warning.
- `C` still writes a note. The note now also carries the selected move and its times, so "this one, but heavier" is enough.

## Limits to accept

- **Parts that the code ties together.** If the code sets an eye from the head's position, a new time for the head leaves the eye behind. At least 20 of the 168 moving parts share their motion with another part. A true parent has no such fault. Studio should find these, offer to select them together, or send it to the agent.
- **Slow motion on twos.** At half speed, a scene that moves on every second frame moves on every fourth. The stage must set the step after the new time.
- **Sound does not follow.** Studio should show sounds that start at the same time as the move, and offer to move them.
- **Particles, 3D characters and Blender shots** are not parts with their own values. A character's list of motions can be edited later. A new Blender motion is work for the agent.
- **HTML scenes** use the browser's animations. Their start, length and easing can be read and changed directly, with the same controls.

## Not chosen

- **Write to the scene code.** Covers about half of the lists, needs strict code, and can break a scene. The agent can move an edit into the code when a person asks for it.
- **Copy the motion into keys.** Loses detail and the link to the code.
- **A slider for everything.** But a scene can name a few controls of its own ("wave speed"), and an agent can add one on request. It is a good later step for motion that many parts share.

## What we do not know

- The three films come from one series, made by one agent. Other films can be harder.
- The key count depends on the tolerance that we chose (for example 4 px or 6 % of the movement).
- No person has tried the controls. The first version needs a real editing session.
