# experts_debate

Submit a startup idea; a LangGraph moderator selects specialist agents (A2A), they debate in two rounds grounded by MCP tools, and a verdict is produced. Traced with Langfuse. 100% free stack, runs locally via docker-compose.

Status: Phase 0 (scaffold). See `docs/mvp-plan.md` for the checklist and `plan.md` for the original spec.

## Setup

```
cp .env.example .env   # add GROQ_API_KEY
make up
```
