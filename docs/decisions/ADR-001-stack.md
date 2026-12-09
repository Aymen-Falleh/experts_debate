# ADR-001: Stack and deferrals

Status: accepted

- LangChain + LangGraph for agents/orchestration, A2A between moderator and specialists, MCP for tools, Langfuse (self-hosted) for observability, Groq free tier as LLM.
- Deferred to post-MVP: Auth.js, Celery/Redis queue, animated landing hero, public deployment.
- No Celery in MVP: debates run as FastAPI background tasks with Postgres-persisted state and a LangGraph Postgres checkpointer; the runner sits behind an interface so a queue can replace it.
- Specialists share one codebase parameterized by role config, deployed as five A2A services.
