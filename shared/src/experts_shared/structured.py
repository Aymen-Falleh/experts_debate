"""Reliable structured output for chat models.

Tool-calling based structured output fails on Groq when the model answers in prose
("Tool choice is required, but model did not call a tool", HTTP 400). Two measures keep the
failure rate of a single generation low, and a short retry absorbs the rest:
- strict JSON-schema mode (without `strict` the small model often echoes the schema itself);
- an explicit list of the expected keys in the prompt (strict mode alone still drops fields).
"""

from typing import Any

import groq
from langchain_core.exceptions import OutputParserException
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import SystemMessage
from langchain_core.prompt_values import ChatPromptValue, PromptValue
from langchain_core.runnables import Runnable, RunnableLambda
from pydantic import BaseModel

RETRYABLE = (groq.BadRequestError, OutputParserException)


def _kind(prop: dict[str, Any], defs: dict[str, Any]) -> str:
    if "$ref" in prop:
        return _kind(defs[prop["$ref"].rsplit("/", 1)[-1]], defs)
    if "properties" in prop:
        return f"object with keys {_keys(prop, defs)}"
    if "enum" in prop:
        return "one of " + ", ".join(f'"{v}"' for v in prop["enum"])
    if prop.get("type") == "array":
        lo, hi = prop.get("minItems", 0), prop.get("maxItems")
        size = f"{lo}-{hi} items, " if hi is not None else ""
        return f"list ({size}each {_kind(prop.get('items', {}), defs)})"
    if "minimum" in prop and "maximum" in prop:
        return f"{prop.get('type', 'number')} from {prop['minimum']} to {prop['maximum']}"
    return prop.get("type", "value")


def _keys(schema: dict[str, Any], defs: dict[str, Any]) -> str:
    return "; ".join(f'"{name}": {_kind(p, defs)}' for name, p in schema["properties"].items())


def format_hint(schema: type[BaseModel]) -> str:
    """Plain-language description of the JSON object the model must return."""
    s = schema.model_json_schema()
    return (
        f"Reply with one JSON object with exactly these keys: {_keys(s, s.get('$defs', {}))}. "
        "Fill in real values; never return a schema."
    )


def structured(llm: BaseChatModel, schema: type[BaseModel]) -> Runnable[Any, Any]:
    hint = format_hint(schema)

    def add_hint(prompt: PromptValue) -> PromptValue:
        messages = prompt.to_messages()
        if messages and isinstance(messages[0], SystemMessage):
            first = SystemMessage(content=f"{messages[0].text}\n\n{hint}")
            return ChatPromptValue(messages=[first, *messages[1:]])
        return ChatPromptValue(messages=[SystemMessage(content=hint), *messages])

    model = llm.with_structured_output(schema, method="json_schema", strict=True).with_retry(
        retry_if_exception_type=RETRYABLE, stop_after_attempt=3, wait_exponential_jitter=False
    )
    return RunnableLambda(add_hint) | model
