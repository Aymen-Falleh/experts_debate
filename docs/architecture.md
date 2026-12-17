# Architecture

## System overview

```mermaid
flowchart LR
  U[Browser] -->|REST + SSE| M[Moderator<br/>FastAPI + LangGraph]
  M -->|A2A + X-Internal-Secret| A1[marketing]
  M --> A2[sales]
  M --> A3[product]
  M --> A4[teamlead]
  M --> A5[engineer]
  A1 & A2 & A3 & A4 & A5 -->|MCP| LR[mcp_link_reader]
  A1 & A2 & A3 & A4 & A5 -->|MCP| WS[mcp_websearch]
  A1 & A2 & A3 & A4 & A5 -->|LangChain| G[(Groq API)]
  M -->|LangChain| G
  M -->|lines to speak| V[voice]
  M --> PG[(Postgres<br/>debates + checkpoints)]
  M & A1 & A2 & A3 & A4 & A5 -.traces.-> LF[Langfuse]
```

## Moderator graph (LangGraph)

```mermaid
flowchart TD
  S([start]) --> I[ingest] --> SEL[select_agents<br/>live Agent Cards, LLM picks 3-5]
  SEL --> R1[call_agent x N<br/>round 1]
  R1 --> E1[end_round]
  E1 --> W1[write_scene 1] & R2[call_agent x N<br/>round 2]
  W1 & R2 --> E2[end_round]
  E2 --> W2[write_scene 2] & SYN[synthesize]
  W2 & SYN --> P[persist] --> E([end])
```
`write_scene` always runs beside the next step, so staging costs no waiting time. If it fails or quota is out, the experts' own sentences are played instead. It never pauses a debate.

## Evidence and citations (`shared/.../evidence.py`)
A source is `{url, title, text}`, where `text` is the passage the expert was shown.
1. The model writes 3 searches (one request). Code runs them, opens up to 5 pages from different sites, and keeps the paragraphs that best match, favouring figures. Advert redirects are dropped.
2. Experts cite by number. `cite()` turns the number into a link only if the page contains the claim's figures and shares vocabulary with it. If the model forgot to cite a statistic, the other sources are searched for it.
3. `made_up()` finds percentages, amounts of money and large numbers that are in no source and not in the idea. The expert is asked once to rewrite, then those sentences are cut. Openly labelled estimates stay.
4. In round 2 everyone can cite everyone's sources.

**What this cannot do:** check that a page is right, or catch a wrong claim without figures in it.

## Key decisions
See `docs/decisions/`. Tracing: every LLM/tool call carries `session_id=debate_id`, so a debate is one Langfuse session.

## Local ports
| Service | Host port |
|---|---|
| Postgres (app) | 5433 |
| Langfuse UI | 3100 |
| Moderator API | 8100 |
| Frontend | 3200 |

## Free-tier LLM budget (learned the hard way)
When last checked (2026-12-16) Groq's free tier allowed **100 requests per day, 10 requests and 8k tokens per minute, per key and per model**. A debate takes roughly 13-25 requests. Mitigations in code: failover across keys and to a second model (below), concise prompts, and hourly and daily debate caps.

## Resilience behaviours (all covered by tests)
| Failure | Behaviour |
|---|---|
| Agent card fetch fails | Agent excluded from the candidate pool; debate continues |
| Selection LLM call fails | Falls back to all reachable agents |
| Agent errors / times out (60s) | Marked `unavailable` for that round, retried next round; verdict confidence scaled down |
| No expert answers at all | Debate fails with a clear message; no verdict is made up |
| Malformed model output | Strict JSON schema plus an explicit key list, 3 attempts; list fields come last because the model tends to drop the key after a list |
| Verdict generation fails | Debate completes with an honest 0-confidence verdict pointing to the transcript |
| Process restart mid-debate | On startup, debates under an hour old resume from their Postgres checkpoint without re-calling finished agents; older ones are marked failed |
| Langfuse down | Prompts fall back to code defaults; scores are sent after `done`, off the event loop |

## Voices
`services/voice` runs Kokoro locally and returns audio plus `[start, mouth shape]` pairs from the model's own sound durations. The moderator asks for each line as soon as a scene exists; results are cached on disk. `GET /api/debates/{id}/speech/{round}/{index}` can only speak saved lines. It runs at low CPU priority so recording does not slow the 3D room.

## Tool grounding (MCP)
Grounding is best-effort: if MCP or search is down, the agent proceeds without notes. `read_url` re-validates every redirect hop and rejects non-public IPs; residual risk is a DNS-rebinding race between validation and connect (documented trade-off for the MVP).

## Rate-limit failover
On a rate limit or a provider outage (LangChain `with_fallbacks`; other errors surface): second key (`GROQ_API_KEY_FALLBACK`, optional) → Gemini on each key (`GEMINI_API_KEY`, `GEMINI_API_KEY_FALLBACK`, optional; on its free tier Google uses prompts to improve its products) → the smaller Groq model (`LLM_FALLBACK_MODEL`, separate quota, clearly weaker answers) → back to the main model, waiting out the per-minute window.

When all of them are out, the debate is **paused**, not failed: an agent reports `quota`, the graph stops before `end_round` (or before selection or synthesis) and the checkpoint keeps every answer. `POST /api/debates/{id}/resume` continues from there and asks only the experts who have not answered. Check Groq's terms before relying on a second organisation's key for sustained load.

## Moderator API
| Method | Path | Notes |
|---|---|---|
| POST | `/api/debates` | 202 `{id,status}`; validated (text <=4000, <=3 http(s) links, <=2 images ~500KB); 5/hour per IP; global daily cap |
| GET | `/api/debates/{id}` | full state, public (shareable link) |
| GET | `/api/debates?ids=a,b` | states for ids the browser remembers (no accounts in MVP, so no global list) |
| POST | `/api/debates/{id}/resume` | 202; finishes a `paused` debate, 409 otherwise |
| GET | `/api/debates/{id}/speech/{round}/{index}` | audio and mouth shapes of one scene line; 503 when voices are off |
| GET | `/api/debates/{id}/stream` | SSE: `status`, `node` events, then `done`. Late joiners get a replay; finished debates return a single `done` |

Debates run as background asyncio tasks; the DB is the source of truth, so a refresh or a restart never loses the result. The page reconnects by itself when the stream drops.

## Frontend data flow
```mermaid
sequenceDiagram
  participant P as useDebate (room and transcript)
  participant API as Moderator API
  P->>API: GET /api/debates/{id}
  alt completed / failed
    API-->>P: full transcript (render once)
  else queued / running
    P->>API: EventSource /stream
    API-->>P: node events (replayed + live)
    Note over P: applyEvent() grows the transcript live
    API-->>P: done
    P->>API: GET /api/debates/{id} (canonical state)
  end
```
The room turns the view into beats (`lib/stage/script.ts`). New beats only ever replace the trailing "wait" beat, so live updates never disturb what is playing. `components/stage/direction.ts` (GSAP) is the only writer of camera, light and attention; the render loop only reads.

History is client-side: the browser remembers its debate ids (localStorage) and asks `GET /api/debates?ids=...`. No accounts in the MVP; auth is a post-MVP phase.
