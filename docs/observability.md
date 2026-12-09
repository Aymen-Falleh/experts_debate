# Observability and evals (Langfuse)

## What gets traced
One **Langfuse session = one debate** (`session_id = debate_id`). Inside it: the LangGraph run
(`debate`), `select_agents`, `synthesize`, and, via the A2A hop, each specialist's
`<role>-position` / `<role>-rebuttal` / `<role>-research` runs with their LLM and MCP tool spans.
Tracing is optional: with no keys the app runs untraced.

```mermaid
flowchart LR
  subgraph Session[Langfuse session = debate_id]
    D[debate run] --> S[select_agents]
    D --> A1[marketing-position] & A2[engineer-position]
    A1 --> T1[MCP tool spans]
    D --> SY[synthesize]
  end
  R[runner] -->|scores| Session
  E[evals/run_eval.py] -->|eval.* scores| Session
```

## Prompts
`expert-system`, `moderator-select-system`, `moderator-synth-system` live in Langfuse
(label `production`) with in-code fallbacks, so editing a prompt needs no deploy and Langfuse
being down never breaks a debate. Variables use `{single_braces}` (LangChain templating).
`uv run python evals/sync_prompts.py` pushes the code defaults as a new version.

## Scores (per debate, automatic)
| Score | Meaning |
|---|---|
| `length_compliance` | share of positions within the word limit (+25% slack) |
| `availability_ratio` | share of agent calls that answered |
| `grounded_ratio` | share of round-1 positions that used research tools |
| `verdict_produced` | 1 if synthesis succeeded |

## Evals
`evals/ideas.json` holds 12 varied ideas. `evals/run_eval.py` runs them through the live API
(sequentially, to respect free-tier limits) and adds an LLM judge (`judge_concreteness`,
`judge_non_redundancy`, `judge_verdict_grounding`). Compare two prompt versions:
```
uv run python evals/run_eval.py --label baseline --limit 5
# edit the prompt in Langfuse (or code), then
uv run python evals/run_eval.py --label v2 --limit 5
uv run python evals/run_eval.py --compare evals/results/baseline.json evals/results/v2.json
```
Budget note: a full 12-idea run is roughly 12 debates + 12 judge calls; on the Groq free tier run
it in chunks (`--limit`) across days or models.

## Dashboards to build in the Langfuse UI
Latency per node, tokens per agent, failure rate by `availability`, and score trends by `eval.*`.
