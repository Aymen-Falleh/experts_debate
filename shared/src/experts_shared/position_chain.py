from langchain_core.language_models import BaseChatModel
from langchain_core.runnables import Runnable

from experts_shared.prompts import build_prompt
from experts_shared.schemas import Position
from experts_shared.structured import structured


def build_position_chain(llm: BaseChatModel, *, rebuttal: bool = False) -> Runnable:
    """LCEL chain: prompt | llm -> validated Position. Input keys: role, focus, idea, context."""
    return build_prompt(rebuttal=rebuttal) | structured(llm, Position)
