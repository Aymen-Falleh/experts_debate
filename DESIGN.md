---
name: Experts Debate
description: A startup debate staged as a film in a dark war room, with a plain page to read it on.
colors:
  room: "#050707"
  room-ink: "#f3f4ee"
  tungsten: "#ffdfa6"
  hologram: "#6fe3ea"
  page: "#ffffff"
  ink: "#15201d"
  soft: "#51605b"
  rule: "#d3ddd9"
  cover: "#0b1413"
  link: "#0b6b5b"
  cue: "#ffd08a"
  cue-ink: "#17130a"
  closing: "#dcefe8"
  for: "#0b6b4f"
  mixed: "#7a5200"
  against: "#b3203f"
  for-dark: "#7fe0bb"
  mixed-dark: "#ffd27a"
  against-dark: "#ff9d8c"
  accent-moderator: "#f2ead8"
  accent-marketing: "#ff8f7a"
  accent-sales: "#ffc565"
  accent-product: "#8fc7ff"
  accent-teamlead: "#7fe0bb"
  accent-engineer: "#c9a6ff"
typography:
  display: { fontFamily: "Familjen Grotesk Variable, system-ui, sans-serif", fontWeight: 700, letterSpacing: "-0.04em" }
  body: { fontFamily: "Familjen Grotesk Variable, system-ui, sans-serif", fontSize: "1rem", lineHeight: 1.5 }
  speech: { fontFamily: "Literata Variable, Georgia, serif", lineHeight: 1.4 }
rounded: { md: "0.375rem", lg: "0.5rem" }
---

# Design System: Experts Debate

## Overview
**North star: "The War Room."** Six people around a green-topped table under a ring of tungsten light decide whether an idea is worth it. You watch it like a film and move it on yourself.

**Signature idea: light is attention.** Whoever holds the argument holds the light. The verdict is the only moment the whole room is lit.

Three surfaces, one palette:

| Surface | Job | Look |
|---|---|---|
| `/new` | Invite an idea | The room behind the form, always dark |
| `/debate/[id]` | Experience the debate | Full-screen 3D, always dark |
| `/debate/[id]/transcript` | Read and check every claim | A plain page, light or dark |

Source of truth: `frontend/app/globals.css` for the interface, `frontend/components/stage/` for the room.

## Colour
- **Tungsten** is the lamp and the main button. Put dark ink on it; never use it for small text on white.
- **Hologram cyan** means work in progress or evidence: the thinking cloud and the source card. Nothing else is cyan.
- **Accents** say *who* (rim light, name, portrait ring). **For, mixed, against** say *what they think*. Never swap them.
- A stance is always written as a word; colour only supports it.
- The transcript's dark values are declared twice (system and chosen). Change both.

## Type
Familjen Grotesk names and labels; Literata is for everything that is spoken. Names on casting cards are the largest type in the app.

## The room
- **Camera (`direction.ts`):** cuts between lines, like film. While someone talks it only drifts. Five shots: group, close-up, over the shoulder, reaction (on lines over about 6 seconds), wide. It stays on the table side of the eyeline.
- **Conflict (`heat`):** cools the key light, reddens the far walls, tightens the shot, raises the low tone.
- **Acting (`cast.ts`, `face.ts`):** a line's mood picks an acted clip, a face and how listeners react. Faces stay restrained: small values read as real.
- **Thinking (`Hologram.tsx`):** sparks rise from each working expert into a shared cloud ringed by pages. When an answer arrives, that stream stops and the cloud flares.
- **Verdict:** lights out, full daylight, the decision alone for two seconds, then the report.

## Interface over the room
- One primary button, always in the same place, naming what comes next ("Next: Marcus").
- Subtitles light up word by word. Screen readers get each line once, as a whole.
- The source card appears only when the line states something from a page.

## The report
Decision, one sentence and confidence; for and against with faces; fixes and the first test on the one tungsten panel; then reasons and the best counter-argument. At most three points per side.

## Motion and access
- Reduced motion: still shots, no drift, no entrance effects; the story still plays.
- No 3D support: the transcript opens instead.
- Quality drops in five steps when frames run slow. Reflections go first, then resolution, then background blur. Faces stay sharp.

## Don't
- Don't put a chat bubble, score card or dashboard anywhere.
- Don't light more than the speaker before the verdict.
- Don't let an animation delay a press of Next.
- Don't invent a status: the thinking scene shows only what the server reported.
