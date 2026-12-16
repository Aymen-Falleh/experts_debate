# MVP QA report

Updated 2026-12-16. "Live" means the local Docker stack with real Groq calls.

## Live checks
| Check | Result |
|---|---|
| The idea that first failed ("sell websites for local business in Tunisia") | Pass: 45s, every expert answered, 78% confidence |
| Moderator restarted after round 1, page left open | Pass: the debate finished with 6/6 answers and the page caught up by itself |
| One expert killed right after being picked, with Langfuse stopped | Pass: finished in 25s, expert shown as unavailable, confidence lowered to 30% |
| Links to localhost, an internal service, cloud metadata and `[::1]` | Pass: all refused |
| Public link redirecting to a private address | Not shown live: the test site returned 403. Unit tests cover it |
| Langfuse 4.99: traces, scores, token counts, stored prompts | Pass, checked through its API |
| Every model quota used up | Debates used to "complete" with 0% confidence. Now they fail with a clear message (unit tested) |

The live debates ran with the then-current source mounted into the containers. The images built from `main` at b24aff2 were then started on their own: every container came up healthy and the mocked browser suite passed against them. No real debate has run on those images yet.

## Browser tests (`frontend/e2e/`)
| Suite | Result |
|---|---|
| `npm run e2e` (mocked API, 10 tests) | Pass |
| `npm run e2e:live` (3 real debates) | **Not run yet:** needs about 50 requests of Groq quota |

The mocked suite covers the full flow, shared links and reloads, invalid input, rate limit, rejected link, failed debate, following an expert, theme, phone layout and source links at laptop widths. Every test also fails on console errors or missing styles.

## Accessibility
Text colours are at least 4.5:1 in both themes. Keyboard focus, announcements and reduced motion were reviewed in code and partly covered by tests. Not tested with an actual screen reader or at 200% zoom.

## Bugs found and fixed
- Experts dropped out because the model returned malformed answers
- Debates stayed "running" forever after a restart
- A slow or stopped Langfuse delayed the end of a debate
- Raw Python errors and bare status codes were shown to users
- Losing the connection erased the rounds already on screen
- Debates nobody answered got a made-up 0% verdict
- Search results sometimes linked to unusable redirect addresses
- Experts copied each other in round 2 (see [eval-report.md](eval-report.md))

## Known gaps
- Groq allowed 100 requests per day and 10 per minute, per key and model, when last checked. A debate takes roughly 13-25, so heavy use will hit the limit.
- Image upload is accepted by the API but unused.
- No sustained load test.
