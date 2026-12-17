# Architecture

How Experts Debate is built: the services, how the agents talk to each other and to their tools, what happens during one debate, and where every piece lives. All diagrams are Mermaid and render on GitHub.

**Contents**
1. [The system at a glance](#1-the-system-at-a-glance)
2. [Services](#2-services)
3. [One debate, end to end](#3-one-debate-end-to-end)
4. [How the moderator talks to the experts (A2A)](#4-how-the-moderator-talks-to-the-experts-a2a)
5. [Inside an expert](#5-inside-an-expert)
6. [Tools (MCP)](#6-tools-mcp)
7. [The moderator graph (LangGraph)](#7-the-moderator-graph-langgraph)
8. [Models and failover](#8-models-and-failover)
9. [Evidence and citations](#9-evidence-and-citations)
10. [Voices](#10-voices)
11. [Frontend](#11-frontend)
12. [Data model](#12-data-model)
13. [Observability](#13-observability)
14. [API](#14-api)
15. [Resilience](#15-resilience)
16. [Security](#16-security)
17. [Ports and repository map](#17-ports-and-repository-map)

---

## 1. The system at a glance

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js app<br/>briefing · 3D room · case file · transcript]
  end

  subgraph Docker["Docker Compose (local)"]
    M[Moderator<br/>FastAPI + LangGraph]
    subgraph Experts["5 experts: one image, 5 roles"]
      A1[marketing]
      A2[sales]
      A3[product]
      A4[teamlead]
      A5[engineer]
    end
    LR[MCP link reader<br/>read_url]
    WS[MCP web search<br/>search]
    V[Voice<br/>Kokoro, local]
    PG[(Postgres<br/>debates + checkpoints)]
    LF[Langfuse<br/>optional]
  end

  LLM[(Groq, then Gemini)]
  WEB((Public web))

  UI -->|REST + SSE| M
  M -->|A2A: Agent Card + message| Experts
  Experts -->|MCP over HTTP| LR
  Experts -->|MCP over HTTP| WS
  LR --> WEB
  WS --> WEB
  M -->|LangChain| LLM
  Experts -->|LangChain| LLM
  M -->|lines to speak| V
  M --> PG
  M -.traces.-> LF
  Experts -.traces.-> LF
```

The moderator owns the debate. Every expert is an independent service that only answers when asked over A2A. Experts research through MCP tools and never talk to the browser or to each other directly: what one expert said reaches the others only through the moderator, in round 2.

## 2. Services

| Service | Code | Built with | Job |
|---|---|---|---|
| **frontend** | `frontend/` | Next.js 16, React 19, three.js (R3F), GSAP | Idea briefing, 3D war room, case-file report, transcript, printable report |
| **moderator** | `services/moderator` | FastAPI, LangGraph, a2a-sdk, SQLAlchemy + Alembic | REST/SSE API, runs the debate graph, picks experts, writes scenes and the verdict, saves everything |
| **agent-{role}** ×5 | `services/agent` | a2a-sdk (Starlette), LangChain, langchain-mcp-adapters | One expert per container: researches, answers, defends with sources. Role from `AGENT_ROLE` and `roles/*.yaml` |
| **mcp-websearch** | `services/mcp_websearch` | FastMCP | `search(query)`, keyless web search (ddgs, falling back to Yahoo) |
| **mcp-link-reader** | `services/mcp_link_reader` | FastMCP, httpx | `read_url(url)`: readable text of a page, with SSRF checks |
| **voice** | `services/voice` | Kokoro-82M (ONNX), FastAPI | Speech plus mouth shapes for each line, cached on disk |
| **postgres** | image | Postgres 17 | Debates, rounds, messages, and LangGraph checkpoints |
| **langfuse** ×6 | images, profile `langfuse` | Langfuse v4 | Traces, scores, and prompts that can be edited without a deploy |

Shared Python code lives in `shared/src/experts_shared`:
- schemas
- prompts
- the LLM factory with failover
- the evidence checks
- tracing
- settings
- the cast names

## 3. One debate, end to end

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant FE as Frontend
  participant M as Moderator
  participant A as Experts (A2A)
  participant T as MCP tools
  participant L as LLM
  participant V as Voice
  participant DB as Postgres

  U->>FE: writes the idea on /new, "Open the war room"
  FE->>M: POST /api/debates {idea_text, links}
  M->>DB: insert debate (queued)
  M-->>FE: 202 {id}
  FE->>M: GET /api/debates/{id}/stream (SSE)
  M->>V: warm up
  M->>A: GET Agent Cards (all 5, in parallel)
  M->>L: which 2-5 experts fit this idea?
  M-->>FE: node select_agents {selected}

  par round 1, each chosen expert
    M->>A: message {idea, links}
    A->>L: plan 2-3 searches
    A->>T: search(q) ×3, read_url(user links + top pages)
    A->>L: position with numbered sources
    A-->>M: Position {stance, summary, reasons+sources}
    M-->>FE: node call_agent (live)
  end

  par scene 1, beside round 2
    M->>L: retell round 1 as spoken lines
    M->>DB: save scene 1
    M->>V: record the lines
  and round 2, each expert
    M->>A: message {idea, prior_positions, evidence pool}
    A->>L: rebuttal using everyone's sources
    A-->>M: Position
  end

  par scene 2 and closing, beside the verdict
    M->>L: retell round 2, moderator's closing lines
  and
    M->>L: verdict: decision, points, first test
  end
  M->>DB: persist rounds, verdict, scenes (completed)
  M-->>FE: done
  FE->>M: GET /api/debates/{id} (canonical state)
  U->>FE: Next, Next… (room)
  FE->>M: GET /speech/{round}/{index}
  M->>V: (cached) audio + mouth shapes
  FE-->>U: the case file, then optionally /report as PDF
```

While the debate runs, the room shows what has really happened: who is still researching, then each line once its scene exists. A debate typically takes about a minute to produce. Watching it takes a few minutes.

## 4. How the moderator talks to the experts (A2A)

Experts follow the [Agent2Agent protocol](https://a2a-protocol.org). The moderator knows only their URLs (`AGENT_URLS`); everything else comes from each live **Agent Card**.

```mermaid
sequenceDiagram
  participant M as Moderator (A2AGateway)
  participant E as Expert service

  M->>E: GET /.well-known/agent-card.json
  E-->>M: AgentCard {name, skills[name, description]}
  Note over M: card skills go into the selection prompt.<br/>An unreachable card = expert left out, debate goes on

  M->>E: JSON-RPC SendMessage at / (non-streaming)<br/>text part = JSON payload<br/>header x-internal-secret
  Note over E: ExpertExecutor.execute()
  E-->>M: Message with one data part:<br/>Position JSON or {"error":"quota"}
```

**What the moderator sends** (`call_agent` in `graph.py`):

| Field | Round 1 | Round 2 |
|---|---|---|
| `debate_id` | yes | yes |
| `idea` | yes | yes |
| `links` | the user's links | the user's links |
| `prior_positions` | `null` | every expert's round-1 stance and reasons, by role |
| `evidence` | `[]` | the pooled sources of everyone in round 1 |

**What an expert sends back** (`Position` in `schemas.py`): `stance` (support, mixed or oppose), `summary`, `confidence` and 1–4 `reasons`, each `{text, source|null}`. It also returns `model` and `grounding_used`, the pages it looked at.

**Why the experts never call each other:** the moderator is the only place that knows the whole debate, so it decides what each expert sees. In round 2 everyone sees everyone else's round-1 answer and sources at the same time. That keeps rounds parallel and fair, and keeps every exchange traceable.

**Timeouts and absence:** each call has 60 s. A failure or timeout marks the expert `unavailable` for that round; they are asked again in the next round, and confidence drops. `{"error":"quota"}` is different: the expert is fine but every model is out, so the debate **pauses** instead.

## 5. Inside an expert

```mermaid
flowchart TD
  IN[/A2A message: JSON payload/] --> R{prior_positions?}
  R -- "no: round 1" --> PLAN[LLM writes 2-3 search queries<br/>for this role's research focus]
  PLAN --> SEARCH[MCP search ×3<br/>+ read_url on the user's links]
  SEARCH --> OPEN[open the top hit of each search<br/>on different sites, up to 5 pages, 7 s each]
  OPEN --> PICK[keep the best passages, favour figures<br/>drop ad links · max 9 sources, user links first]
  R -- "yes: round 2" --> POOL[use the evidence pool<br/>sent by the moderator]
  PICK --> ASK
  POOL --> ASK[LLM: position or rebuttal<br/>role persona + numbered sources]
  ASK --> CHECK{figures in no source?<br/>made_up}
  CHECK -- yes --> RETRY[ask once more:<br/>remove them or call it an estimate]
  RETRY --> DROP[cut what is still unsupported]
  CHECK -- no --> CITE
  DROP --> CITE[cite: source number becomes a link<br/>only if the page supports the claim]
  CITE --> OUT[/data message: Position/]
```

- Research runs **only in round 1** and within a time budget. If it fails, the expert answers without sources instead of failing.
- The role sets the persona, the focus (what they look for) and the research angle. One image serves all five roles (`services/agent/src/agent/roles/*.yaml`).

## 6. Tools (MCP)

```mermaid
flowchart LR
  subgraph Expert
    G[McpGrounder<br/>MultiServerMCPClient]
  end
  G -->|"streamable HTTP /mcp"| WS
  G -->|"streamable HTTP /mcp"| LR
  subgraph WS[mcp-websearch]
    S["search(query) → [{title, url, snippet}]"]
  end
  subgraph LR[mcp-link-reader]
    RU["read_url(url) → readable text"]
  end
  S --> DDG[(ddgs: auto, then yahoo)]
  RU --> SSRF{public IP?<br/>every redirect re-checked}
  SSRF -- yes --> PAGE[(web page)]
  SSRF -- no --> ERR[refused]
```

| Tool | Server | Input → output | Notes |
|---|---|---|---|
| `search` | `mcp-websearch` | query → up to 5 `{title, url, snippet}` | No API key needed. Never returns an empty message, because LLM APIs reject empty tool results |
| `read_url` | `mcp-link-reader` | url → page text | HTML is reduced to readable text. Private and loopback addresses are refused, and every redirect hop is checked again |

The tools are discovered at call time (`get_tools()`), so a new tool on either server is visible to the experts without changing their code. The model does not call tools freely: it writes the queries, and code runs them. That makes a round of research cost one model request and every source is known.

## 7. The moderator graph (LangGraph)

```mermaid
flowchart TD
  S([start]) --> I[ingest]
  I --> SEL[select_agents<br/>live Agent Cards, LLM picks 2-5]
  SEL -->|Send ×N| R1[call_agent<br/>round 1]
  R1 --> E1[end_round]
  E1 -->|Send| W1[write_scene 1]
  E1 -->|Send ×N| R2[call_agent<br/>round 2]
  W1 --> E2[end_round]
  R2 --> E2
  E2 -->|Send| W2[write_scene 2 + closing]
  E2 -->|Send| SYN[synthesize]
  W2 --> P[persist]
  SYN --> P
  P --> E([end])
  E1 -. "an expert out of quota" .-> PAUSE[[paused:<br/>checkpoint kept, resume later]]
```

- **Fan-out with `Send`:** each chosen expert is a parallel `call_agent` task. `still_to_answer()` asks only the experts who have not answered yet, which is what makes resuming cheap.
- **Scenes cost no waiting time:** `write_scene` runs *beside* the next round or the verdict. If it fails, the experts' own sentences are played instead, and a debate is never paused for it.
- **Verdict (`synthesize`):** decision (go, go with changes or no go), one sentence, the first test, the strongest dissent, and up to 12 points (reason, pro, con or fix), each credited to an expert with a source. Confidence is capped at `min(model, 0.6 + 0.4 × share of cited reasons) × share of experts who answered`.
- **Checkpointer:** LangGraph's Postgres checkpointer stores state after every step. After a restart, debates under an hour old resume from their checkpoint.
- The runner (`runner.py`) turns graph updates into SSE `node` events, saves scenes the moment they exist, and asks the voice service to record them.

## 8. Models and failover

```mermaid
flowchart LR
  C[get_chat_model] --> G1[Groq gpt-oss-120b<br/>main key]
  G1 -- "quota / outage" --> G2[Groq 120b<br/>fallback key]
  G2 -- "quota / outage" --> GM1[Gemini flash-lite<br/>key 1]
  GM1 -- "quota / outage" --> GM2[Gemini flash-lite<br/>key 2]
  GM2 -- "quota / outage" --> S[Groq gpt-oss-20b<br/>separate quota, weaker]
  S -- "quota / outage" --> W[Groq 120b again,<br/>after the per-minute window]
  W -- "all out" --> P[[debate paused]]
```

- Built with LangChain `with_fallbacks`. Only quota and outage errors move down the chain; other errors surface.
- Every key is optional except the first Groq key.
- Ideas go only to Groq and Google. On its free tier, Google may use prompts to improve its products.
- **Structured output everywhere:** a strict JSON schema plus an explicit key list, with 3 attempts. List fields come last, because models tend to drop keys that come after a list.
- **Budget:** Groq's free tier was about 100 requests per day per model when checked. A debate uses roughly 13-25 requests, hence the hourly and daily debate caps.

## 9. Evidence and citations

`shared/src/experts_shared/evidence.py`. A source is `{url, title, text}`, where `text` is the passage the expert was shown.

```mermaid
flowchart LR
  P[passages from pages] --> N[numbered for the model]
  N --> A[answer cites numbers]
  A --> C{cite: figures on the page<br/>and shared vocabulary?}
  C -- yes --> L[link kept]
  C -- no --> F{statistic without a citation?}
  F -- found in another source --> L
  F -- nowhere --> O[own judgement]
  A --> MU{made_up: money, %, large numbers<br/>in no source and not in the idea}
  MU -- yes --> RW[rewrite once, then cut]
```

- In round 2 everyone can cite everyone's sources (`pool`).
- Scene lines may only use figures the expert really used.
- The report shows the **cited** pages first, with the pages only read folded underneath.

**What this cannot do:** check that a page is right, or catch a wrong claim that has no figures in it. A link shows where a claim came from; it does not prove it.

## 10. Voices

```mermaid
sequenceDiagram
  participant M as Moderator
  participant V as Voice service
  participant FE as Room (browser)

  M->>V: POST /warm (debate starts)
  M->>V: speak each line of a new scene, in order
  V->>V: Kokoro (ONNX, q8) → phonemes + durations
  V->>V: phonemes → mouth shapes (Oculus 15 visemes)
  V-->>M: mp3 + [[start, viseme], …] (cached on disk)
  FE->>M: GET /api/debates/{id}/speech/{round}/{index}
  M-->>FE: same result from the cache
  FE->>FE: WebAudio (room echo) + lips driven by the visemes
```

- Each cast member has a fixed Kokoro voice, set in `services/voice/src/voice/engine.py`: Vera `bf_emma`, Maya `af_heart`, Marcus `am_fenrir`, Daniel `bm_george`, Claire `af_bella`, Leo `am_puck`.
- Only saved lines can be spoken.
- It runs at low CPU priority, so recording does not slow down the 3D room.
- Speed is about 0.8 × real time on this laptop, so the first line of a debate takes several seconds and later lines are ready in advance.
- If voices are off, the endpoint returns 503 and the room plays subtitles only.

## 11. Frontend

```mermaid
flowchart TD
  subgraph Pages["app/ (route groups)"]
    NEW["(stage)/new<br/>Briefing"]
    ROOM["(stage)/debate/[id]<br/>Room"]
    TR["(app)/debate/[id]/transcript<br/>DebateLive → DebateThread + Verdict"]
    REP["(paper)/debate/[id]/report<br/>PaperReport (A4, ?print=1)"]
  end

  NEW --> BR[briefing/Briefing<br/>brief check · LinkChips · the table]
  NEW --> HD[HistoryDrawer → useHistory]
  ROOM --> ST[stage/Stage<br/>R3F canvas: WarRoom, Character ×6, Hologram]
  ROOM --> DIR[stage/direction.ts<br/>GSAP: camera, light, attention]
  ROOM --> SCR[lib/stage/script.ts<br/>view → beats]
  ROOM --> VP[lib/stage/voice.ts + sound.ts<br/>WebAudio]
  ROOM --> RP[stage/Report → report/CaseFile room]
  REP --> CF[report/CaseFile paper]
  ROOM & TR & REP --> UD[lib/useDebate<br/>GET + SSE + reconnect]
  UD --> API[lib/api.ts → Moderator]
```

| Page | Purpose |
|---|---|
| `/new` | The briefing. A live brief check (customer, place, price, problem; `lib/brief.ts`), links as chips, example ideas, and the cast with their questions. Past debates are in a drawer |
| `/debate/{id}` | The film. Beats are opening, casting, act, line, wait and report. Next / Back, auto-play, skip to the verdict |
| report (in the room) | The case file over the blurred room: decision and confidence, how the table voted, for and against, plan and first test, why, the strongest case against, sources (`lib/report.ts`) |
| `/debate/{id}/report` | The same case file on light paper, for printing or saving as PDF |
| `/debate/{id}/transcript` | Every original answer with its sources, light or dark. Also opens when WebGL is missing |

**Live data flow:**

```mermaid
sequenceDiagram
  participant P as useDebate (room, transcript, report)
  participant API as Moderator API
  P->>API: GET /api/debates/{id}
  alt completed / failed / paused
    API-->>P: full state (render once)
  else queued / running
    P->>API: EventSource /stream
    API-->>P: node events (replayed + live)
    Note over P: applyEvent() grows the view live
    API-->>P: done
    P->>API: GET /api/debates/{id} (canonical state)
  end
```

**Rules for the room:**
- New beats only ever replace the trailing "wait" beat, so live updates never disturb what is playing.
- `direction.ts` is the only writer of camera, light and attention; the render loop only reads.
- Quality drops in steps when frames run slow (`?quality=N` pins it).
- Reduced motion gives still shots.
- History is per browser: debate ids are kept in localStorage and loaded with `GET /api/debates?ids=…`. There are no accounts.

## 12. Data model

```mermaid
erDiagram
  debates ||--o{ debate_rounds : has
  debate_rounds ||--o{ agent_messages : has
  debates {
    uuid id PK
    timestamptz created_at
    text idea_text
    json idea_links
    json selected_agents
    string status "queued|running|paused|completed|failed"
    string decision "go|go_with_changes|no_go"
    text verdict
    float verdict_confidence
    text dissent_summary
    text first_test
    json verdict_points "reason|pro|con|fix, expert, source"
    string verdict_model
    json scenes "round → lines (speaker, to, mood, text, source)"
    text error
  }
  debate_rounds {
    uuid id PK
    uuid debate_id FK
    int round_number
  }
  agent_messages {
    uuid id PK
    uuid round_id FK
    string agent_name
    text content
    json position "stance, reasons+sources, model"
    string availability "ok|unavailable"
    json grounding_used "pages read"
  }
```

LangGraph's checkpoint tables live in the same database. Migrations are in `services/moderator/migrations` (Alembic, 0001–0003).

## 13. Observability

- Every LLM and tool call carries `session_id = debate_id`, so a debate is one Langfuse session. It spans the moderator and all five experts.
- Scores are sent after `done`, off the event loop. One example is `cited_ratio`, the share of reasons with a source.
- Prompts can be edited in Langfuse and override the code defaults. Run `uv run python evals/sync_prompts.py` after changing them in code. If Langfuse is down, the code defaults are used.
- Langfuse is optional (`docker compose --profile langfuse up -d`) and is usually off on a small machine while watching debates.
- More: [`observability.md`](observability.md).

## 14. API

| Method | Path | Notes |
|---|---|---|
| POST | `/api/debates` | Returns 202 `{id, status}`. Validated: text 10–4000 characters, at most 3 http(s) links. Limited to 5 an hour per IP, plus a global daily cap |
| GET | `/api/debates/{id}` | Full state. Public, so a link can be shared |
| GET | `/api/debates?ids=a,b` | The debates this browser remembers |
| POST | `/api/debates/{id}/resume` | Returns 202 and finishes a `paused` debate; returns 409 otherwise |
| GET | `/api/debates/{id}/stream` | SSE: `status`, `node`, then `done`. Late joiners get a replay |
| GET | `/api/debates/{id}/speech/{round}/{index}` | Audio and mouth shapes of one saved line. Returns 503 when voices are off |

Debates run as background asyncio tasks. The database is the source of truth, so a refresh or a restart never loses a result.

## 15. Resilience

| Failure | Behaviour |
|---|---|
| Agent Card fetch fails | That expert is left out of selection; the debate continues |
| Selection fails | Every reachable expert is used |
| Expert errors or times out (60 s) | Marked `unavailable` for that round and asked again next round; confidence goes down |
| No expert answers at all | The debate fails with a clear message; no verdict is made up |
| Research fails or is too slow | The expert answers without sources |
| Every model out of quota | **Paused** with the checkpoint kept; `resume` asks only who is missing |
| Malformed model output | Strict schema with 3 attempts |
| Scene writing fails | The experts' own sentences are played |
| Verdict fails | Completes with an honest 0-confidence verdict pointing to the transcript |
| Restart mid-debate | Debates under an hour old resume from their checkpoint; older ones are marked failed |
| Voice service down | Subtitles only |
| No WebGL in the browser | The transcript opens instead of the room |
| Langfuse down | Code default prompts; tracing is skipped |

## 16. Security

- Experts and tools accept calls only with the shared `x-internal-secret` header (`INTERNAL_SHARED_SECRET`, compared in constant time; `/health` is the only open path).
- All ports are bound to `127.0.0.1`.
- `read_url` refuses non-public addresses and re-checks every redirect hop. The remaining risk is a DNS-rebinding race between the check and the connection; this trade-off is documented for the MVP.
- Input limits and rate limits are on `POST /api/debates`.
- Secrets live only in `.env`, which is git-ignored; `.env.example` lists the variables.

## 17. Ports and repository map

| Service | Host port |
|---|---|
| Frontend | 3200 |
| Moderator API | 8100 |
| Experts (product, engineer, marketing, sales, teamlead) | 8201-8205 |
| Postgres (app) | 5433 |
| Langfuse UI | 3100 |

```text
experts_debate/
├── docker-compose.yml        all services; Langfuse behind the "langfuse" profile
├── shared/src/experts_shared schemas, prompts, LLM failover, evidence, tracing, cast
├── services/
│   ├── moderator/            API, LangGraph graph, A2A client, scenes, runner, voice client, migrations
│   ├── agent/                A2A expert server, grounding (MCP client), roles/*.yaml
│   ├── mcp_websearch/        MCP server: search
│   ├── mcp_link_reader/      MCP server: read_url (+ SSRF guard)
│   └── voice/                Kokoro speech + visemes
├── frontend/
│   ├── app/                  (stage) briefing + room · (app) transcript · (paper) printable report
│   ├── components/           briefing/, stage/ (3D), report/ (case file), transcript parts
│   ├── lib/                  api, useDebate, view, brief, report, stage/ (script, voice, sound)
│   ├── e2e/ tests/           Playwright (mocked + live) and Vitest
│   └── public/cast/          Rocketbox characters (MIT), portraits, licences
├── evals/                    prompt sync and evaluation scripts
└── docs/                     this file, decisions/, QA and eval reports, observability
```

Decisions behind the stack: [`decisions/ADR-001-stack.md`](decisions/ADR-001-stack.md).
