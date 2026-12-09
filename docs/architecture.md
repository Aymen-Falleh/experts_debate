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
