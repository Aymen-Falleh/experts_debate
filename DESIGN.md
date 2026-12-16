---
name: Experts Debate
description: A startup debate set as a playscript, a white page inside a violet cover.
colors:
  page: "#ffffff"
  ink: "#1b1a2e"
  soft: "#5a5873"
  rule: "#d9d8e8"
  cover: "#4b3fd1"
  cover-ink: "#ffffff"
  cover-soft: "#dcd9ff"
  cover-hover: "#3d32b4"
  link: "#4b3fd1"
  cue: "#ff6a3d"
  cue-hover: "#ff8259"
  cue-ink: "#1b1a2e"
  closing: "#cfd6ff"
  closing-ink: "#1b1a2e"
  closing-soft: "#3d3b5c"
  for: "#0b6b4f"
  mixed: "#7a5200"
  against: "#b3203f"
  role-marketing: "#b8336a"
  role-sales: "#a34a00"
  role-product: "#4b3fd1"
  role-teamlead: "#0b6e86"
  role-engineer: "#2c7a3f"
  role-ink: "#ffffff"
  page-dark: "#16152a"
  ink-dark: "#ecebfa"
  soft-dark: "#aeabce"
  rule-dark: "#35335a"
  cover-dark: "#2c2585"
  cover-ink-dark: "#ffffff"
  cover-soft-dark: "#cbc6ff"
  cover-hover-dark: "#3a32a3"
  link-dark: "#b0a9ff"
  cue-dark: "#ff7d54"
  cue-hover-dark: "#ff9674"
  cue-ink-dark: "#16152a"
  closing-dark: "#343068"
  closing-ink-dark: "#f3f2ff"
  closing-soft-dark: "#cbc6ff"
  for-dark: "#6fd6ae"
  mixed-dark: "#f0c05c"
  against-dark: "#ff93a6"
  role-marketing-dark: "#ff9cc2"
  role-sales-dark: "#ffb074"
  role-product-dark: "#b0a9ff"
  role-teamlead-dark: "#7fd3e8"
  role-engineer-dark: "#8fdba0"
  role-ink-dark: "#16152a"
typography:
  display:
    fontFamily: "Familjen Grotesk Variable, system-ui, sans-serif"
    fontSize: "3rem"
    fontWeight: 700
    lineHeight: 1.08
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "Familjen Grotesk Variable, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Familjen Grotesk Variable, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 700
  body:
    fontFamily: "Familjen Grotesk Variable, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Familjen Grotesk Variable, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.5
  speech:
    fontFamily: "Literata Variable, Georgia, serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.65
  verdict:
    fontFamily: "Literata Variable, Georgia, serif"
    fontSize: "clamp(1.25rem, 1rem + 1vw, 1.625rem)"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  focus: "4px"
  md: "0.375rem"
  lg: "0.5rem"
  full: "9999px"
spacing:
  control-gap: "0.5rem"
  bar: "0.75rem"
  page-inline: "1.25rem"
  speech-block: "1.25rem"
  column-gap: "2rem"
  section: "2.5rem"
components:
  button-primary:
    backgroundColor: "{colors.cue}"
    textColor: "{colors.cue-ink}"
    rounded: "{rounded.md}"
    padding: "0.5rem 1rem"
  button-primary-hover:
    backgroundColor: "{colors.cue-hover}"
  button-primary-disabled:
    backgroundColor: "{colors.rule}"
    textColor: "{colors.soft}"
  button-quiet:
    backgroundColor: "transparent"
    rounded: "{rounded.md}"
    padding: "0.375rem 0.75rem"
  idea-input:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.display}"
    rounded: "0"
    padding: "0.75rem 0"
  text-field:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "0.75rem 1rem"
  cover:
    backgroundColor: "{colors.cover}"
    textColor: "{colors.cover-ink}"
    width: "18rem"
  history-item-current:
    backgroundColor: "{colors.cover-hover}"
    rounded: "{rounded.md}"
    padding: "0.375rem 0.5rem"
  role-mark:
    textColor: "{colors.role-ink}"
    rounded: "{rounded.md}"
    size: "1.75rem"
  cast-row-followed:
    backgroundColor: "{colors.closing}"
    textColor: "{colors.closing-ink}"
    rounded: "{rounded.md}"
    padding: "0.375rem 0.5rem"
  verdict:
    backgroundColor: "{colors.closing}"
    textColor: "{colors.closing-ink}"
    rounded: "{rounded.lg}"
    padding: "2.5rem"
