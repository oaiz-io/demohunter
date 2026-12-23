---
status: complete
---
# Quick task 261222-max: characters, new views, real sound, finish

One picture of a figure becomes a character that turns, walks and shows what it feels. All models run on the user's Mac and are optional.

- **Lab** (`studio lab`): five local tools (motion, rig, model, draw, sound), each with its size and licence, pinned sources and weights, its own environment, and one command to remove it. About 41 GB when all are installed.
- **Actors** (`studio actor`): draw the figure standing free, draw its back, make the 3D model, paint it from both pictures, give it a skeleton, and draw its faces. The raw model is made into a closed, even skin first (`lab/surface.py`): the model's own surface had holes and wrinkles.
- **Motions** (`studio motion`): words, a path and poses become motion that any human actor can play. One plain action in each phrase works well; two actions in one phrase do not.
- **Kit** (`scene-kit/actor.js`): blends, planted feet, gaze, hands that reach, things in a hand, faces, speech, looks (real, soft, toon, flat), four-legged gaits, an actor in a picture or in a 3D set, and several shots of one performance.
- **Pictures**: `image draw` and `image swap` (a new pose, a hidden side, closed eyes) as parts that fit exactly.
- **Sound**: `sound make`, `voice`, `mouth` and `listen`. The listener tells an agent, which cannot hear, what is in a take or in an export.
- **Finish**: `.cube` tables, halation, lens and dither on the stage; `export --master` writes 10-bit ProRes from lossless frames.
- **Film skill**: `references/characters.md`.

Proof: a 48 s film with nine shots, one set and one character from one museum photograph: it sneaks in, is startled, waves, bows, is sad, looks up, is happy and dances.

Checks: Studio 259 pass, packages 283 pass, desktop 7 pass, typecheck clean. An independent code review found 16 defects (a deleted input picture, wrong first frames of a set without a stage, a lost height, a left-over model process, API keys in the environment of ffmpeg, and others). All were fixed, and the fixes were proved with tests or with the real models.

Measured on an M4 Max with 64 GB: three takes of a motion 21 s, one changed place in a picture 51 s, a character from two pictures (model, paint, skeleton) 3 min 17 s, a sound about 40 s. Full export of the film with 8 blur samples and the master: 4 min 22 s.

Known limits:

- NVIDIA and Linux were not tested. `draw` and `model` run on Apple silicon only.
- Nobody has listened to the sounds. Loudness, spectra and the listener model were used.
- The face is drawn on the model. It is good to about head and shoulders at 1080p; a mouth inside a dark beard is hard to read.
- A hand can go through loose clothes when the arm hangs close to the body.
- Motions are for people. Animals have walk, trot and gallop only.
