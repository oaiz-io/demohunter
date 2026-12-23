# What makes animation great and captivating: sourced notes

Collected December 2026, for people who make films as code.

**How to read the marks**
- `[S12]` = source 12 in the list at the end. Every numbered source was OPENED and its text read (some only in part; the list says so).
- **SNIPPET ONLY** = seen in a search result, page not opened.
- **NOT VERIFIED** = general knowledge or a common claim with no opened source.
- **Our reading** = an inference for makers. No source says it.
- "AO" = the Animation Obsessive newsletter, which often translates or quotes older sources. A quote found there is second-hand.

**The one-paragraph version.** The masters do not agree on a look, a frame rate or an amount of movement. They do agree, mostly, on this: decide what the moment must make people feel or think, then choose how little or how much moves. Smoothness, detail and frame count are choices, not quality levels.

---

## 1. Before moving anything: choose a law for the world

**Coherence can matter more than polish.** David OReilly argues that "the key to aesthetics is coherence", and that movement which is bad but *consistently* bad can still be believed. For *Please Say Something* (2009) he set hard rules: no blur, no fades, flat shading, jagged pixels, everything on twos. [S1]
- Do: write 3 to 6 laws for the film (frame step, line, light, camera, what is forbidden). Break one only when the story breaks.
- OReilly's own exception is useful: the eye accepts twos "only if there is a static or slowly moving camera". He broke his rule for a moving-camera shot. [S1]

**Narrow the character, and it gets better.** Chuck Jones said the more you narrow a character, the better it gets. The Road Runner stays on the road because he is a road runner, and "The coyote can only harm himself". Bugs Bunny must first be minding his own business, or he becomes a bully. [S2]
- Caution: the famous numbered rule list may have been written afterwards. Writer Michael Maltese reportedly had never heard of it. [S3] Use rules as a design tool, not as history.

**Start from words, not from reference pictures.** Motion director Santiago Avila: "Work from concepts and adjectives, not images". Ask how "sleek" or "brittle" moves, and test it on a plain square. [S4]

**Let the subject invent the style.** Kyle Cooper: "Titles must be born out of the content of the film itself". [S5] On *Se7en* the type was etched by hand because it should come from the killer's mind. [S6]

**The more fantastic, the more exact.** Jan Švankmajer's ten rules, as condensed by an exhibition essay, say that deeper fantasy needs more realistic detail. They also say to trust touch over sight. [S7] The full text was not opened.
- Our reading: in code, give one impossible thing very ordinary friction, weight, dust and sound.

---

## 2. Timing and spacing: the actual material

**The gap is the art.** Norman McLaren's wording, as printed by AO: "What happens between each frame is much more important than what exists on each frame." [S8]
- The word is *exists*. Versions with "what happens on each frame" also circulate (SNIPPET ONLY).
- He also wrote that animation is not drawings that move but "movements-that-are-drawn". [S8]
- Matias Poggini's follow-up is directly useful to coders: software's smooth interpolation from A to B is only *one* filling for the gap. It could hold a smear, a metamorphosis or nothing. *Blinkity Blank* (1955) has many empty frames and still feels full of movement. [S9]

**Even motion feels dead.** Robert Cannon was fascinated by a railway-crossing arm that went up at a different speed than it came down. [S10] *Foodfight!* is animated on ones and still feels lifeless; an early Toei animator said smoothness has "nothing to do with how many frames there are". [S10]
- Do: give out and back different curves. Never reuse one ease for everything.

**Speed changes what a body means.** Hayao Miyazaki's 1980 running notes (24 frames per second) [S11]:

| Stride | Strides per second | Reads as |
|---|---|---|
| 4 frames, on ones, with an airborne pose | 6 | light, fast |
| 6 frames, 3 poses on twos, **no** airborne pose | 4 | heavy, powerful |
| 6 frames with an airborne pose | 4 | weaker; can suit a small child |
| 8 frames with an airborne pose | 3 | floaty for a hero's sprint, natural for an adult hurrying |

- The surprise: he *removes* the "correct" airborne pose to gain power. He also warns that "A pattern is just a pattern": go back to observation each time.

**Reading time is part of the joke.** Tex Avery said, "I allowed three frames for gag registration." He described cutting a gag from eight feet of film to three. [S12] (At 16 frames per foot that is about 5.3 seconds down to 2; our arithmetic.) Jones, praising Avery, said the difference between lightning and a lightning bug can "hinge on that single frame". [S13]
- Our reading: test cuts of one, two and three frames. Do not trust a round number of seconds.

**Hold, then release.** Critic Matteo Watzky describes Yoshinori Kanada's rhythm as tension held and then let go: hang in a contracted pose, then drop. In one fall, the timing starts on twos, goes to threes with wide spacing for a sudden head turn, then moves irregularly between ones and fours so each pose can be read. [S14, S15] This is a critic's frame analysis, not a production record.

**Repeat to make it faster.** Osamu Dezaki showed Joe's punch "three times in rapid succession". It stretches the moment and still makes the boxer seem faster. [S16]

**Telescope instead of squash.** For *Into the Spider-Verse*, Bob Persichetti says a leg may become three times longer "for one or two frames". They also removed motion blur and rack focus, and sculpted each pose for the camera like a comic panel. [S17]

### Frame rate as meaning
- **By character.** In *Puss in Boots: The Last Wish*, the wolf is on ones and Puss is on twos. The director says the wolf "brings him back to reality". [S18]
- **By body part.** In *Across the Spider-Verse*, Hobie's jacket is on fours, his body on threes, other parts on twos and his guitar sometimes on sixes. [S19]
- **A pipeline trap.** Cloth simulated from stepped poses jumps with them. The team sent *every* frame to simulation and stepped the result afterwards. [S19] In code: run physics on continuous time, sample it at the chosen step last.
- **Limit of the evidence.** A 2016 SIGGRAPH poster on dynamic frame rate says little was known about how viewers perceive these changes. [S20] We found no study proving that audiences prefer ones or twos.

