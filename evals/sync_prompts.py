"""Push the in-code prompt defaults to Langfuse (creates a new version if the text changed).

uv run python evals/sync_prompts.py
"""

from app.graph import MODERATOR_PROMPT_DEFAULTS
from experts_shared.prompt_store import sync_prompts
from experts_shared.prompts import PROMPT_DEFAULTS

if __name__ == "__main__":
    print("synced:", sync_prompts({**PROMPT_DEFAULTS, **MODERATOR_PROMPT_DEFAULTS}))