---

# Design System: Experts Debate

## Overview

**Creative North Star: "The Playscript"**

A debate is a play you can follow. The page is a white script inside a solid violet cover that holds navigation. Speaker names hang in the left margin, stances are stage directions in words, sources are notes beside or under the speech, and the verdict is the closing speech on lavender.

The world is typographic and flat: two typefaces, hairline rules, dotted leaders and a few solid colour fields. The only illustration is a small stroke icon per expert. One entrance carries the motion: a live speech is uncovered from top to bottom.

**Key Characteristics:**
- White page, violet cover, orange cues, lavender closing speech.
- Serif for what the experts say, grotesk for the script's apparatus.
- Rows separated by rules, not cards or chat bubbles.
- Meaning carried by words first, colour second.
- Light and dark themes with the same roles.

Source of truth: `frontend/app/globals.css`.

## Colors

Cool ink on white, with one saturated ground and one warm cue. Token names match the CSS custom properties; a `-dark` suffix here is the dark value of the same property, not a separate CSS variable.

### Primary
- **Cover Violet** (`cover`): the navigation ground. `cover-ink` and `cover-soft` are its text colours, `cover-hover` its hover and current-item fill.
- **Link** (`link`): links, disclosure labels and example buttons on the page. It equals the cover in light but is much paler in dark, so never substitute one for the other.

### Secondary
- **Cue Orange** (`cue`, `cue-hover`, always with `cue-ink` on top): primary buttons, the current-act highlight, text selection, the caret and the skip link.

### Tertiary
- **Closing Lavender** (`closing`, `closing-ink`, `closing-soft`): the verdict, the followed cast row and the reconnecting notice.
- **Stance colours** (`for`, `mixed`, `against`): tint the stance words. `against` also serves as the error text colour.
- **Role colours** (`role-*`, with `role-ink` for the icon): the five expert marks.

### Neutral
- **Page, Ink, Soft, Rule** (`page`, `ink`, `soft`, `rule`): ground, text, secondary text and field borders, hairlines.

### Named Rules
**The Twin Dark Rule.** Dark tokens are declared twice: under the system dark preference (unless light is chosen) and under the explicit dark choice. Both blocks must stay identical; change every dark value in both.

**The Cue Is a Ground Rule.** Cue orange is a fill, not a text or outline colour. In light it reaches only 2.85:1 on white and 2.52:1 on violet, so it fails for focus rings and small text. Put `cue-ink` on it.

**The Focus Follows Ground Rule.** Focus uses `--focus`, never the cue: ink on the page, `cover-ink` on the cover and drawer, `closing-ink` in the verdict. A new coloured ground must set its own `--focus`.

**The Words First Rule.** A stance is always written ("for", "mixed", "against"); its colour only reinforces the word.

**The Two Vocabularies Rule.** Role colours say who is speaking, stance colours say what they think. A red-pink Marketing mark or a green Engineer mark carries no opinion. Never swap or share them.

## Typography

**Display and UI Font:** Familjen Grotesk Variable (with system-ui)
**Speech Font:** Literata Variable (with Georgia)

**Character:** A sturdy grotesk labels the script; a bookish serif speaks it. Both are self-hosted through Fontsource in `frontend/app/layout.tsx`. Literata's italic is a separate import there; removing it brings back synthetic italics.

### Hierarchy
- **Display** (700, 1.875rem, then 3rem from 48rem wide; line-height 1.08): the debate title. Above 180 characters it drops to 1.25rem / 1.5rem at line-height 1.35.
- **Headline** (700, 1.5rem): cast, act and form headings. The verdict heading is larger (1.875rem, -0.02em).
- **Title** (700, 1.125rem): speaker names. Cast names use 600.
- **Body** (400, 1rem, 1.5): interface text. Labels and buttons use 600.
- **Speech** (Literata 400, 1.125rem, 1.65; at most 68ch, and a 40rem column when set in columns).
- **Verdict** (Literata 400, fluid 1.25rem to 1.625rem; at most 46ch).

### Named Rules
**The Who Speaks Rule.** Literata is for the experts' and moderator's words, each expert's question, stances and stage directions. Names, headings, controls, hints and source notes are Familjen Grotesk.

**The Stage Direction Rule.** Italic Literata is for stances and asides such as "Preparing an answer" or "Unavailable this round".

## Layout

