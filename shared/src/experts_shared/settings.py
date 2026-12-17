from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    groq_api_key: str = ""
    groq_api_key_fallback: str = ""  # used only when the primary key hits a rate limit
    llm_model: str = "openai/gpt-oss-120b"  # moderator: selection + synthesis
    llm_agent_model: str = "openai/gpt-oss-120b"  # specialists
    # Used when every key is rate limited on the main model: its daily quota is separate. Smaller
    # and less reliable at structured output, so it is not the first choice. Empty disables it.
    llm_fallback_model: str = "openai/gpt-oss-20b"
    # Last resort, only when Groq is out. On Google's free tier, prompts are used to improve its
    # products. Needs GEMINI_API_KEY; an empty model turns it off.
    gemini_api_key: str = ""
    gemini_api_key_fallback: str = ""  # used when the first Gemini key is out too
    llm_gemini_model: str = "gemini-3.5-flash-lite"
    llm_reasoning_effort: str = "medium"  # "low" saves quota, but argued noticeably worse
    llm_timeout_seconds: float = 45.0
    llm_max_retries: int = 4

    langfuse_host: str = "http://localhost:3100"
    langfuse_public_key: str = ""
    langfuse_secret_key: str = ""

    database_url: str = "postgresql+asyncpg://debate:debate@localhost:5433/debate"
    internal_shared_secret: str = "change-me"  # noqa: S105
    agent_call_timeout_seconds: float = 60.0  # includes round-1 research + the position call
    grounding_budget_seconds: float = 20.0  # research may not consume the whole call budget
    voice_url: str = ""  # empty: the room plays with subtitles only
    max_rounds: int = 2
    rate_limit_debates_per_ip_per_hour: int = 5
    daily_global_debate_cap: int = 50
    cors_origins: str = "http://localhost:3200,http://localhost:3000"


@lru_cache
def get_settings() -> Settings:
    return Settings()
