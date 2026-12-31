# Experts Debate

Bring a startup idea into the war room. Up to five AI experts research it on the web, argue about it face to face in a 3D room, and the moderator ends with a decision you can act on: go, go with changes, or don't, with sourced pros and cons, what to fix and what to test first.

Underneath, a **LangGraph** moderator picks specialists discovered live over **A2A**, they debate in two rounds grounded by **MCP** tools, and everything is traced in **Langfuse**, persisted in Postgres and shareable at `/debate/{id}`.

Built to learn a modern AI-engineering stack while costing nothing: Groq free tier, self-hosted Langfuse, keyless web search, local Docker.

```mermaid
flowchart LR
  U[Browser<br/>Next.js] -->|REST + SSE| M[Moderator<br/>FastAPI + LangGraph]
  M -->|A2A| A[5 specialists<br/>one image, 5 roles]
  M -->|lines| V[Voice<br/>local speech + mouth shapes]
  A -->|MCP| T[link-reader · websearch]
  A & M -->|LangChain| G[(Groq, then Gemini)]
  M --> PG[(Postgres)]
  M & A -.traces/scores.-> LF[Langfuse]
```
**Full architecture with diagrams** (services, A2A between moderator and experts, MCP tools, the graph, failover, voices, frontend, data model): [`docs/architecture.md`](docs/architecture.md) · observability and evals: [`docs/observability.md`](docs/observability.md) · decisions: [`docs/decisions/`](docs/decisions/) · test results: [`docs/qa-report.md`](docs/qa-report.md) and [`docs/eval-report.md`](docs/eval-report.md).

![The panel researching an idea](docs/img/thinking.jpg)
| | |
|---|---|
| ![The briefing: the idea, what it covers, and who may judge it](docs/img/briefing.jpg) | ![Maya makes her case](docs/img/speaking.jpg) |
| ![The case file: decision, votes, both sides](docs/img/report.jpg) | Every report can also be saved as a PDF from `/debate/{id}/report`. |

## Quick start

Prerequisites: Docker, a free [Groq API key](https://console.groq.com).

```bash
cp .env.example .env          # set GROQ_API_KEY (and a real INTERNAL_SHARED_SECRET)
docker compose up --build     # postgres, 5 agents, 2 MCP servers, voice, moderator, frontend
# UI: http://localhost:3200    API: http://localhost:8100/docs
docker compose --profile langfuse up -d   # optional: Langfuse at http://localhost:3100 (~3 GB RAM)
```
Langfuse login (dev defaults): `admin@local.dev` / `admin-local-dev`; the project keys are pre-seeded from `.env`.

Local dev without Docker (Python 3.12 via [uv](https://docs.astral.sh/uv/), Node 22):
```bash
uv sync && make test          # 140+ tests, mypy-clean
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
4. In round 1 each specialist **researches**: the model writes three searches, code runs them through MCP (`search`, `read_url`), opens the best pages and keeps the passages that matter. Your own links are always read first.
5. Every reason **cites a numbered source**. Code checks that the page contains the figures before showing a link. Statistics found in no source are asked again once, then cut.
6. **write_scene** retells each round as a conversation, beside the next step so it adds no waiting. It may change only the wording; lines with figures nobody used are dropped, and the written answers stay the record.
7. **synthesize** → decision, reasons, pros, cons, fixes, a first test and the best counter-argument. Confidence is capped by missing experts and by how many reasons have a source.
8. The room follows progress over **SSE** and plays each line with a local **voice** that also drives the lips. The transcript shows everything in writing.

## Design decisions
- **A2A for agent↔agent, MCP for agent↔tools.** Different problems: A2A lets the moderator discover and call autonomous peers by their published capabilities; MCP gives any agent a standard way to use tools. Selection reads skills from live cards, so adding a skill needs no moderator change.
- **LangGraph for the moderator** because the flow has state, parallel fan-out, a loop over rounds, and needs **checkpointing**: a crash mid-debate resumes from Postgres without re-calling finished agents (tested).
- **One specialist codebase, five role configs.** Same container, `AGENT_ROLE` picks prompt/skills/card; still five independent A2A servers.
- **Failure is a first-class state.** Card fetch fails → excluded; agent errors/times out → `unavailable`, retried next round, recorded in the transcript; nobody answers → the debate fails instead of inventing a verdict; selection LLM fails → fall back to all reachable. Tests cover each.
- **Free-tier realism.** Groq limits requests *per key and per model*, so on a rate limit calls move to a second key, then (optionally) to Gemini, then to a smaller Groq model, then wait for the per-minute window. If everything is out, the debate pauses and can be finished later without repeating answers. Plus concise prompts, a daily debate cap and per-IP limits.
- **Langfuse is optional.** No keys → untraced; Langfuse down → prompts fall back to in-code defaults. One debate = one Langfuse *session*, with automatic quality scores and an eval harness (`evals/`).
- **Security basics.** Shared-secret header on every internal hop, SSRF-hardened URL reader (scheme/IP/redirect validation), input caps, CORS allow-list, non-root containers, secrets never committed (gitleaks pre-commit).

## Configuration
See [`.env.example`](.env.example). Key settings: `GROQ_API_KEY`, `LLM_MODEL` (moderator), `LLM_AGENT_MODEL` (specialists), `GEMINI_API_KEY` (optional, used when the main Groq model is out; on Google's free tier your ideas are used to improve its products), `LLM_FALLBACK_MODEL` (weaker last resort), `INTERNAL_SHARED_SECRET`, `RATE_LIMIT_DEBATES_PER_IP_PER_HOUR`, `DAILY_GLOBAL_DEBATE_CAP`. Model IDs change often: re-check [Groq's model list](https://console.groq.com/docs/models) when something stops working.

## Repo layout
```
shared/                 settings, LLM factory, tracing, prompts, schemas, auth middleware
services/agent/         specialist A2A service (roles/*.yaml)
services/moderator/     LangGraph, A2A client, FastAPI + SSE, SQLAlchemy/Alembic
services/mcp_*/         link-reader and websearch MCP servers
services/voice/         local speech (Kokoro) with mouth shapes
frontend/               Next.js UI; components/stage/ is the 3D room (three.js, GSAP)
evals/                  idea set, LLM-judge runner, prompt sync
```

## Known limits (MVP)
No accounts (history is per-browser); debates run in-process (after a restart, unfinished ones under an hour old resume automatically from their checkpoint); image upload is accepted by the API but not yet used by agents; `read_url` has a small DNS-rebinding window between validation and connect; Langfuse needs ~3 GB RAM. Voices are English only, take about 0.4 GB, and record at roughly the speed of speech, so clicking faster than they talk can play a line with subtitles only. A source link shows where a claim comes from; it does not prove the claim. Post-MVP ideas: Auth.js + per-user limits, Celery/Redis worker, public deploy, human-in-the-loop interrupts.

## Credits
Characters and acted clips: [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) (MIT), see [`frontend/public/cast/LICENSES.md`](frontend/public/cast/LICENSES.md). Voices: [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0). Motion: GSAP (its own free license).

## License
[MIT](LICENSE). The characters, voices and libraries above keep their own licenses.
