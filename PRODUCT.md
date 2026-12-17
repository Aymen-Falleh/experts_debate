# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
The project owner, running it locally: someone with a startup idea who wants an honest second opinion. The same app is also shown to employers or peers as a portfolio piece, so it must be useful on repeat visits and understandable within the first minute.

## Product Purpose
Turn a startup idea into a real debate between relevant experts, staged as a conversation in a 3D room and ending in a decision (go, go with changes, or don't), sourced pros and cons, what to fix and a first test to run. Success means the user can follow how the experts argued, check the sources, and knows what to do next.

## Positioning
The user watches independent specialists argue over two rounds, with claims researched on the web, rather than reading one model's answer. Claims link to the page they came from, or are marked as the expert's own judgement.

## Operating Context
- Runs locally with Docker Compose. One debate took 19-43 seconds in recent live checks; slower runs happen. Watching it takes a few minutes.
- The moderator picks 2 to 5 of: Marketing, Sales, Product, Team Lead, Engineer.
- Round 1 is opening positions, round 2 is rebuttals, then the verdict. Progress streams live.
- Finished debates have a link at `/debate/{id}`; history is kept per browser.

## Capabilities and Constraints
- Input: an idea (10-4000 characters) and up to 3 http(s) links. Image upload is accepted by the API but unused by the experts, so the UI must not offer it.
- Each answer has a stance (support, mixed, oppose), a summary, 1-4 reasons each with a source or none, and a confidence.
- Each round is also retold as spoken lines. This changes wording, not content; the transcript holds the original answers.
- A link shows where a claim came from. It does not prove the claim, and the UI must not say "verified".
- An expert can be unavailable in a round; the debate continues and confidence drops.
- Free-tier model quotas are small, so debates are limited per hour and per day.
- No accounts.

## Evidence on Hand
Real debates in the local database. There are no users, testimonials or usage numbers; never invent any.

## Product Principles
1. The debate leads: following who argued what, and who answered whom, matters more than skimming a result.
2. Disagreement is information: show dissent and changed minds plainly.
3. Be honest about gaps: missing experts, failed steps and low confidence are visible, never smoothed over.
4. Show the mechanism: the live process is part of the value, for the owner and for a demo.

## Accessibility & Inclusion
WCAG 2.1 AA, keyboard use, reduced motion, light and dark themes, phone widths.