---

## 3. Holding still, and doing less

**The pause has content.** Miyazaki clapped for Roger Ebert and said, "The time in between my clapping is ma." Without breathing space, "it's just busyness"; with constant tension "you just get numb". [S21] (Read as quotations in two other pages; Ebert's own page refused us.)
- Our reading: ma is not dead air. Put breath, wind, light or sound inside it, and put it *next to* something intense.

**Slowing down needs sound space.** Genndy Tartakovsky plans action as "fight, fight, fight… slow… fight, fight, fight", and felt he was not "giving enough room for the music or the sound effects". [S22]

**Stillness makes a villain.** For Feathers McGraw, the Aardman team describe "his stillness, and the way he moves is a glide". When the puppet does nothing, the camera, light and sound do the work. Nick Park: "Sometimes, it's too much to blink even once." [S23]

**Freeze the peak.** Dezaki's "postcard memories" stop the movement at a dramatic moment and turn it into a painted still. [S103]

**Fewer drawings, clearer thought.**
- Tissa David saw no need for a million drawings "when you can say the same thing with 10 drawings". [S24]
- Ward Kimball found that "A lack of movement would put over the gag". [S24]
- Fred Crippen animated a walk with a two-drawing cycle at UPA. [S25]
- In Fyodor Khitruk's *Story of a Crime* (1962), a man glances back at his chair before sitting. One spontaneous detail makes him alive; the viewer completes the rest. [S24]
- Dušan Vukotić warned that uninventive cycles look bad, and Jules Engel said there is no limited animation, only "limited talent". [S24]

**Why limited can beat full (our synthesis).**
1. The design survives. Thomas and Johnston admitted that Mary Blair's drawings lost something when moved by studio principles. [S24]
2. Contrast: one moving thing in a still frame owns the eye (section 6).
3. The viewer finishes it.
4. Time goes into poses and ideas. It fails when it is only a saving.

**Unfinished lines invite memory.** Isao Takahata wanted "lines that are broken or vigorous, spaces left blank". But he added two limits: a fantasy world may need convincing shading to be believed, and the drawings must be very good. [S26]

---

## 4. Acting without words

**Thought first.** Glen Keane showed Ollie Johnston a rendering test, proud of its freckles and cloth. Johnston asked, "what is she thinking about?" [S27] A Disney colleague recalls the advice passed on by Keane: "Don't animate drawings, animate feelings." [S28]
- Do: write the thought for every beat ("she notices, doubts, decides"). Animate the *change* of thought.

**Order of a reaction.** Angie Jones: "Thought always precedes movement." Eyes move in small, fast steps between long holds. [S29]
- A common order is eyes, head, body, but this is a convention, not a law (NOT VERIFIED as a rule).

**Blinks are punctuation.** An Animation Mentor article calls a blink every two seconds terrible advice. Blinks should mark thought or emotion, and the body must sell the scene first. [S30] Never use a random blink timer on a close-up.

**A fixed face can act.** Jiří Trnka gave a puppet one individual "but unchanging" expression. [S31] In Kihachirō Kawamoto's *House of Flame*, one frozen face shows at least three expressions as the head turns and falls into shadow. [S32]
- Easy win in code: rotate the head a few degrees and move the key light before adding mouth shapes.

**Poses that read at once.** Pete Burness, on Magoo: "strong, definite, clearly readable poses, with a minimum of follow-through". [S24]
- Test: fill the figure with black. Can you name the action? (NOT VERIFIED as a sourced rule; standard practice.)

**Know how much to move.** Lotte Reiniger, working in silhouette, says that studying natural movement is very important and that the key is "to know how much to move the figures". She counted shots to a finished soundtrack. [S33]

**Weight needs an opposing force.** Miyazaki's team cared about wind resistance and real sensation. [S11] Masaaki Yuasa made water cubic so that you feel "some kind of external force at work". [S34] Rotoscope can copy a real person and still show a "ghostly lack of weight". [S10]

**Breath creates closeness.** Michaël Dudok de Wit removed dialogue from *The Red Turtle* but kept audible breathing, because "That creates empathy". [S35]

**Classic gesture vs quick signs.** Yuri Norstein complains that "The school of gesture is gone", replaced by signs that are understood fast and forgotten fast. [S36] Avoid stock shrugs and stock surprise.

**A gesture vocabulary beyond Disney.** Leslie Bishko says the 12 principles "are not complete movement concepts" and bring a cartoon style with them. She proposes Laban Movement Analysis, which describes the body, effort, shape and space without fixing a look. Her warning case is Ratchet in *Robots*: wide, sudden gestures make him read as out of control. [S37]
- Do: describe a move by its weight (strong/light), time (sudden/sustained), space (direct/indirect) and flow (bound/free) before choosing easing. (These four pairs are standard Laban terms: NOT VERIFIED here.)

---

## 5. Hands, mistakes and materials

- **Norstein tore the hinges off** the cut-outs on a 1964 film because they blocked natural movement. [S38] In code: allow parts to slide, overlap, swap and be redrawn. A strict bone rig is optional.
- **Fog is distance.** In *Hedgehog in the Fog* it is tracing paper. Close to the figure it nearly vanishes; raised toward the camera it hides the figure. [S39] In code: tie blur and whiteness to layer height, not to a flat fog overlay.
- **Texture as character.** *Wolfwalkers* keeps rough construction lines for the wild world and woodcut marks with off-registered colour for the city. [S40] Its wolves move "almost like a liquid", as one mass. [S41]
- **Fingerprints are welcome** to Nick Park [S42] and to Adam Elliot, who treats them as proof of touch. [S43]
- **Imperfection by choice.** *Arcane*'s co-creator says "it felt real because it's imperfect". [S44] The show mixes 3D characters with painted places and 2D effects. [S45]
- **Norstein on computers:** precision does not allow "divine mistakes". [S46]
- Our reading: random jitter is not a hand. A hand varies *with effort*: more change at hard poses, drift in slow ones, replaced shapes at big turns. Fix the random seed per pose, not per frame.

---

## 6. Directing the eye

**What was measured**

| Finding | Limits | Supports | Does not support |
|---|---|---|---|
| Motion and flicker best predicted where people look in moving scenes, and when many look at one place. [S47] | Correlation; moving things are often faces and hands | Move only the thing that matters now | "More motion means more attention to the story" |
| Told to find cuts, viewers missed 15.8% of all cuts and 32.4% of match-on-action cuts. [S48] | Seven live-action films; only 15 match-action cuts | Cut during a movement, with the eye already on it | "Nobody sees cuts" |
| Changing the context of a 12-second clip changed understanding a lot, but gaze only a little. [S49] | One Hollywood clip | Check meaning separately from gaze | "If they look there, they understand" |
| Brain responses were similar across viewers in over 65% of cortex for Hitchcock, under 5% for unedited park footage. [S50] | Press release; similarity is not quality or enjoyment | Editing and staging can align viewers | "High synchrony means a better film" |

Tim J. Smith's theory: a cut hides best when attention is already shifting, prompted by motion onset, a look, a pointing hand or off-screen sound. Uncued cuts often send viewers to the screen centre. [S51]

**Working rules (our reading)**
1. One main mover at a time. Freeze or slow the rest.
2. Start the next focus *before* the cut, and place it where the eye already is.
3. Cue with a look, a sound or a line of travel. In a Greg Stewart piece, dots appear left to right and a line travels, carrying the eye and the idea together. [S52]
4. After a fast camera move, give time to find the subject again.
5. Stage in depth when place matters. Benoît Chieux contrasts flat, theatre-like Disney staging with Miyazaki's camera inside physical space. [S53]

**Event boundaries.** While viewing *The Red Balloon*, people's brain responses and their later event marks followed changes of character, object, place, goal and cause. The theory is that a boundary comes when prediction fails. [S54] One film, one lab method. Supports: make a chapter change several of these at once. Does not support an ideal scene length.

**Shot length.** Cutting and colleagues (295 films, 1915 to 2015) found that shots, scenes, motion and sound drifted toward 1/f patterns, meaning rhythm mixed across many scales. They call the link to lab attention weak and say there is "no evidence" for shrinking viewer attention spans. [S55] Do not justify fast cutting with "short attention". Do vary rhythm at several scales.

---

## 7. What makes a shape feel alive

- **Heider and Simmel (1944).** A 2.5-minute film of moving shapes. In the first group of 34, only one person described it almost purely in geometry; 19 told a connected story. A third group saw it in reverse. [S56] Limits: one film, undergraduate women. Supports: story can live in path, contact, chasing and blocking, without faces. It does not show that viewers *care* about any shape that moves.
- **Causality (Michotte, reviewed by Scholl and Tremoulet).** One disc touches another, which moves at once: we *see* a launch. A gap in time or space destroys it. Replications found it in roughly 65 to 85% of observers. [S57] In code: contact frame and response frame must meet. A delay reads as a decision, not a hit.
- **Chasing.** People detect a pursuer when it heads within about 30° of its target. With wider wandering, detection drops sharply. [S58] Limits: discs in a lab task. Supports: slight aim error still reads as intent; a loose wander does not.
- **Biological motion.** A few dots on the joints are enough to see a person quickly, though body form helps too. [S59] (Johansson's 1973 paper was not opened.) Supports: get the joint paths right before the surface.
- **Exaggeration.** Viewers judged squash-and-stretch balls plausible well beyond real physics, but less so when told what kind of ball it was. [S60] Exaggerated robot storytelling improved memory and engagement in one lab. [S61] Neither tested films. Our reading: the more specific the object, the smaller the safe exaggeration.
- **Cuteness.** Round face, high forehead and big eyes raised cuteness ratings and the wish to care (122 students). [S62] Seeing baby animals improved performance on careful tasks. [S63] Neither shows that cute characters hold an audience. Director Niki Lindroth von Bahr uses animal bodies as a "silly, cute filter" over dark stories. [S64]
- **Awe.** Usually defined as vastness plus the need to change your mental model; labs often trigger it with nature video. It can include fear, and it differs by culture. [S65] Supports: scale needs a small reference first, then a view that breaks it (our reading). It is not a formula.
- **Surprise.** Across 80,000 pop-song chords, pleasure was high when listeners were sure and then surprised, *or* unsure and then given the expected. [S66] Music only. Useful analogy: set a clear pattern before breaking it, or resolve confusion simply. Surprise on top of confusion is weaker.
- **Murch's Rule of Six.** Emotion 51%, story 23%, rhythm 10%, then eye-trace and space. [S67] This is an editor's priority list, not data.

---

## 8. Sound and picture

**Welding.** Michel Chion's *synchresis*: a sound and an image that happen together fuse, even when the sound is unrealistic. [S68] A tiny move with a strong sound can feel big.

**Two feet, not three.** On *THX 1138*, Walter Murch found that one or two walkers need footsteps in sync, but with three "nothing had to be in sync". [S69] For crowds, spend effort on two clear leaders and one mass sound.

**Mickey-mousing.** Matching each move to a note was attacked by Cocteau and Copland, though Copland accepted it in cartoons. Shamus Culhane thought note-for-note "would be mechanical and annoying". Yet McLaren's *Begone Dull Care* lands on the beat and is not stiff. [S70]
- Chuck Jones (1946) said most cartoons used music badly and worried too much about sync; for abstract music, he advised being abstract in the drawing. [S71]

**Choose per scene:**
- *Hit*: sync the one accent that matters.
- *Ride*: follow the phrase, not each beat.
- *Counter*: calm music over violence, or silence where a hit is expected.
- *Lead*: sound arrives first and pulls the eye.

(The four names are ours.)

**Sound first.** Reiniger [S33] built pictures on a finished track. Trnka's *The Hand* relies on sounds more than music. [S72]

---

## 9. Map of traditions and looks

The code column, and any motion trait without a source, is **our judgement**. "NV" = work named from general knowledge, NOT VERIFIED here. Frame steps assume 24 frames per second.

| # | Tradition | What defines its motion | Good at saying | Work | In code |
|---|---|---|---|---|---|
| 1 | Disney full animation | Overlap, arcs; nothing stops all at once [S24] | Sincere feeling, flesh, charm | *Snow White* (NV) | Hard: acting. Easy: arcs, overlap |
| 2 | Rubber hose | Jointless curving limbs, constant bounce [S73] | Anarchy, music | *Swing You Sinners!* [S73] | Easy: splines. Hard: invention |
| 3 | Warner / Avery gag timing | Frame-exact snaps, short registration [S12] | Surprise, aggression | *The Dover Boys* smears [S74] | Easy: steps. Hard: joke timing |
| 4 | UPA modern | Strong poses, few in-betweens [S24] | Wit, ideas, design | *Grizzly Golfer* [S10] | Easy |
| 5 | Zagreb school | Reduced drawings, design transforms [S10] | Satire, allegory | *Ersatz* (NV) | Easy; needs ideas |
| 6 | Soviet graphic / collage | Flat staging, small human detail [S24] | Social observation | *Story of a Crime* [S24] | Easy |
| 7 | TV anime economy | Holds, pans, a strong single image [S24] | Mood, inner time | *Ashita no Joe* [S16] | Easy; stills must be good |
| 8 | Kanada-style sakuga | Contract, hang, snap; modulated steps [S14] | Energy, transformation | *Galaxy Express 999* [S15] | Hard: needs drawn shapes |
| 9 | Ghibli naturalism | Observed weight, wind, daily acts, ma [S11, S21] | Lived life, wonder | *Heidi* [S75] | Hard: observation |
| 10 | Sketch line / watercolour | Broken line that changes with emotion [S26] | Memory, loss | *The Tale of the Princess Kaguya* [S26] | Medium: stroke shaders; hard to stay alive |
| 11 | Yuasa elastic | Warped space, bold morphs, rough keys [S34, S76] | Joy, delirium | *Lu Over the Wall* [S34] | Medium: vector morphs |
| 12 | Silhouette cut-out | Profile poses, wire hinges, backlight [S33] | Fairy tale, elegance | *The Adventures of Prince Achmed* (NV) | Easy to start; hands are hard |
| 13 | Layered cut-out | Loose parts, depth layers, slow air [S38, S39] | Dream, tenderness | *Hedgehog in the Fog* [S39] | Medium: layers easy, touch hard |
| 14 | Collage comedy | Sudden swings, few joints [S77] | Absurdity | *Monty Python* titles [S77] | Very easy |
| 15 | Czech puppet film | Fixed face; light and head angle act [S31] | Dignity, politics | *The Hand* [S72] | Easy in 3D: light a mask |
| 16 | Japanese puppet film | Slow, theatre-like turns [S32] | Obsession, grief | *House of Flame* [S32] | Easy to build, hard to pace |
| 17 | British clay | Brow acting, held poses, visible touch [S23, S42] | Dry humour | *Vengeance Most Fowl* [S23] | Medium: replacement shapes |
| 18 | Replacement-face puppets | Swapped printed faces, fine control [S78] | Epic with real scale | *Kubo and the Two Strings* [S78] | Medium: swap meshes in steps |
| 19 | Object / surreal | Real things with jerky will, touch [S7] | Unease, desire | *Dimensions of Dialogue* (NV) | Medium: scans; hard: feel of touch |
| 20 | Brothers Quay miniature | Dust, small mechanisms, searching camera (NV) | Memory of objects | *Street of Crocodiles* (1986) [S79] | Medium: macro lens, shallow focus |
| 21 | Pixilation | Living people as puppets; varied speeds [S80] | Human folly | *Neighbours* [S80] | Easy with photos |
| 22 | Freeform and strata-cut clay | Mass changes; slices reveal motion [S81] | Metamorphosis | *Closed Mondays* [S81] | Strata-cut easy: slice a volume |
| 23 | Paint on glass | Each frame destroys the last; image flows [S82] | Memory, inner life | *The Cow* [S82] | Hard: needs paint feedback |
| 24 | Sand on a light box | Grains push light and dark into shape [S83] | Myth, transformation | *The Owl Who Married a Goose* [S83] | Medium: particles, dark on light |
| 25 | Pinscreen | Pin shadows make soft greys [S84] | Dream, dread | *Night on Bald Mountain* (NV) | Easy: height map plus side light |
| 26 | Ink-wash | Soft edges, empty paper, slow bleed [S85] | Nature, calm | *Feeling from Mountain and Water* [S85] | Medium: fluid simulation; hard: restraint |
| 27 | Direct-on-film | Scratches, flicker, no stable frame line [S86] | Bodily energy | *Free Radicals* [S86] | Easy: per-frame marks |
| 28 | Visual music | Shapes behave like notes and phrases [S87] | Order, joy | *Motion Painting No. 1* [S87] | Very easy to begin |
| 29 | Whitney digital harmony | Each element moves at a whole-number multiple [S88] | Tension and resolve | *Arabesque* (NV) | Trivial: `angle = i * t` |
| 30 | Rotoscope | Real timing under shifting drawing [S89] | Unstable reality | *Waking Life* [S89] | Medium: tracing; watch weight |
| 31 | Stick-figure minimal | Tiny acting, voice, cuts, sound | Existential comedy | *World of Tomorrow* [S90] | Easy picture, hard writing |
| 32 | Low-fi 3D | Preview render, strict laws, twos [S1] | Alienation, dark humour | *Please Say Something* [S1] | Very easy |
| 33 | Comic-book 3D | Mixed steps, no blur, pose to camera [S17, S19] | Voice of each character | *Into the Spider-Verse* [S17] | Medium: per-object clocks |
| 34 | Painterly hybrid 3D | 3D acting, painted world, 2D effects [S45] | Drama, psychology | *Arcane* [S45] | Hard: matching light and paint |
| 35 | Folk-print 2D | Style changes with world view [S40] | Nature against control | *Wolfwalkers* [S40] | Medium: two complete style sets |
| 36 | Photo-film | Stills, dissolves, voice; one tiny movement [S91] | Time, memory | *La Jetée* [S91] | Very easy; edit is everything |
| 37 | Kinetic type | Words travel, or letters change shape [S92] | Voice, argument | *North by Northwest* titles [S92] | Easy; hard to stay readable |
| 38 | Graphic title symbols | One reduced sign, cut or slid [S93] | Theme in seconds | *The Man with the Golden Arm* (NV) | Easy; the idea is hard |

**Mix with care (our reading).** Combine traditions by *role*, as *Arcane* does, or by *world view*, as *Wolfwalkers* does. Do not blend them evenly.

---

## 10. Commercials, titles and motion design

- **Concept decides the move.** Jay Grandin of Giant Ant: "if there is no real story, there's no soul". [S94]
- **Less.** Avila's most common note is now "a bit less motion". [S4]
- **Generic comes from adding motion late.** Tom Allen describes a rush to include motion, using generic principles, that ends in bland work. [S95]
- **Find the unseen world.** Psyop won Coca-Cola's *Happiness Factory* by inventing what happens inside the machine between coin and bottle. [S96]
- **Order of work.** A Motionographer essay on Patrick Clair uses Scott McCloud's idea that style is the surface, and idea and structure sit deeper. [S97]
- **Titles have a job.** Lola Landekic's framing on *99% Invisible*: a title is mainly a container for information. [S98]
- **Reduce to one sign.** Saul Bass aimed to "symbolize and summarize". [S93] He also said, "I want to make beautiful things, even if nobody cares". [S99]
- **Simple surface, complex story.** Johnny Kelly likes telling a complicated story in a relatively simple way. [S100]

**Great-versus-generic test (our synthesis)**
1. Swap the logo. If the film still fits, it has no idea.
2. Remove the motion. If nothing is lost, the motion is decoration.
3. Name the adjective each move plays. "Smooth" does not count.
4. Is there one image that people could draw afterwards?
5. Does it have a rest?
6. Is everything using the same ease, fade-up and stagger? Change it.

---

## 11. Where the masters disagree

| Question | One side | Other side | How to choose |
|---|---|---|---|
| Movement or picture? | McLaren: the art is between frames [S8] | Dezaki: the quality of the single illustration [S24] | Is the feeling in change or in contemplation? |
| Full or limited? | Avery reportedly said a good gag needs full animation (via a reader comment) [S101] | Kimball, David, UPA: less can say more [S24] | What must be read? Move only that |
| Are the 12 principles universal? | Studio Disney practice | Bishko: they carry a style [S37]; OReilly: any consistent law works [S1] | Use them as one dialect |
| Fast or slow? | Avery: laugh, "BANG! Go on to the next one." [S12] | Tartakovsky, Miyazaki: leave room [S21, S22] | Gag or feeling? Contrast both |
| Sync or counterpoint? | McLaren, Reiniger: picture built on music [S70, S33] | Cocteau, Culhane: too much sync is cheap or stiff [S70] | Choose per scene |
| Expressive or fixed face? | Aardman brows, Laika replacements [S23, S78] | Trnka, Kawamoto: a mask plus light [S31, S32] | Comedy detail, or inner mystery? |
| Hinges or none? | Reiniger's wire joints [S33] | Norstein removed them [S38] | Clean silhouette, or soft life? |
| One hand or many? | Laika: "not 20 different Kubos" [S78] | Kanada: go off-model, with a visible hand [S14] | Is the character or the performance the star? |
| Blank space or full world? | Takahata's empty paper [S26] | Takahata too: fantasy must convince [S26] | Is the world known to the viewer? |
| Accident or control? | Norstein's "divine mistakes" [S46] | OReilly's fixed laws [S1] | Accident *inside* laws |
| Technique or idea? | Terry Gilliam: "Whatever works is the thing to use." [S77] | Lye, Fischinger: the material is the meaning [S86, S87] | Would the film survive another material? |
| Story first? | Adam Elliot: viewers never forgive a bad story [S43] | Lye: bodily empathy, no plot [S86] | Is it a tale or a sensation? |
| Personal style? | Cooper brings none [S5] | Kanada, Hertzfeldt are known at once | Client film, or author film? |

---

## 12. Quick choices for code makers (our reading)

1. Give each object its own clock: ones, twos, threes, or held. Keep camera and physics on ones.
2. Store poses as designed keys. Interpolate only where you *want* flow.
3. Make holds deliberate. Decide what stays alive: breath, light, fog, sound, or nothing.
4. Separate contact, reaction and settling. Contact is exact; reaction can be thoughtful.
5. Try three traditions from the map on the same five-second beat before you commit.
6. Watch once with no sound, once with no picture, once as black silhouettes.
7. Check at real speed. A contact sheet cannot show timing.

---

## 13. Gaps and not verified

- **Not opened:** *The Illusion of Life*; Williams's *The Animator's Survival Kit* (interviews only, S102; the phrase "it's all in the timing and the spacing" is SNIPPET ONLY); Johansson 1973; Michotte's book; Chion's books; Švankmajer's full Decalogue; Murch's *In the Blink of an Eye*.
- **Ebert's Miyazaki interview:** page refused; quotes checked on two pages that repeat it.
- **Cheung and others (2019):** read through the institute's news page, not the paper.
- **Hasson and others (2008):** read through a press release.
- **SNIPPET ONLY:** Miles on twos and Peter on ones as a story device in *Into the Spider-Verse*; damped motion suiting cartoon faces better than realistic ones (Hyde and others, 2013); Satoshi Kon on editing faster than live action.
- **No source found:** proof that ones or twos are preferred; an ideal hold length; any test of these psychology findings on code-made films.
- **Weak sources:** Wikipedia is used only for S73, S74, S79, S81, S83, S89, S91, S92.
- **Thin areas:** African, Latin American, Indian and Arab animation are missing from this map. That is a gap in the research, not in the world.

---

## 14. Sources (all OPENED)

**Craft: masters and critics**
- S1 David OReilly, "Basic Animation Aesthetics", repost 2011: https://patronandswag.blogspot.com/2011/01/basic-animation-aesthetics-by-david.html
- S2 Chuck Jones, *Fresh Air* interview 1989, reposted 2022: https://www.wusf.org/2022-11-24/the-fresh-air-interview-with-looney-tunes-animator-chuck-jones
- S3 Open Culture on Jones's rules, 2015: https://www.openculture.com/2015/03/chuck-jones-9-rules-for-drawing-road-runner-cartoons.html
- S7 Kunstraum Dornbirn, essay on Švankmajer (author and year not noted): https://www.kunstraumdornbirn.at/en?p=1301
- S8 AO, "Two Views of Movement", 2025 (free part only; the rest is paywalled): https://animationobsessive.substack.com/p/two-views-of-movement
- S9 Matias Poggini, "Beyond the Visible", *animationstudies 2.0*, 2018: https://blog.animationstudies.org/?p=2400
- S10 AO, "Don't Call It 'Limited' Animation", 2021: https://animationobsessive.substack.com/p/dont-call-it-limited-animation
- S11 AO, "Hayao Miyazaki and the Art of Running" (1980 essay, translated by Parker Machemer): https://animationobsessive.substack.com/p/hayao-miyazaki-on-running
- S12 Cartoon Research, Animation Anecdotes 188 (Avery, 1980 interview): https://cartoonresearch.com/index.php/animation-anecdotes-188/
- S13 Chuck Jones on Tex Avery, 1980, Cartoon Brew: https://www.cartoonbrew.com/?p=104583
- S14 Matteo Watzky, "Yoshinori Kanada and the nature of animation", Animétudes, 2021: https://animetudes.com/2021/07/21/yoshinori-kanada-and-the-nature-of-animation/
- S15 Matteo Watzky, "Directing Kanada", Animétudes, 2021: https://animetudes.com/2021/05/15/directing-kanada/
- S16 Mike Toole, "Dezaki's Due", Anime News Network, 2011: https://www.animenewsnetwork.com/the-mike-toole-show/2011-04-24
- S17 Bob Persichetti interview, Cartoon Brew, 2018: https://cartoonbrew.com/interviews/if-we-could-do-anything-our-own-way-what-would-we-do-a-conversation-with-spider-man-co-director-bob-persichetti-168009.html
- S18 Joel Crawford interview, TheWrap: https://www.thewrap.com/puss-in-boots-the-last-wish-director-joel-crawford/
- S19 Alan Hawkins, by Ian Failes, befores & afters, 2023: https://beforesandafters.com/2023/06/17/the-across-the-spider-verse-spider-punk-character-hobie-was-animated-with-different-frame-rates-for-different-parts-of-his-own-body-and-accessories/
- S21 Glenn Vanderburg, "Emptiness", 2002: https://vanderburg.org/blog/2002/09/23/emptiness.html ; No Film School, 2013: https://nofilmschool.com/2013/09/master-of-ma-director-hayao-miyazaki-set-to-retire
- S22 Genndy Tartakovsky interview, Cartoon Brew, 2019: https://www.cartoonbrew.com/interviews/primal-creator-genndy-tartakovsky-animation-is-too-fast-i-wanted-to-slow-things-down-184158.html
- S23 Trevor Hogg on *Vengeance Most Fowl*, VFX Voice, 2025: https://vfxvoice.com/?p=13144269
- S24 AO, "Breaking Away from Disney Animation", 2024: https://animationobsessive.substack.com/p/breaking-away-from-disney-animation
- S25 AO, "When Two Drawings Are Plenty", 2023: https://animationobsessive.substack.com/p/when-two-drawings-are-plenty
- S26 Isao Takahata interview, Den of Geek, 2015: https://www.denofgeek.com/?p=97238
- S27 Glen Keane interview, Den of Geek: https://www.denofgeek.com/movies/disney-legend-glen-keane-interview-tangled-computer-animation-his-heart-attack-and-ollie-johnston/
- S28 "Sincerity: Things I Heard At Disney", Wacom blog, edited by Pamela Park: https://community.wacom.com/en-us/sincerity-things-i-heard-at-disney-that-ill-never-forget
- S29 Thinking Animation (Angie Jones), on eyes: https://www.thinkinganimation.com/eyes
- S30 Animation Mentor newsletter, "Blinks", Nov 2005 (author not confirmed): https://newsletters.animationmentor.com/newsletter/1105/feature_tiptricks.html
- S31 AO, on Trnka's *A Midsummer Night's Dream*: https://animationobsessive.substack.com/p/shakespeare-and-the-puppet-master
- S32 AO, "Masks Full of Feeling" (Kawamoto): https://animationobsessive.substack.com/p/masks-full-of-feeling
- S33 Lotte Reiniger, "Scissors make films", *Sight & Sound*, 1936: https://www.bfi.org.uk/sight-and-sound/features/scissors-make-films-lotte-reiniger-creating-her-magical-animations
- S34 Masaaki Yuasa interview, Sakuga Blog, 2017: https://blog.sakugabooru.com/2017/03/29/lu-over-the-wall-masaaki-yuasa-interview-part-2
- S35 Michaël Dudok de Wit interview, The Film Stage, 2016: https://thefilmstage.com/features/the-red-turtle-director-talks-working-with-studio-ghibli-animating-sans-dialogue-more/
- S36 Yuri Norstein TV interview, 2007, translated by niffiwan: https://niffiwan.livejournal.com/4472.html
- S37 Leslie Bishko, "The Uses and Abuses of Cartoon Style in Animation", *Animation Studies* 2, 2007: https://journal.animationstudies.org/article/id/7/
- S38 AO, "Magic Paper", 2022 (hinge story quoted from Clare Kitson): https://animationobsessive.substack.com/p/magic-paper
- S39 AO, guide to Norstein: https://animationobsessive.substack.com/p/a-guide-to-yuri-norstein-hedgehog
- S40 Tomm Moore and Ross Stewart, School of Motion: https://www.schoolofmotion.com/blog/wolfwalk-on-the-wild-side-tomm-moore-and-ross-stewart
- S41 Moore and Stewart, TheWrap: https://www.thewrap.com/wolfwalkers-directors-interview-tomm-moore-ross-stewart-cartoon-saloon/
- S42 Nick Park, It's Nice That, 2024: https://www.itsnicethat.com/features/wallace-and-gromit-vengeance-most-fowl-animation-spotlight-161224
- S43 Adam Elliot, *Sight and Sound*, 2025: https://www.bfi.org.uk/sight-and-sound/interviews/audience-will-forgive-bad-animating-theyll-never-forgive-bad-story-adam-elliot-memoir-snail
- S44 Christian Linke, The Hollywood Reporter: https://www.hollywoodreporter.com/tv/tv-features/how-arcane-championed-human-intelligence-final-season-1236258103/
- S45 RedShark on *Arcane*: https://redsharknews.com/why-netflixs-arcane-looks-so-good-how-fortiche-ramped-up-the-animation-pipeline
- S46 Yuri Norstein interview, RBTH, 2016: https://www.rbth.com/longreads/animator_yuri_norshteyn/
- S53 AO, "Miyazaki, Disney and Eisenstein": https://animationobsessive.substack.com/p/miyazaki-disney-and-eisenstein-514
- S64 Niki Lindroth von Bahr, Zippy Frames: https://zippyframes.com/interviews/niki-lindroth-von-bahr-interview
- S72 AO, on *The Hand*: https://animationobsessive.substack.com/p/revisiting-one-of-the-greatest-stop
- S75 AO, "The Pressure That Made Miyazaki and Takahata": https://animationobsessive.substack.com/p/the-pressure-that-made-miyazaki-and
- S76 Masaaki Yuasa interview, Wave Motion Cannon, 2016: https://wavemotioncannon.com/2016/04/06/interview-masaaki-yuasa/
- S77 Terry Gilliam's 1974 lesson, Open Culture, 2020: https://www.openculture.com/2020/11/terry-gilliam-reveals-the-secrets-of-monty-python-animations-a-1974-how-to-guide.html
- S78 Travis Knight interview, Den of Geek, 2016: https://www.denofgeek.com/movies/travis-knight-interview-kubo-coraline-laika
- S80 BFI, "Where to begin with Norman McLaren": https://www.bfi.org.uk/features/where-begin-norman-mclaren
- S82 AO, "Paintings That Live" (Petrov): https://animationobsessive.substack.com/p/paintings-that-live
- S84 NFB blog, pinscreen, 2018: https://blog.nfb.ca/blog/2018/07/25/animation-techniques-pinscreen/
- S85 AO, Chinese ink-wash animation: https://animationobsessive.substack.com/p/animating-chinese-ink-wash-paintings
- S86 *Film Comment* on Len Lye: https://www.filmcomment.com/rep-diary-len-lye-motion-sketch/
- S87 Oskar Fischinger film notes, Center for Visual Music: https://www.centerforvisualmusic.org/Fischinger/OFFilmnotes.htm ; "Sounding Ornaments": https://www.oskarfischinger.org/Sounding.htm
- S88 John Whitney, *Digital Harmony*, full text (searched, not read in full): https://archive.org/stream/DigitalHarmony_201611/Digital%20Harmony_djvu.txt
- S90 Don Hertzfeldt interview, The Film Stage, 2015: https://thefilmstage.com/don-hertzfeldt-talks-world-of-tomorrow-the-state-of-animation-his-next-feature-and-more
- S101 Tex Avery at Chapman College, 1974, Cartoon Research (the "full animation" line was read in a reader comment on this page): https://cartoonresearch.com/index.php/in-his-own-words-tex-avery-at-chapman-college-1974/
- S102 Richard Williams interviews, Skwigly: https://skwigly.co.uk/richard-williams-interview-part-one ; https://www.skwigly.co.uk/richard-williams-interview-part-two/
- S103 Animétudes, Mushi history part 4, 2023: https://animetudes.com/2023/05/15/mushi-4-mushi-gekiga/

**Motion design and titles**
- S4 Santiago Avila, Shillington: https://www.shillingtoneducation.com/blog/motion-talks-santiago-avila
- S5 Kyle Cooper, Revert to Saved, 2009: https://reverttosaved.com/2009/03/26/from-the-archives-an-interview-with-kyle-cooper/
- S6 *Se7en*, Art of the Title: https://www.artofthetitle.com/title/se7en/
- S52 Greg Stewart, School of Motion: https://schoolofmotion.com/blog/behind-the-keyframes-greg-stewart
- S93 Jason Kottke on Saul Bass's strategy, 2019: https://kottke.org/19/06/i-want-to-make-beautiful-things-even-if-nobody-cares
- S94 Giant Ant, *Communication Arts*: https://commarts.com/features/giant-ant
- S95 Tom Allen, Creative Bloq: https://www.creativebloq.com/professional-development/creative-careers/the-amount-of-ai-slop-were-served-is-incredible-5-questions-with-tom-allen
- S96 Kylie Matulick and Todd Mueller of Psyop, Motionographer, 2006: https://motionographer.com/2006/07/25/interview-kylie-matulick-and-todd-mueller-of-psyop/
- S97 "Understanding Patrick Clair", Motionographer, 2018: https://motionographer.com/2018/01/31/understanding-patrick-clair/
- S98 *99% Invisible*, "Top Billing": https://99percentinvisible.org/episode/top-billing/transcript
- S99 Saul and Elaine Bass, Art of the Title: https://www.artofthetitle.com/feature/the-title-design-of-saul-and-elaine-bass/
- S100 Johnny Kelly, shots: https://shots.net/news/view/johnny-kelly-talks-animation

**Research**
- S20 Chuang, "Dynamic Frame Rate", SIGGRAPH poster, 2016 (archive page): https://history.siggraph.org/?p=86924
- S47 Mital, Smith, Hill, Henderson, *Cognitive Computation* 3, 2011: https://homepages.inf.ed.ac.uk/rhill2/pubs/Mital_(2011)_Clustering_of_gaze_during_dynamic_scene_viewing.pdf
- S48 Smith and Henderson, "Edit Blindness", *Journal of Eye Movement Research* 2(2), 2008: https://bop.unibe.ch/JEMR/article/download/2264/3460/8488
- S49 Loschky, Larson, Magliano, Smith, *PLoS ONE*, 2015: https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0142474
- S50 New York University release on Hasson and others, 2008: https://www.eurekalert.org/news-releases/645189
- S51 Tim J. Smith, "The Attentional Theory of Cinematic Continuity", *Projections* 6(1), 2012: https://ualresearchonline.arts.ac.uk/id/eprint/21187/2/6679.pdf
- S54 Zacks, Speer, Swallow, Maley, *Frontiers in Human Neuroscience* 4:168, 2010: https://www.frontiersin.org/journals/human-neuroscience/articles/10.3389/fnhum.2010.00168/pdf
- S55 Cutting and others, *Cognitive Research: Principles and Implications* 3:8, 2018: https://rd.springer.com/content/pdf/10.1186/s41235-018-0091-x.pdf
- S56 Heider and Simmel, "An Experimental Study of Apparent Behavior", 1944: https://pdodds.w3.uvm.edu/research/papers/others/1944/heider1944a.pdf
- S57 Scholl and Tremoulet, *Trends in Cognitive Sciences* 4(8), 2000: https://www.gwern.net/doc/philosophy/mind/2000-scholl.pdf
- S58 Gao, Newman, Scholl, "The psychophysics of chasing", *Cognitive Psychology* 59, 2009: https://taogao.comm.ucla.edu/static/pdf/The%20psychophysics%20of%20chasing_Gao%20Newman%20Scholl_2009.pdf
- S59 Thirkettle, Benton, Scott-Samuel, *Journal of Vision* 9(3):28, 2009: https://research-information.bris.ac.uk/ws/files/7207640/JoV.2009.pdf
- S60 Schmidt and others, *Cognition* 251, 2024: https://jlupub.ub.uni-giessen.de/bitstreams/a2486f36-f68e-4971-8329-b299e07d43e7/download
- S61 Gielniak and Thomaz, HRI, 2012: https://sites.cc.gatech.edu/social-machines/papers/gielniak12_hri_exaggeration.pdf
- S62 Glocker and others, *Ethology*, 2009 (repository page): https://repository.upenn.edu/cog_neuro_pubs/11
- S63 Nittono and others, *PLoS ONE*, 2012: https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0046362
- S65 Summer Allen, "The Science of Awe", 2018: https://ggsc.berkeley.edu/images/uploads/GGSC-JTF_White_Paper-Awe_FINAL.pdf?os=0 ; Monroy dissertation, 2022: https://escholarship.org/content/qt4gh6j92p/qt4gh6j92p.pdf
- S66 Max Planck Society on Cheung and others, 2019: https://www.mpg.de/14119325/the-science-of-a-billboard-hit-song

**Sound and editing**
- S67 Rule of Six, University of Texas course wiki: https://wikis.utexas.edu/display/rtf318/Murch%27s+Rule+of+Six
- S68 Chion's synchresis, USC Scalar: https://scalar.usc.edu/works/audiovisualities/synchresis ; FilmSound: https://filmsound.org/chion/sync.htm
- S69 Walter Murch, "Dense Clarity – Clear Density", *Transom Review* 5(1), 2005: https://rompus-public.pages.dev/portfolio/dense_clarity_by_walter_murch.pdf
- S70 AO, "The Rise and Fall of 'Mickey-Mousing'": https://animationobsessive.substack.com/p/hearing-what-you-see
- S71 Chuck Jones, "Music and the Animated Cartoon", 1946, excerpt at Cartoon Research: https://cartoonresearch.com/?p=75686

**Encyclopedia pages (weak; read as background)**
- S73 https://en.wikipedia.org/wiki/Rubber_hose_animation
- S74 https://en.wikipedia.org/wiki/The_Dover_Boys_at_Pimento_University
- S79 https://en.wikipedia.org/wiki/Street_of_Crocodiles_(film)
- S81 https://en.wikipedia.org/wiki/Clay_animation
- S83 https://en.wikipedia.org/wiki/Sand_animation
- S89 https://en.wikipedia.org/wiki/Waking_Life
- S91 https://en.wikipedia.org/wiki/La_Jet%C3%A9e
- S92 https://en.wikipedia.org/wiki/Kinetic_typography
