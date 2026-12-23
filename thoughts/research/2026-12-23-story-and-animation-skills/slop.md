# Generic work in video, animation, commercials, scripts and narration

Research notes, 23 December 2026. Input for an agent skill.

**Purpose.** Help an agent notice a default it did not choose, and replace it with a choice that comes from the subject and the person. This is not a list of forbidden looks. Every entry says when the default is right.

**How to read it**
- `[S12]` points to the source list at the end. Each source there is marked OPENED, SNIPPET ONLY or NOT VERIFIED.
- "Ways out" are my working suggestions unless a source is cited beside them. Nobody has tested them as a set.
- "Evidence" is graded in words: study, vendor data, practitioner opinion. Vendor data comes from firms that sell the testing or the tool.

---

## 1. What the evidence says

### "Slop" is about the act, not the look
- Simon Willison (May 2024) uses it for content "mindlessly generated and thrust upon someone who didn't ask for it". He also says "not all AI-generated content is slop" [S1]. His test is review and consent, not colour or font.
- Merriam-Webster's 2025 word of the year was "slop": low-quality digital content, usually made in quantity with AI [S2].
- Creative Boom asked creatives what they were tired of in 2026. Minimalism and maximalism both made the list. The writer says the complaints "aren't really about aesthetics; they're about intention" [S3].
- Ted Chiang's version: art comes from many choices. A short prompt makes few of them, so the system fills in the rest, often with an average of what others chose [S4]. So, for an agent: **a default is a choice nobody made.**

### Audiences: the critics and the test panels disagree
**Against AI-made ads**
- NielsenIQ (Dec 2024; over 2,000 people, EEG on about 150): viewers identified most of the AI ads and found them more "annoying", "boring" and "confusing". Even AI ads seen as high quality gave weaker memory activation. The same ads did reinforce existing brand associations [S5].
- Toys "R" Us (June 2024, Sora) drew mockery. The company called it a successful test [S6].
- McDonald's Netherlands (Dec 2025) withdrew a 45-second AI Christmas ad within days. Some critics objected to the idea, not the tool. One called it "just a bad idea for a commercial" [S7].

**Against the critics**
- Coca-Cola's AI "Holidays Are Coming" was attacked by artists in 2024 [S8] and again in 2025 [S9]. System1's viewer panel gave the 2025 film 5.9 Stars, its maximum. Few viewers mentioned AI [S10]. The 2026 60-second film topped System1's UK Christmas list on a tiebreak, one of nine ads at the ceiling [S11].
- System1 credits decades of the same trucks and music, "rather than the technology". The scores are predictions, not sales, and System1 sells the test. The same report says Coca-Cola's own US holiday spot dropped generative AI in 2026 [S11].
- Kantar (Nov 2025; hundreds of ads using GenAI somewhere): results landed across the whole range. Over 40% of ads with seamless use reached the top tier for branded cut-through. Ads with obvious, distracting AI did worse, and branding was lower on average [S12].
- A field study of display ads (working paper, Jan 2025; over 16 billion impressions): AI images matched human ones on click-through on average, and beat them only when they did not look AI-made [S13].

**Labels change the judgement**
- Non-experts could not tell AI poems from famous poets' work (46.6% accuracy) and rated the AI poems higher. Told a poem was AI-made, they marked it down [S14]. Ernest Davis replies that the AI poems were incompetent and banal [S15].
- Listeners who heard identical voice clips trusted the "human" label more than the "AI" label [S16].
- Disclosure findings for product images are mixed. One 2026 experiment found lower appeal for practical products, plus a positive direct effect on purchase intention [S17].

**What to take from this.** Do not promise that generic work fails, or that viewers will spot AI. The safer claim is about indifference. For System1, "neutral" is the most common response to an average TV ad: 52% in the UK and 47% in the US [S18]. The main risk is that nobody feels anything.

### Why sameness happens
1. **Preference for the typical.** RLHF lowers output diversity compared with supervised tuning [S19]. A later paper traces part of this to the raters, who favour familiar text. In human-only preference data they chose the more typical answer 51.6% to 60.8% of the time [S20].
2. **A shared pool.** 25 models each wrote 50 metaphors about time. Two clusters dominated: time is a river, time is a weaver [S21]. Switching model is a weak fix.
3. **One good answer hides it.** GPT-4 continued a Kafka story 100 times. In 50, the policeman said to take the second left. Sixteen mentioned a bakery. In Kafka's text he says "Give it up!" and turns away [S22]. Read alone, any one version looks fine.
4. **Help raises each piece and flattens the set.** Writers given AI ideas made stories rated better and also more alike [S23].
5. **People do this too.** Asked to invent creatures for another planet, people built on the Earth animals that came to mind first. Asking for maximum creativity did not remove the effect [S24]. So "be original" is a poor instruction.
6. **Shared references, tools and caution.** Goodspeed calls the first one the "moodboard effect" [S25]. One account traces purple AI websites to a demo button colour in Tailwind UI [S26]. The Fashion Law links look-alike logos to risk-averse owners and to a few studios doing many rebrands [S27].

---

## 2. Method: how to notice a default

**The swap test.** Put a competitor's name on the work. If nothing breaks, that part is a default. Repeat for story, words, picture, motion and sound.