The cover is a sticky full-height column, 18rem open and 3.5rem collapsed. Below 48rem it becomes a sticky top bar with a drawer (20rem, at most 86vw). The page column is at most 72rem, with 1.25rem side padding (2.5rem from 48rem) and 2.5rem between sections. The cast list stops at 48rem.

Speeches respond to the width of their act:

| Act width | Speech layout |
| --- | --- |
| Under 46rem | One column: name and stance, speech, sources |
| From 46rem | Name margin (10.5rem) and speech (up to 40rem); sources under the speech |
| From 63.5rem | Sources move to a third column (at least 9rem) |

With the cover open, sources therefore sit under the speech on a 1280px window and beside it on a 1440px one.

The new-debate page puts the form beside the company list (20rem) from an 80rem window, and stacks them below that.

### Named Rules
**The Column Not Window Rule.** Speech layout uses container queries on `.act`, because the open cover takes 18rem of the window. Do not replace them with viewport breakpoints.

**The Fixed Order Rule.** Experts keep cast order in every act. A live speech replaces its own "Preparing an answer" line; it is never appended in arrival order.

## Elevation & Depth

Flat. There are no drop shadows; depth comes from solid grounds (cover, page, closing) and hairline rules. The current-act highlight is an inset shadow used as a marker stroke, not elevation. Only the drawer has a backdrop (ink at 60%).

## Shapes

Gently rounded controls, marks and rows (0.375rem), a slightly rounder verdict (0.5rem), and a fully rounded confidence meter. The cover, page and idea input are square. Speeches are divided by 1px rules; cast leaders are 2px dotted. Icons are 24-unit stroke paths with round caps at 1.75 weight, defined in `icons.tsx` and `roles.ts`.

## Components

### Buttons
- **Primary:** cue orange with dark ink, 600 weight, 0.375rem radius. Hover lightens to `cue-hover`; disabled uses `rule` and `soft`. The large size (1.125rem text, 0.75rem by 1.5rem padding) starts a debate.
- **Quiet:** 1px outline and text in the inherited colour, with a 12% tint on hover. Used for examples and copy actions.
- **Focus:** a 3px `--focus` outline, offset 2px, on every control except text fields, which offset 1px.

### Inputs / Fields
- **Idea input:** the idea is typed as the title will appear: display type, no box, a 3px ink underline. It drops to the long-title size above 120 characters.
- **Links field:** transparent with a 1px `soft` border.
- **Error:** the hint under the field changes to the problem in words, in `against`.

### Navigation
- **History:** debates grouped by day on the cover, two lines at most. The current one has a `cover-hover` fill and 600 weight; unfinished or failed ones say so in words.
- **Progress:** a sticky line reading Casting, Act one, Act two, Verdict. Future steps are `soft`; the current one is bold with an orange marker stroke.

### Cast List
Role mark, name, dotted leader, then the stance path in words ("mixed, then against", "mixed in both acts", "mixed so far"). The path is not coloured. Each row is a toggle: following an expert fills the row with lavender and folds everyone else's speeches to one line.

### Speech
Role mark, name and stance in parentheses; a change of mind reads "(was mixed, now against)" in the new stance's colour. Reasons sit in a disclosure, closed by default. A missing expert keeps their place with an aside saying so. A live speech enters once (700ms, `cubic-bezier(0.16, 1, 0.3, 1)`); reduced motion removes it and the waiting pulse.

### Verdict
The only large filled panel on the page: verdict in large Literata, confidence as a percentage plus a meter in `closing-ink`, the dissent, then copy actions. If an expert never answered, it says why confidence is lower.

### Theme Toggle
Follows the system until used, then the choice is stored in the browser and applied before paint. It is hidden while the desktop cover is collapsed.

## Do's and Don'ts

### Do:
- **Do** edit both dark blocks together and keep them identical.
- **Do** set `--focus` on any new coloured ground.
- **Do** pair every fill with its own ink token (`cue-ink`, `cover-ink`, `closing-ink`, `role-ink`).
- **Do** write stances, absences and statuses in words.
- **Do** give a new expert a `role-*` colour in light and both dark blocks, plus an entry in `frontend/lib/roles.ts`.

### Don't:
- **Don't** use cue orange for focus rings, links or small text.
- **Don't** size speeches by viewport breakpoints.
- **Don't** use role colours for stances, or stance colours for experts.
- **Don't** turn speeches into chat bubbles or score cards.
- **Don't** add drop shadows to lift surfaces.
