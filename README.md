# experts_debate

Submit a startup idea. A **LangGraph** moderator picks the relevant specialists (discovered live over **A2A**), they debate in two rounds grounded by **MCP** tools, and the moderator returns a verdict with confidence and dissent. Everything is traced in **Langfuse**, persisted in Postgres, and shareable at `/debate/{id}`.

Built to learn a modern AI-engineering stack while costing nothing: Groq free tier, self-hosted Langfuse, keyless web search, local Docker.

```mermaid
flowchart LR
  U[Browser<br/>Next.js] -->|REST + SSE| M[Moderator<br/>FastAPI + LangGraph]
  M -->|A2A| A[5 specialists<br/>one image, 5 roles]
  A -->|MCP| T[link-reader · websearch]
  A & M -->|LangChain| G[(Groq)]
  M --> PG[(Postgres)]
  M & A -.traces/scores.-> LF[Langfuse]
```
More diagrams (graph, sequence, data flow): [`docs/architecture.md`](docs/architecture.md) · observability and evals: [`docs/observability.md`](docs/observability.md) · decisions: [`docs/decisions/`](docs/decisions/) · test results: [`docs/qa-report.md`](docs/qa-report.md) and [`docs/eval-report.md`](docs/eval-report.md) · build checklist: [`docs/mvp-plan.md`](docs/mvp-plan.md).

![A finished debate: cast list, first act and stances](docs/img/debate.png)

## Quick start

Prerequisites: Docker, a free [Groq API key](https://console.groq.com).

```bash
cp .env.example .env          # set GROQ_API_KEY (and a real INTERNAL_SHARED_SECRET)
docker compose up --build     # postgres, 5 agents, 2 MCP servers, moderator, frontend
# UI: http://localhost:3200    API: http://localhost:8100/docs
docker compose --profile langfuse up -d   # optional: Langfuse at http://localhost:3100 (~3 GB RAM)
```
Langfuse login (dev defaults): `admin@local.dev` / `admin-local-dev`; the project keys are pre-seeded from `.env`.

Local dev without Docker (Python 3.12 via [uv](https://docs.astral.sh/uv/), Node 22):
```bash
uv sync && make test          # 70+ tests, 91% coverage, mypy-clean
cd frontend && npm ci && npm test && npm run dev
```
Browser tests (Playwright, uses your installed Google Chrome, needs the UI running on port 3200):
```bash
cd frontend
npm run e2e        # mocked API: free, run any time
npm run e2e:live   # real debates against the Docker stack: uses Groq quota
```
Compose builds use the host network (`build.network: host`) because Docker bridge DNS is flaky on some hosts; uv also retries downloads (`UV_HTTP_RETRIES`).

## How it works
1. `POST /api/debates` validates input, enforces limits, stores the idea, returns `202` immediately and runs the debate in the background.
2. **select_agents**: the moderator fetches every specialist's live **Agent Card** (A2A discovery) and asks the LLM which 2–5 are relevant (structured output). A down agent is skipped, not fatal.
3. **Rounds**: the graph fans out one A2A call per selected expert in parallel (LangGraph `Send`), 60 s timeout each. Round 2 hands each expert the others' round-1 positions for rebuttal.
4. Specialists optionally **research** in round 1 through MCP tools (`read_url`, `search`) via `langchain-mcp-adapters`.
5. **synthesize** → verdict, confidence (scaled down if experts were missing), dissent; **persist** in one transaction.
6. The UI follows progress over **SSE**; reloads recover from Postgres.

## Design decisions (the interview version)
- **A2A for agent↔agent, MCP for agent↔tools.** Different problems: A2A lets the moderator discover and call autonomous peers by their published capabilities; MCP gives any agent a standard way to use tools. Selection reads skills from live cards, so adding a skill needs no moderator change.
- **LangGraph for the moderator** because the flow has state, parallel fan-out, a loop over rounds, and needs **checkpointing**: a crash mid-debate resumes from Postgres without re-calling finished agents (tested).
- **One specialist codebase, five role configs.** Same container, `AGENT_ROLE` picks prompt/skills/card; still five independent A2A servers.
- **Failure is a first-class state.** Card fetch fails → excluded; agent errors/times out → `unavailable`, retried next round, recorded in the transcript; nobody answers → the debate fails instead of inventing a verdict; selection LLM fails → fall back to all reachable. Tests cover each.
- **Free-tier realism.** Groq limits requests *per key and per model*, so on a rate limit calls move to a second key, then to a second model, then wait for the per-minute window, then (optionally) to Gemini. If everything is out, the debate pauses and can be finished later without repeating answers. Plus `reasoning_effort=low`, concise prompts, a daily debate cap and per-IP limits.
- **Langfuse is optional.** No keys → untraced; Langfuse down → prompts fall back to in-code defaults. One debate = one Langfuse *session*, with automatic quality scores and an eval harness (`evals/`).
- **Security basics.** Shared-secret header on every internal hop, SSRF-hardened URL reader (scheme/IP/redirect validation), input caps, CORS allow-list, non-root containers, secrets never committed (gitleaks pre-commit).

## Configuration
See [`.env.example`](.env.example). Key settings: `GROQ_API_KEY`, `LLM_MODEL` (moderator), `LLM_AGENT_MODEL` (specialists), `LLM_FALLBACK_MODEL` (used when the main model is rate limited), `INTERNAL_SHARED_SECRET`, `RATE_LIMIT_DEBATES_PER_IP_PER_HOUR`, `DAILY_GLOBAL_DEBATE_CAP`. Model IDs change often: re-check [Groq's model list](https://console.groq.com/docs/models) when something stops working.

## Repo layout
```
shared/                 settings, LLM factory, tracing, prompts, schemas, auth middleware
services/agent/         specialist A2A service (roles/*.yaml)
services/moderator/     LangGraph, A2A client, FastAPI + SSE, SQLAlchemy/Alembic
services/mcp_*/         link-reader and websearch MCP servers
frontend/               Next.js UI
evals/                  idea set, LLM-judge runner, prompt sync
```

## Known limits (MVP)
No accounts (history is per-browser); debates run in-process (after a restart, unfinished ones under an hour old resume automatically from their checkpoint); image upload is accepted by the API but not yet used by agents; `read_url` has a small DNS-rebinding window between validation and connect; Langfuse needs ~3 GB RAM. Post-MVP ideas: Auth.js + per-user limits, Celery/Redis worker, animated landing page, public deploy, human-in-the-loop interrupts.
