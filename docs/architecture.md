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
Groq's free tier caps tokens **per model per day** (200k TPD on `gpt-oss-120b`). A 5-expert, 2-round debate on a reasoning model can burn a large share of it. Mitigations in code: specialists use a smaller model with its own bucket (`LLM_AGENT_MODEL`), `reasoning_effort=low`, concise-output prompts, and a global daily debate cap (Phase 6).

## Resilience behaviours (all covered by tests)
| Failure | Behaviour |
|---|---|
| Agent card fetch fails | Agent excluded from the candidate pool; debate continues |
| Selection LLM call fails | Falls back to all reachable agents |
| Agent errors / times out (30s) | Marked `unavailable` for that round, retried next round; verdict confidence scaled down |
| Process crash mid-debate | Resume from the Postgres LangGraph checkpoint without re-calling finished agents |

## Tool grounding (MCP)
```mermaid
flowchart LR
  E[Specialist executor] -->|round 1 only| G[McpGrounder<br/>LangChain agent, <=2 tool calls]
  G -->|MCP streamable HTTP + secret| LR[read_url<br/>SSRF-guarded]
  G -->|MCP| WS[search<br/>DuckDuckGo, 1h cache]
  G -->|research notes| E
  E -->|notes + idea| C[Position chain] --> P[Position + grounding_used]
```
Grounding is best-effort: if MCP or search is down, the agent proceeds without notes. `read_url` re-validates every redirect hop and rejects non-public IPs; residual risk is a DNS-rebinding race between validation and connect (documented trade-off for the MVP).

## Rate-limit failover
`GROQ_API_KEY_FALLBACK` (optional) is used only on Groq `RateLimitError` via LangChain `with_fallbacks`; other errors surface. Check Groq's terms before relying on a second organisation's key for sustained load.

## Moderator API
| Method | Path | Notes |
|---|---|---|
| POST | `/api/debates` | 202 `{id,status}`; validated (text <=4000, <=3 http(s) links, <=2 images ~500KB); 5/hour per IP; global daily cap |
| GET | `/api/debates/{id}` | full state, public (shareable link) |
| GET | `/api/debates?ids=a,b` | states for ids the browser remembers (no accounts in MVP, so no global list) |
| GET | `/api/debates/{id}/stream` | SSE: `status`, `node` events, then `done`. Late joiners get a replay; finished debates return a single `done` |

Debates run as background asyncio tasks; the DB is the source of truth, so a refresh or a restart only loses the live replay, never the result.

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
