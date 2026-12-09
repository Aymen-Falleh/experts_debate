"""`python -m app.cli "idea text"` runs one debate and prints the transcript."""

import asyncio
import sys

from app.a2a_client import A2AGateway
from app.checkpoint import postgres_checkpointer
from app.config import agent_urls_from_env
from app.db import make_session_factory
from app.graph import Deps
from app.repo import DebateRepo
from app.runner import DebateRunner
from experts_shared.llm import get_chat_model
from experts_shared.settings import get_settings


async def main(idea: str) -> None:
    s = get_settings()
    repo = DebateRepo(make_session_factory(s.database_url))
    deps = Deps(
        llm=get_chat_model(),
        gateway=A2AGateway(s.internal_shared_secret),
        agent_urls=agent_urls_from_env(),
        repo=repo,
        max_rounds=s.max_rounds,
        agent_timeout=s.agent_call_timeout_seconds,
    )
    debate_id = await repo.create(idea, [])
    async with postgres_checkpointer() as cp:
        await DebateRunner(deps, cp).run(debate_id, idea, [])
    d = await repo.get(debate_id)
    if d is None:
        raise SystemExit("debate vanished")
    print(f"debate {d.id} status={d.status} selected={d.selected_agents}")
    for r in d.rounds:
        for m in r.messages:
            print(f"  [r{r.round_number}] {m.agent_name} ({m.availability}): {m.content}")
    print(f"VERDICT ({d.verdict_confidence}): {d.verdict}\nDISSENT: {d.dissent_summary}")
    if d.error:
        print("ERROR:", d.error)


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1]))
