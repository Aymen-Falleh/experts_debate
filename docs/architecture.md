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
  M --> PG[(Postgres<br/>debates + checkpoints)]
  M & A1 & A2 & A3 & A4 & A5 -.traces.-> LF[Langfuse]
```

## Moderator graph (LangGraph)

```mermaid
flowchart TD
  S([start]) --> I[ingest]
  I --> SEL[select_agents<br/>live Agent Cards -> LLM picks 2-5]
  SEL --> R1[round_1<br/>parallel A2A fan-out, 30s timeout]
  R1 --> R2[round_2<br/>rebuttals with prior positions]
  R2 --> SYN[synthesize<br/>verdict, confidence, dissent]
  SYN --> P[persist]
  P --> E([end])
```

## One debate, end to end

```mermaid
sequenceDiagram
  participant B as Browser
  participant M as Moderator
  participant A as Specialist (A2A)
  participant T as MCP tool
  B->>M: POST /api/debates
  M-->>B: {debate_id, status: queued}
  B->>M: GET /stream (SSE)
  M->>A: GET agent card (discovery)
  M->>A: A2A task: idea (round 1)
  A->>T: read_url / search (if useful)
  A-->>M: position
  M->>A: A2A task: idea + others' positions (round 2)
  A-->>M: rebuttal
  M-->>B: verdict + confidence + dissent
```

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
When last checked (2026-12-16) Groq's free tier allowed **100 requests per day, 10 requests and 8k tokens per minute, per key and per model**. A debate takes roughly 13-25 requests. Mitigations in code: failover across keys and to a second model (below), `reasoning_effort=low`, concise prompts, and hourly and daily debate caps.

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

## Tool grounding (MCP)
```mermaid
flowchart LR
  E[Specialist executor] -->|round 1 only| G[McpGrounder<br/>LangChain agent, <=2 tool calls]
  G -->|MCP streamable HTTP + secret| LR[read_url<br/>SSRF-guarded]
  G -->|MCP| WS[search<br/>keyless web search, 1h cache]
  G -->|research notes| E
  E -->|notes + idea| C[Position chain] --> P[Position + grounding_used]
```
Grounding is best-effort: if MCP or search is down, the agent proceeds without notes. `read_url` re-validates every redirect hop and rejects non-public IPs; residual risk is a DNS-rebinding race between validation and connect (documented trade-off for the MVP).

## Rate-limit failover
On a Groq `RateLimitError` only (LangChain `with_fallbacks`; other errors surface): second key (`GROQ_API_KEY_FALLBACK`, optional) → fallback model (`LLM_FALLBACK_MODEL`, separate quota) on each key → back to the main model, waiting out the per-minute window → Gemini (`GEMINI_API_KEY`, optional; on its free tier Google uses prompts to improve its products).

When all of them are out, the debate is **paused**, not failed: an agent reports `quota`, the graph stops before `end_round` (or before selection or synthesis) and the checkpoint keeps every answer. `POST /api/debates/{id}/resume` continues from there and asks only the experts who have not answered. Check Groq's terms before relying on a second organisation's key for sustained load.

## Moderator API
| Method | Path | Notes |
|---|---|---|
| POST | `/api/debates` | 202 `{id,status}`; validated (text <=4000, <=3 http(s) links, <=2 images ~500KB); 5/hour per IP; global daily cap |
| GET | `/api/debates/{id}` | full state, public (shareable link) |
| GET | `/api/debates?ids=a,b` | states for ids the browser remembers (no accounts in MVP, so no global list) |
| POST | `/api/debates/{id}/resume` | 202; finishes a `paused` debate, 409 otherwise |
| GET | `/api/debates/{id}/stream` | SSE: `status`, `node` events, then `done`. Late joiners get a replay; finished debates return a single `done` |

Debates run as background asyncio tasks; the DB is the source of truth, so a refresh or a restart never loses the result. The page reconnects by itself when the stream drops.

## Frontend data flow
```mermaid
sequenceDiagram
  participant P as /debate/[id] (DebateLive)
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
History is client-side: the browser remembers its debate ids (localStorage) and asks `GET /api/debates?ids=...`. No accounts in the MVP; auth is a post-MVP phase.