**The ten-times test.** Imagine the same brief run ten times. Which parts would come back each time? Those are the second left at the bakery [S22]. If you can, generate several and compare them.

**The origin question.** For each strong element, finish this sentence: "It is this way because ___." Good endings name the subject, the person, the audience or the job. Weak endings are "it looks modern", "it adds energy" or "it felt plain".

**Ask for a spread, then choose.** Verbalized Sampling asks a model for several answers with their probabilities. It raised diversity 1.6 to 2.1 times in creative writing tests [S20]. In people, later ideas in a session tend to be rated more creative than early ones [S28]. So write the obvious ideas down first, then continue. Keep an obvious one if it wins on merit.

**Give a positive anchor, not only bans.** Dogme 95's founders described their method as asking "What do we always use?" and then banning it [S29]. A ban makes room. It does not say what goes there. A public checklist of AI interface tells now lists its own side effect: remove purple gradients and the model moves to cream paper, a high-contrast serif and a mono font. It calls this the "second-order" trap [S30]. Anthropic's own design skill names the same cream-and-terracotta cluster, and says such traits are "legitimate for some briefs" [S31]. **Bans push the work to the second most likely answer. Facts from the subject are what move it somewhere new.**

**Collect before you compose.** Before any style decision, gather five to ten things that are true only of this subject: an object, a sound, a phrase a real user says, a number with its source, a place, a gesture, a failure. If they are missing, ask the person or look at the product. Never invent them. A made-up detail is worse than a plain general line.

**Generate and audit in separate passes.** First pass: build from the facts. Second pass: hunt for defaults. One author reports that keeping the reason beside each rule helps an agent catch cases the list never named [S32].

---

## 3. The defaults

Format: what I notice, the question, three ways out, when the default is right.

### A. Idea and story

#### A1. The story where nothing is at stake
**Notice.** A mild problem, a warm reunion or a tidy fix, a calm ending. 11,800 GPT-4o-mini stories "for" 236 countries mostly share one plot: a small town, a minor conflict, tradition restored through a community event. Real conflict is cleaned up and romance is almost absent [S33]. Video shows the same pull. Seven documentary professionals watched Sora clips made from Oscar-winning documentary taglines. One said anything signalling tension "was abandoned in these videos" [S34].
**Ask.** What could go wrong here, for whom, and what do they lose?
**Ways out**
1. Start at the point of failure and show its real cost: minutes, money, embarrassment.
2. Let one thing stay unsolved at the end, if that is the truth.
3. Give someone a reason to say no. Let the film answer that reason.

**When the default is right.** Safety, health or grief messages where calm is the job. A 15-second reminder. A brand whose long-running promise is comfort.

#### A2. The stock person in the stock place
**Notice.** The first name, job and place that arrive. In 20,000 stories from four models, 11 words appear in 88.3%: Elias, Mara, Elara, lighthouse, keeper, clockmaker and others [S35]. The authors found these words far less often in published fiction, web data and the training stories they could inspect. Copying common stories does not explain it.
**Ask.** Who is really in this situation? How do we know?
**Ways out**
1. Use a real person, with permission, or the actual role from the brief.
2. Drop the name. Identify the person by what they are doing.
3. Choose details by checking them against the place, date and trade. A random name generator swaps one arbitrary choice for another.

**When it is right.** Placeholder names in a wireframe. Fable, parody or folk tale. A real Elias.

#### A3. The category script
**Notice.** The film follows its category. System1 describes B2B software as robotic voiceover, product demos and staged testimonials [S36]. A count of 80 SaaS feature videos found 81% with voiceover and 48% in one format: narrated, 46 to 90 seconds [S37].
**Ask.** What does every film in this category do in its first five seconds? Do we have a reason to do it?
**Ways out**
1. Follow one object through the film (a request, an invoice, a file), so that events cause each other [S38].
2. Borrow the form of something in the user's world: an inspection, a recipe, a match report.
3. Cut to one claim and prove it on screen. For each scene ask which belief becomes harder to justify without it [S38].

**When it is right.** When people need to compare like with like, or must follow steps. When the change is small and the user already knows the product.

#### A4. The values anthem
**Notice.** Big nouns over mixed footage: progress, community, people. Kendra Eash's 2014 parody opens with "vague words that are synonyms for progress" paired with a high-speed train. The virtues in it are "words we chose from a list" [S39]. Dissolve then made it as a film from its own stock clips [S40].
**Ask.** What did the company do, on what date, that shows this?
**Ways out**
1. Replace the value with one act and its cost.
2. Let someone affected say it, in their own words.
3. Say less. State what you make and for whom.

**When it is right.** When the organisation has earned the claim and the occasion is shared: an anniversary, a memorial, a team event. In a crisis, common words can be the clear ones, as BBH Labs argued about the 2020 pandemic ads. It also noted that a supercut makes films look more alike than they are [S41].

### B. Words

