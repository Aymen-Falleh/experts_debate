# QA report

Updated 2026-12-17, on the local Docker stack with real models. Mostly Gemini answered, because Groq's daily quota ran out during testing.

## Automatic checks
| Suite | Result |
|---|---|
| Backend (`uv run pytest`) | 141 passed |
| Frontend unit tests (`npm test`) | 39 passed |
| Browser tests with a fake API (`npm run e2e`) | 20 passed, on the final image |
| Accessibility scan (axe, WCAG 2.1 AA) | No violations on the briefing (also with the history drawer open), transcript and printable report (light and dark), or the room report |
| Browser tests with real debates (`npm run e2e:live`) | 3 passed, on the final image: reload, shared link, a page to read, a page without text |

A real debate also ran from the briefing to the room report and the PDF in 54 seconds.

The browser tests fail on any console or graphics error, missing styles, or a screen that does not show what it should.

## Used like a real person
Full debates were played through the interface at normal pace, letting every line finish, with a picture of every line checked by eye.

| What | Measured |
|---|---|
| Idea to finished debate | 19-43 s over 8 timed debates |
| First voice | about 14 s after the round title: the slowest moment. Shorter first lines and ordered recording were added afterwards |
| Other voices | usually under 0.5 s; up to about 6 s on long lines |
| Frame rate at 1600x900 while recording voices | 28-49 fps |
| Memory, without Langfuse | fits in 5.7 GB. With Langfuse it starts swapping and voices fall behind |

## Are the results useful?

Thirteen debates on 11 made-up ideas were run while the prompts were being improved, and the results read as their founder would.

- **Sources:** 183 of 266 reasons (69%) link to a page that contains their figures. The rest are marked as the expert's own judgement.
- **Content:** debates named real local competitors (SHARPOS, Social Media Club Tunisia, Prorec Normandie) and real prices, and ended with a test and usually a stop condition.
- **Verdicts:** the first versions said "don't build it" to 5 of 6 ideas. After the prompt change, 7 debates gave 5 "go, with changes" and 2 "don't build it" (a food-waste app facing a dominant rival, and balloon flights). Nothing has received a plain "go", and confidence clusters around 80%, so treat the percentage as a rough signal.

**Faithfulness of the spoken scenes:** 77 lines from 6 debates were compared with the written answers by a model. It flagged 6. Read by hand: 2 were the "talks about themselves" bug (fixed), 2 looked like false alarms and 2 were real: one figure attached to the wrong thing, one argument borrowed from a colleague. The written answers remain the record.

## Bugs found by playing it
- Made-up statistics presented as facts
- Advert links shown as sources
- "Pros" that argued against the idea, and verdicts that were too often "no"
- The picture froze when quality changed, while sound and text carried on
- The camera stayed on the thinking scene after a long wait
- Waiting voice requests blocked the rest of the app
- The entry screen covered the Transcript and Sound buttons
- Constant health checks slowed everything down

## Not tested
- A human listening to the voices or judging lip timing
- A real screen reader, 200% zoom, a real phone, browsers other than Chrome
- Groq's strict mode with the new answer formats beyond the first two debates
- Sustained load
