import os

AGENT_NAMES = ["marketing", "sales", "product", "teamlead", "engineer"]


def agent_urls_from_env() -> dict[str, str]:
    """AGENT_<NAME>_URL for each specialist; unset ones are simply not part of the pool."""
    urls = {n: os.environ.get(f"AGENT_{n.upper()}_URL", "") for n in AGENT_NAMES}
    return {n: u for n, u in urls.items() if u}