#### B1. Inflated importance
**Notice.** A plain fact is given a grand meaning. Wikipedia's field guide lists phrases such as "stands as", "pivotal moment" and "evolving landscape". Its explanation is the useful part: rare specific facts get replaced by common positive ones [S42]. An invention becomes "revolutionary" and the invention itself disappears.
**Ask.** What fact is this adjective standing in for?
**Ways out**
1. Swap the judgement for the evidence. Strunk's pair: "A period of unfavorable weather set in" against "It rained every day for a week" [S43].
2. Stop after the fact. Let the viewer decide that it matters.
3. State the size honestly: "This saves one step." Small and true beats large and vague.

**When it is right.** When the thing really was a turning point and you can say why. In comedy, when the inflation is the joke.

#### B2. One dense register for everything
**Notice.** Stacked nouns and trailing "-ing" clauses: "..., helping teams move faster". Instruction-tuned models used present participial clauses at 2 to 5 times the human rate, and nominalisations at 1.5 to 2 times, even when told to match informal speech. Base models were closer to people [S44]. Narration suffers most, because the ear cannot go back.
**Ask.** Would the person who does this job say this sentence out loud?
**Ways out**
1. Turn nouns back into verbs, with a person doing them.
2. Record someone explaining it without a script. Write from the transcript.
3. Split picture and voice. If the screen shows it, the voice says something else or nothing.

**When it is right.** Legal, medical or technical text where the noun is the exact term. A character who talks like that.

#### B3. Ready-made phrases
**Notice.** The line arrived whole. Orwell compares such prose to parts of a "prefabricated hen-house" and says to "let the meaning choose the word" [S45]. Taglines do it too: one strategist collected 27 brand lines built on "Find Your X" [S25]. Word lists date quickly: "delves" ran at 28 times its expected rate in 2024 biomedical abstracts [S46], but the next set will be different.
**Ask.** What did I see in my mind before the sentence came?
**Ways out**
1. Picture the thing first, then describe it. Orwell's order [S45].
2. Revise by asking "why?" of each vague claim. Saunders starts from a flat insult about Bob. He ends with a man snapping at a barista who reminds him of his dead wife. He credits the "pursuit of specificity" [S47].
3. Use the user's own phrase from a ticket, review or call, with permission.

**When it is right.** Interface labels, safety lines and legal lines should be conventional. A known phrase also works when you mean to twist it.

#### B4. Rhythm on repeat
**Notice.** Three items every time. "Not X, but Y" every time. A short punchline after each paragraph. Wikipedia lists the rule of three as an LLM habit [S42]. The fault is the repeat, not the device.
**Ask.** Are there really three? Did the last beat have this shape too?
**Ways out**
1. Count the things. Two is fine. So is five.
2. Read three scenes aloud in a row and change the shape of the middle one.
3. End on the plain fact, without the closing line.

**When it is right.** Three items that are three. A slogan, a joke or a speech, where the pattern carries memory.

### C. Pictures

#### C1. The house look of the moment
**Notice.** You reached for a palette, font and layout before you knew the subject. It may be a purple gradient, a dark screen with glow, or cream paper with a serif. All three can be defaults.
**Ask.** Which thing in the subject has this colour, texture or shape?
**Ways out**
1. Take the palette from the product, the workplace or the material. Write down where each colour came from.
2. Choose type by who used it and where it was read, and test it at real size on screen.
3. Search outside the usual feeds: manuals, archives, tools, packaging, buildings. Creative Bloq gives similar advice about books, film and architecture [S48].

**When it is right.** The brand owns the look. The person asked for it. The subject really is purple. The gradient does a job, such as showing heat or time. Coca-Cola's trucks are repetition used as an asset [S10]. **Sameness with yourself is memory. Sameness with everyone else is camouflage.**

#### C2. The illustrative stock scene
**Notice.** The picture could sit under any sentence: a handshake, a skyline, a lab coat, laughter at a laptop. Eash's poem is a shot list of these [S39].
**Ask.** What would a person standing there see that I have not shown?
**Ways out**
1. Show the thing itself: the real screen, the real desk, the real part.
2. Show the trace of an event rather than its symbol: the queue, the crossed-out line, the cold coffee, if they are true here.
3. Use no picture. Hold on a word, a sound or black.

**When it is right.** Quick orientation. Privacy, when real people or data must not be shown. When it is honest about being generic.

#### C3. Blaming a style (or hiding in one)
**Notice.** "Corporate Memphis" is the usual example of soulless work. Illustrator Julien Posture argues that the label lumped many artists together and treated the mere presence of flat art as proof of laziness. He thinks the real anger was about working conditions [S49].
**Ask.** What does this drawing know about its subject?
**Ways out**
1. Keep the style and put one observed action into it.
2. Let the subject set the rules of the drawing. The Spider-Verse team dropped motion blur because comics were their source, then had to invent drawn lines and smears to replace it [S50].
3. Commission a person whose view fits, if that is possible.

**When it is right.** Flat, simple figures work at small sizes, across languages and in instructions.

#### C4. Glossy and evenly lit
**Notice.** Soft light from nowhere, rich colour, perfect surfaces. A vendor's list of AI-video tells names flat sourceless light, strong saturation and over-smooth camera motion, and calls these untouched defaults rather than technical limits [S51]. In the display-ad study, people also read strong saturation as AI-made [S13].
**Ask.** Where is the light coming from, and what time is it?
**Ways out**
1. Name one light source and let part of the frame go dark.
2. Keep evidence of use: wear, dust, an untidy cable, when it is true to the subject.
3. Match material to meaning. Rough is not automatically honest.

