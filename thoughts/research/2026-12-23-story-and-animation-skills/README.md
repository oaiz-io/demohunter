# Research for the film craft skills

Question: how can an agent help a person find, tell and animate a great film, without making every film look the same?

| Notes | Subject |
| --- | --- |
| [story.md](story.md) | short films and commercials: 37 shapes with real films, voice, sound, humour, evidence, disagreements |
| [animation.md](animation.md) | craft from many traditions, acting, attention research, disagreements |
| [creativity.md](creativity.md) | finding and choosing directions; what AI does to creative range |
| [slop.md](slop.md) | defaults in video and scripts, why they happen, ways out, false positives |

Each note marks what was opened, what was seen only in a search result, and what could not be verified. Several films from Niger, Chile, India, Brazil and Egypt were added to the map of traditions afterwards; their sources are in `skills/animation-craft/references/sources.md`.

## What shaped the skills

1. **The person cannot see the sameness.** Ideas made with a chat model are alike *between* people. The agent must say what is crowded.
2. **Bans move work to the second most likely answer.** So `anti-slop` asks questions and gives several ways out; one of them is to keep the default.
3. **Change the start, not the adjective.** "Bolder" narrows. Real chance, ordinary viewpoints, true facts and chosen limits widen. `draw.mjs` gives real chance, because a model's "random" is typical.
4. **One taught method narrows people.** So there are many small moves and no fixed framework.
5. **The masters disagree.** The skills show the disagreement and ask which side this film needs.
6. **Evidence is thin for short films.** The skills keep studies, vendor data and opinion apart.

## Our test

One capable model, fresh conversations, the skills installed in an empty project. The same brief three times without and three times with the skills. Counted by hand, by one reader; an idea is "the same" when its main picture is the same.

| Brief | Without: different ideas of 9 | With: different ideas of 9 | What came back without the skills |
| --- | --- | --- | --- |
| Town library | 5 | 9 * | the date stamp (3 of 3 runs), the last lit window (3 of 3) |
| Tax app | 6 | 9 | tax as a soft creature that shrinks (3 of 3) |
| Cleaned river | 6 | 8 | the view from the river bed (3 of 3), a jump that lasts forty years (2 of 3) |
| Bicycle repair | 8 | 8 | the hunt for a clicking noise (2 of 3) |

\* The skill text already named the two library ideas as crowded, so this row is not a clean test. The other three rows are: their examples were added to the skill, or found, after the runs.

Limits: small, one model, not blind, and it counts difference, not quality. The first version of the skill once offered the crowded idea in new clothes ("a polite lodger who grows with every payment"); the skill now asks for that check. New habits can appear, for example letters of complaint (2 of 3 river runs).