**When it is right.** Cosmetics, food, jewellery, or a render whose job is to show form clearly.

### D. Motion

#### D1. Everything fades up
**Notice.** Each element enters with the same fade and small rise. Anthropic's design skill calls fade-and-slide-up entrances on every section "the generic default" and prefers one orchestrated moment [S31].
**Ask.** Where was this thing before, and why does it arrive now?
**Ways out**
1. Let it already be there when the shot opens.
2. Bring it from its cause: out of the button, the hand, the previous shape.
3. Cut. A hard cut on the word is also an entrance.

**When it is right.** Quiet captions, long lists, reduced-motion versions, and scenes where attention belongs elsewhere.

#### D2. One curve for all things
**Notice.** Every move has the same duration and the same ease. Kowalski finds the built-in CSS curves too weak and almost never uses them [S52]. NN/g advises easing over linear motion for interfaces [S53].
**Ask.** How heavy is it, what moves it, and what stops it?
**Ways out**
1. Give each kind of object its own behaviour: paper, metal, cursor, alarm. Keep to that.
2. Vary duration with distance and size, then put a hold beside a fast move.
3. Break smoothness on purpose. Spider-Verse was animated mostly on twos, because smoothness felt wrong for a comic [S50].

**When it is right.** A product interface, where consistent motion is how people learn the system. Linear motion suits machines, clocks and conveyor belts.

#### D3. Floating and slow
**Notice.** Things drift, nothing lands, and no action causes another. The makers of an early Sora short found many clips came out at roughly 50 to 75% speed without asking, and had to retime them so it did not feel like "a big slowmo project" [S54]. One tool vendor explains the attraction: smaller changes between frames give a model fewer chances to distort things. It adds that five slow shots in a row "read as repetitive" [S55].
**Ask.** What did this movement change?
**Ways out**
1. Show contact: anticipation, hit, settle, and the effect on something nearby.
2. Retime to real speed first. Slow down only the moment that deserves it.
3. Order shots as cause and effect. If two shots can swap places without loss, link them or cut one.

**When it is right.** Water, space, dreams, grief, or a slow look at an object someone needs to examine.

#### D4. The camera never stops
**Notice.** A constant push-in or orbit. Filmmaking guides note that moving the camera to keep things interesting has become a trend [S56], and that easy sliders made the track the overused move [S57].
**Ask.** Who or what is making the camera move?
**Ways out**
1. Lock the frame and let something move inside it.
2. Save one move for the moment of realisation or decision.
3. Tie the move to an action: follow the cursor, the hand or the object, and stop when it stops.

**When it is right.** Unmotivated moves can carry dread or insight. The dolly zoom in *Jaws* is the standard example [S56]. Orbiting a product to show its shape is also a reason.

#### D5. Words that perform
**Notice.** Each word flies, scales or bounces. Creative Boom's respondents named "motion for motion's sake", and one called it dishonest [S3].
**Ask.** Would the sentence lose meaning if it stood still?
**Ways out**
1. Animate the one word whose meaning is movement or change.
2. Time text to breath and sense, not to every beat.
3. Leave it still long enough to be read twice.

**When it is right.** Lyric videos, sound-off social clips, title sequences, and jokes about shouting.

#### D6. Shots of equal length
**Notice.** Every shot lasts about as long as the clip the tool gave you, or as long as one bar of music.
**Ask.** When has the viewer understood this? When do they start to feel it?
**Ways out**
1. Cut on understanding. Murch puts emotion first in his ranked reasons for a cut, above story and rhythm [S58].
2. Let one shot run too long on purpose, then follow it with a very short one.
3. Mute the music and cut again.

**When it is right.** Montage, dance, comparison grids, or any pattern you plan to break.

### E. Sound

#### E1. Music that swells all the way
**Notice.** A pad, a rising build and a lift at the logo, from first frame to last. Every Frame a Painting blamed bland blockbuster scores partly on temp tracks that end up steering the final score [S59]. Dan Golding disagreed: temp music is old and helped shape *Star Wars*. He points to digital scoring tools [S60].
**Ask.** What does the music tell us that the picture does not? Carter Burwell dislikes music that tells him something "before I can figure it out for myself" [S59].
**Ways out**
1. Start with the sounds of the place. Add music only where they fail.
2. Take the music out before the key moment and leave the room tone.
3. Build a small motif from a sound in the product or the work.

**When it is right.** A real celebration. A trailer. A brand with its own tune. Music also hides poor location sound, which is an honest production reason.

#### E2. The voice with one melody
**Notice.** Each sentence rises and falls the same way. A Language Log reader said of an AI-read magazine article that the pattern is fine once, "but repeated 50 times in a row is awful". Mark Liberman plotted pitch and found the human reading more varied. He suspects the hard part is matching melody to the sense of the text [S61]. A flat voice may still be understood: a 2016 study found no significant comprehension gap between natural and ordinary synthetic speech [S62].
**Ask.** Which word is the news in this sentence?
**Ways out**
1. Mark one stressed word per sentence, and mark where the speaker stops to think.
2. Write for the voice: unequal sentences, a question, an unfinished thought.
3. Use a real person who knows the subject, or use no voice.

**When it is right.** Accessibility reading, long reference material, status messages, or a character who is a machine.

### F. The escape that becomes a default

#### F1. Anti-slop as a style
**Notice.** Grain, wobble, handwriting, serif and cream, lower-case confessions, forced typos. BUCK predicted for 2026 that "Imperfection is the signal, not the flaw". In the same piece it warned that maximalism can be "decorative chaos masking minimal intent" [S63]. Dogme went the same way: its founders grew sceptical as others read the manifesto as a brand or a genre [S29].
**Ask.** Did this mistake happen, or did I add it?
**Ways out**
1. Let texture come from the real process: the actual sketch, the actual take.
2. Put the effort somewhere useful, such as better evidence or a harder shot.
3. Choose plain. Plain and right needs no costume.

**When it is right.** When the hand-made process is real, or when the subject is craft.

---

## 4. What gets people out

**Specific, observed detail.** Orwell, Strunk and Saunders reach the same advice from three directions [S43][S45][S47]. System1's Orlando Wood gives the film version: can the viewer answer who is involved, what happens and where it is set? He links character, incident and place to larger business effects [S64]. This is vendor data, but the three questions stand without it.

**Effort the viewer can see.** In a study of about 4,000 consumers, higher perceived expense and effort went with better brand attitudes and more word of mouth [S65]. People also value the same work more when told it took longer [S66], and some paid up to 17% more for handmade goods [S67]. The key word is *perceived*. The makers of the McDonald's film said ten people worked on it full time for five weeks [S7]. Viewers did not see that. **Hours do not count unless they show up as decisions on screen.** Never claim effort or handwork that did not happen.

**A point of view.** One sentence somebody could disagree with, owned by the person. If the brief has none, ask: "What do you believe about this that others in your field would argue with?" Do not make one up for them.

**Constraints from the subject.** Dogme's rules took 45 minutes to write [S29]. One or two are enough: only sounds from the workshop, one camera position, no adjectives. Pick rules that remove your habit on this job.

**Style after concept.** Motion designer Sander van Dijk starts by asking which medium and graphic style will communicate the concept best. Jorge Estrada (JR Canest) says nobody can claim not to be influenced by trends [S68].

---

## 5. False positives and fairness

- **Human guesses about AI text are poor.** In six experiments with 4,600 people, accuracy in the main tests was 50 to 52%. People took rare word pairs and long words as signs of AI, though most such texts were human. They linked contractions and first-person writing to humans, and a model can fake both [S69].
- **Detectors hurt second-language writers.** Seven detectors wrongly flagged 61% of 91 TOEFL essays on average, and were near perfect on US school essays. Enriching the vocabulary cut the false flags, so simple, regular English was being punished [S70]. (2023 detectors, small sample.) So: **plain, repetitive or formal English is not evidence of a machine or of laziness.** Do not "humanise" someone's voice into native idiom. In one study, AI suggestions already pulled Indian writers toward Western styles [S71].
- **Artists get falsely accused.** Ben Moran was banned from r/Art over a picture that looked AI-made, and a moderator told him to "find a different style" [S72].
- **The em dash.** It has a long human history [S73]. Wikipedia lists its overuse as a sign only in combination with others. Editors there also claim that models now told to avoid it use less varied punctuation, though that line is tagged as needing a citation [S42].
- **Also innocent on their own:** three-part lists, Inter, gradients, cards, voiceover, a slow push-in, a happy ending, correct grammar.
- **Signs are not the fault.** Wikipedia's guide asks editors not to treat the listed signs as the problem to fix, because that "could just make detection harder" [S42]. Removing tells from an empty script leaves an empty script.

**Rule for the skill:** never tell a person their work "looks like AI". Say what is missing: "I can't tell who this is for", or "this scene could belong to any product".

---

## 6. A short working routine

1. Write the job in one line: who watches, and what should change for them.
2. List five to ten true specifics. Ask for what is missing. Mark unknowns as unknown.
3. Write the default version in three lines on purpose. Now you can see it.
4. Offer three directions, each built on a different specific. Not three styles of one idea.
5. Choose with the person. Record the reason for each big choice.
6. Decide where the boldness goes, and keep it to one place [S31]. Make everything else quiet.
7. Audit in a separate pass: swap test, origin question, then section 3 by layer.
8. For each default found: **keep it with a reason, change it, or remove it.** Keeping is a real option.
9. Check the escape. Is the new version just the current anti-default look?
10. Compare with your last few pieces. If they share a look nobody asked for, that is your house style leaking in.

---

## 7. Limits and open conflicts

- No controlled study was found on default easing, fade-up entrances, constant camera movement or kinetic type. Those entries rest on practitioner opinion.
- No study was found that compares AI and human narration for ad results.
- Much AI-video criticism comes from companies that sell AI video tools [S51][S55].
- Most story studies use short prompts and small or older models. Behaviour with a rich brief may differ.
- A newer paper's title calls the "later ideas are better" effect tiny (SNIPPET ONLY: https://www.mdpi.com/2079-3200/14/6/100).
- Search summaries of the published version of [S13] (*Marketing Science*) give different figures and partly different visual cues. Only the January 2025 working paper was opened. Do not build rules on its cue list.
- Tells expire. Prefer the questions to the lists.

---

## 8. Sources

OPENED = I retrieved the page or paper text and read the parts used. It does not mean every long paper was read in full.

| # | Source | Status |
|---|---|---|
| S1 | Simon Willison, "Slop is the new name for unwanted AI-generated content", 2024. https://simonwillison.net/2024/May/8/slop/ | OPENED |
| S2 | TechCrunch, "Merriam-Webster names 'slop' the word of the year", 2025. https://techcrunch.com/2025/12/15/merriam-webster-names-slop-the-word-of-the-year/ (the dictionary's own page refused access) | OPENED |
| S3 | Tom May, "10 trends that creatives are so over in 2026", Creative Boom, 2026. https://www.creativeboom.com/insight/10-trends-creatives-are-so-over-in-2026/ | OPENED |
| S4 | Ted Chiang, "Why A.I. Isn't Going to Make Art", The New Yorker, 2024. https://www.newyorker.com/culture/the-weekend-essay/why-ai-isnt-going-to-make-art | OPENED |
| S5 | NIQ press release on AI-generated ads, 2024. https://nielseniq.com/global/en/news-center/2024/niq-research-uncovers-hidden-consumer-attitudes-toward-ai-generated-ads/ | OPENED (press release, not the report) |
| S6 | NBC News on the Toys "R" Us AI video, 2024. https://www.nbcnews.com/tech/internet/toys-r-us-ai-video-ad-controversy-explained-commercial-rcna159030 | OPENED |
| S7 | NBC News on the McDonald's Netherlands ad, 2025. https://www.nbcnews.com/world/europe/mcdonalds-ai-generated-christmas-advert-social-media-backlash-rcna248590 | OPENED |
| S8 | NBC News on Coca-Cola's AI holiday video, 2024. https://www.nbcnews.com/news/amp/rcna180665 | OPENED |
| S9 | The Hollywood Reporter, interview with Jason Zada, 2025. https://www.hollywoodreporter.com/business/digital/ai-coke-ad-holiday-studio-interview-1236420358/ | OPENED |
| S10 | Tom Ewing, "AI or No AI, Coke Gets the Christmas Love", System1, 2025. https://system1group.com/ad-of-the-week/ai-or-no-ai-coke-gets-the-christmas-love | OPENED (vendor) |
| S11 | Luis Rijo, PPC Land on System1's 2026 Christmas ranking, 2026. https://ppc.land/coca-colas-ai-made-ad-wins-system1s-christmas-ranking-on-a-tiebreak/ | OPENED |
| S12 | Ecem Erdem and Věra Šídlová, "Rethinking AI-generated advertising", Kantar, 2025. https://www.kantar.com/inspiration/advertising-media/rethinking-ai-generated-advertising | OPENED (vendor) |
| S13 | Exner, Hartmann, Netzer, Zhang, "AI in disguise", working paper, Jan 2025. https://www.columbia.edu/~on2110/Papers/AI_in_disguise.pdf | OPENED (journal version SNIPPET ONLY) |
| S14 | Porter and Machery, Scientific Reports, 2024. https://www.nature.com/articles/s41598-024-76900-1 | OPENED |
| S15 | Ernest Davis, "ChatGPT's Poetry is Incompetent and Banal", 2024. https://cs.nyu.edu/~davise/papers/GPT-Poetry.pdf | OPENED |
| S16 | Fan and Liu, "When Machines Speak with Feeling", Cognitive Science Society proceedings, year not confirmed. https://journalpub.escholarship.org/cognitivesciencesociety/article/49426/galley/37388/download | OPENED (abstract; N = 38 and 53) |
| S17 | Yang, Liu, He, Chu, Frontiers in Computer Science, 2026. https://www.frontiersin.org/journals/computer-science/articles/10.3389/fcomp.2026.1860932/full | OPENED |
| S18 | Freddie Laughton, "The Extraordinary Cost of Dull", System1, 2024. https://system1group.com/blog/the-extraordinary-cost-of-dull | OPENED (vendor) |
| S19 | Kirk et al., "Understanding the Effects of RLHF on LLM Generalisation and Diversity", ICLR 2024. https://arxiv.org/pdf/2310.06452 | OPENED |
| S20 | Zhang et al., "Verbalized Sampling", arXiv 2025, v4 2026. https://arxiv.org/pdf/2510.01171 | OPENED |
| S21 | Jiang et al., "Artificial Hivemind", 2025. https://arxiv.org/pdf/2510.22954 | OPENED |
| S22 | Xu et al., "Echoes in AI", PNAS, 2025. https://arxiv.org/pdf/2501.00273 | OPENED |
| S23 | Doshi and Hauser, generative AI and story diversity, 2023 preprint of a 2024 Science Advances paper. https://arxiv.org/pdf/2312.00506 | OPENED (preprint) |
| S24 | Ward et al., "The role of graded category structure in imaginative thought", Memory & Cognition, 2002. https://link.springer.com/content/pdf/10.3758%2FBF03195281.pdf | OPENED |
| S25 | Alex Murrell, "The Age of Average", 2023. https://www.alexmurrell.co.uk/articles/the-age-of-average (quotes Elizabeth Goodspeed and Shai Idelson) | OPENED (those two are second-hand) |
| S26 | Alan West, on Tailwind's indigo-500, DEV, 2026. https://dev.to/alanwest/why-every-ai-built-website-looks-the-same-blame-tailwinds-indigo-500-3h2p | OPENED (Adam Wathan's own post NOT VERIFIED) |
| S27 | The Fashion Law, "Blanding", 2018. https://www.thefashionlaw.com/blanding-what-is-it-how-did-we-get-here-and-what-does-it-mean-going-forward/ | OPENED |
| S28 | Beaty and Silvia, serial order effect, 2012. https://beatylab.la.psu.edu/files/2020/08/2012_Beaty_PACA.pdf | OPENED |
| S29 | Danish Film Institute, "Dogme Revisited", 2015 (inferred from its text). https://www.dfi.dk/en/english/dogme-revisited ; rules and later reception: https://en.wikipedia.org/wiki/Dogme_95 | OPENED |
| S30 | Taylor Finley (birep), "LLM UI Smells & How to Avoid Them", gist, 2026. https://gist.github.com/birep/bb865b2799d3f86d55fde62d7911afbb | OPENED (author says it was made for agents and reads as LLM text) |
| S31 | Anthropic, frontend-design skill, undated. https://raw.githubusercontent.com/anthropics/skills/main/skills/frontend-design/SKILL.md | OPENED |
| S32 | Superlinear Academy, on the UI smells checklist, 2026. https://yage.ai/share/llm-ui-smells-two-step-audit-en-20261212.md | OPENED (labelled "100% AI generated"; weak source, used for one reported remark) |
| S33 | Rettberg and Wigers, "AI-generated stories favour stability over change", 2025. https://arxiv.org/pdf/2507.22445 | OPENED (version read was awaiting peer review) |
| S34 | Cizek and anlen, "The Synthesis", Documentary magazine, 2025 (inferred). https://www.documentary.org/column/synthesis-heres-what-happened-when-we-prompted-sora-taglines-oscar-winning-documentaries | OPENED |
| S35 | Hamilton and Mimno, "Elias in the Lighthouse, Again?", 2026. https://arxiv.org/pdf/2605.26492 | OPENED |
| S36 | Emily Cook, "The Cost of Conformity", System1, 2026. https://system1group.com/blog/the-cost-of-conformity | OPENED (vendor) |
| S37 | Jai Ghosh, "80 SaaS Feature Release Videos Decoded", Advids, 2026. https://advids.co/blog/saas-feature-release-video-styles | OPENED (vendor; no performance data) |
| S38 | OpenDesign, "How to Build a Product Launch Video Around One Clear Promise", 2026. https://open-design.ai/blog/product-launch-video-storytelling/ | OPENED (vendor) |
| S39 | Kendra Eash, "This Is a Generic Brand Video", McSweeney's, 2014. https://www.mcsweeneys.net/articles/this-is-a-generic-brand-video | OPENED |
| S40 | Wikipedia, "This Is a Generic Brand Video". https://en.wikipedia.org/wiki/This_Is_a_Generic_Brand_Video | OPENED |
| S41 | BBH Labs, on the "every Covid-19 commercial" supercut, 2020 (inferred). https://www.bbh-labs.com/we-need-to-talk-about-that-every-covid-19-commercial-is-exactly-the-same-video | OPENED |
| S42 | Wikipedia, "Signs of AI writing", read Dec 2026. https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing | OPENED (changes often) |
| S43 | William Strunk, The Elements of Style, Project Gutenberg edition. https://www.gutenberg.org/files/37134/37134.txt | OPENED |
| S44 | Reinhart et al., "Do LLMs write like humans?", PNAS, 2025. https://arxiv.org/pdf/2410.16107 | OPENED |
| S45 | George Orwell, "Politics and the English Language", 1946. https://www.orwellfoundation.com/the-orwell-foundation/orwell/essays-and-other-works/politics-and-the-english-language/ | OPENED |
| S46 | Kobak et al., "Delving into LLM-assisted writing in biomedical publications", 2025 version. https://arxiv.org/pdf/2406.07016 | OPENED |
| S47 | George Saunders, "What writers really do when they write", The Guardian, 2017. https://www.theguardian.com/books/2017/mar/04/what-writers-really-do-when-they-write | OPENED |
| S48 | Creative Bloq, "Everything looks the same. Now what?", 2026. https://www.creativebloq.com/ai/everything-looks-the-same-now-what | OPENED |
| S49 | Julien Posture, "What the Think Pieces About 'Corporate Memphis' Tell Us", Eye on Design, 2022. https://eyeondesign.aiga.org/what-the-think-pieces-about-corporate-memphis-tell-us-about-the-state-of-illustration/ | OPENED |
| S50 | Ian Failes, on Into the Spider-Verse, Cartoon Brew, 2018. https://www.cartoonbrew.com/feature-film/if-its-not-broke-break-it-sony-imageworks-renegade-approach-to-spider-man-into-the-spider-verse-167321.html | OPENED |
| S51 | OpusClip, "The AI Slop Aesthetic: 12 Tells", 2026. https://www.opus.pro/blog/ai-slop-aesthetic-12-tells | OPENED (vendor) |
| S52 | Emil Kowalski, "Good vs Great Animations", undated. https://emilkowal.ski/ui/good-vs-great-animations | OPENED |
| S53 | Page Laubheimer, on animation duration, NN/g, 2020. https://www.nngroup.com/articles/animation-duration/ | OPENED |
| S54 | fxguide, "Actually Using SORA", 2024. https://www.fxguide.com/fxfeatured/actually-using-sora/ | OPENED (early prototype) |
| S55 | Agnieszka Zablotna, "Slow vs. Fast Motion in AI Video", getimg.ai, 2026. https://getimg.ai/blog/slow-vs-fast-motion-in-ai-video-how-to-choose-the-right-speed | OPENED (vendor) |
| S56 | John Francis McCullagh, "Unmotivated Camera Movement", PremiumBeat, 2019. https://www.premiumbeat.com/blog/cinematography-tip-unmotivated-camera-movement/ | OPENED |
| S57 | Tim Fok, "Motivation behind camera motion", CineD, 2014. https://www.cined.com/motivation-behind-camera-motion/ | OPENED |
| S58 | No Film School, on Walter Murch's Rule of Six, 2016. https://nofilmschool.com/2016/11/6-rules-good-cutting-according-oscar-winning-editor-walter-murch | OPENED (second-hand for Murch's book) |
| S59 | Jason Kottke, on blockbuster music, 2016. https://kottke.org/16/09/why-does-blockbuster-movie-music-all-sound-boring-and-the-same | OPENED (the video essay itself was not watched; Burwell quoted from Rolling Stone) |
| S60 | Peter Sciretta, on Dan Golding's reply, SlashFilm, 2016. https://www.slashfilm.com/546561/marvels-score-problems/ | OPENED (second-hand) |
| S61 | Mark Liberman, "What's (still) wrong with text-to-speech?", Language Log, 2026. https://languagelog.ldc.upenn.edu/nll/?p=72892 | OPENED |
| S62 | Wester, Watts, Henter, "Evaluating comprehension of natural and synthetic conversational speech", 2016. https://www.cstr.ed.ac.uk/downloads/publications/2016/41.pdf | OPENED (old synthesis technology) |
| S63 | BUCK, "Looking Ahead: BUCK's 2026 Predictions", 2026. https://pencilsdown.buck.co/p/looking-ahead-bucks-2026-predictions | OPENED |
| S64 | Freddie Laughton, on Orlando Wood's Achtung!, System1, 2020. https://system1group.com/blog/5-points-orlando-wood-achtung | OPENED (vendor) |
| S65 | Modig, Dahlén, Colliander, on perceived expense and effort, International Journal of Advertising, 2014. https://www.warc.com/content/article/consumerperceived_signals_of_creative_versus_efficient_advertising_investigating_the_roles_of_expense_and_effort/101249 | OPENED (abstract only) |
| S66 | Adam Waytz, book excerpt, Kellogg Insight, describing Kruger et al. 2004, "The Effort Heuristic". https://insight.kellogg.northwestern.edu/article/appeal-handmade-automation-power-human | OPENED (second-hand for Kruger) |
| S67 | American Marketing Association release on Fuchs, Schreier, van Osselaer, "The Handmade Effect", 2015. https://www.brightsurf.com/news/14G4D4JL/consumers-value-handmade-products-whats-love-got-to-do-with-it.html | OPENED (press release) |
| S68 | Nol Honig, "Trends with Benefits", Motionographer, 2015. https://motionographer.com/2015/12/15/trends-with-benefits/ | OPENED |
| S69 | Jakesch, Hancock, Naaman, "Human heuristics for AI-generated language are flawed", PNAS, 2023. https://arxiv.org/pdf/2206.07271 | OPENED |
| S70 | Liang et al., "GPT detectors are biased against non-native English writers", 2023. https://arxiv.org/pdf/2304.02819 | OPENED |
| S71 | Agarwal, Naaman, Vashistha, "AI Suggestions Homogenize Writing Toward Western Styles", CHI 2025. https://arxiv.org/pdf/2409.11360 | OPENED (118 participants) |
| S72 | Valentina Di Liscia, on Ben Moran and r/Art, Hyperallergic, 2023. https://hyperallergic.com/artist-banned-from-subreddit-over-work-resembling-ai-art/ | OPENED |
| S73 | Miles Klee, "Are Em Dashes Really a Sign of AI Writing?", Rolling Stone, 2025. https://www.rollingstone.com/culture/culture-features/chatgpt-hypen-em-dash-ai-writing-1235314945/ | OPENED |

**Refused access or not found, so not used as evidence:** Merriam-Webster's own page, Marketing Week (Shotton on costly signalling; "You can't dismiss AI ads as slop"), Fast Company's original "blanding" article, Filmmaker Magazine on the generic brand video, M. David Mullen's notes on camera movement, a 1995 *Journal of Advertising* study on silence in ads (search snippet only), and Jansson and Smith 1991 on design fixation (search snippet only).
