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
| `stance_change_rate` | share of experts whose stance changed between rounds |
| `round2_unanimous` | 1 if every expert ended round 2 with the same stance |
| `round2_overlap` | three-word phrases shared between round-2 answers (0 = all distinct) |

Verified live on 2026-12-16 (Langfuse 4.99): one debate produced 15 traces in one session, with model and
tool calls, token counts and scores. The A2A hop starts new traces, so they are grouped by session
rather than nested in one tree.

## Evals
`evals/ideas.json` holds 14 ideas; the first 6 are the fixed comparison set. Latest results: [`eval-report.md`](eval-report.md). `evals/run_eval.py` runs them through the live API
(sequentially, to respect free-tier limits) and adds an LLM judge (`judge_concreteness`,
`judge_non_redundancy`, `judge_verdict_grounding`). Compare two prompt versions:
```
RATE_LIMIT_DEBATES_PER_IP_PER_HOUR=50 docker compose up -d moderator   # the default is 5 per hour
uv run python evals/run_eval.py --label baseline --limit 5
# edit the prompt in Langfuse (or code), then
uv run python evals/run_eval.py --label v2 --limit 5
uv run python evals/run_eval.py --compare evals/results/baseline.json evals/results/v2.json
```
Budget note: a debate takes roughly 13-25 model requests and Groq allowed 100 per day per key and model
when last checked, so run in chunks: `--resume` continues a label and redoes rate-limited ideas.
After changing a prompt in code, run `evals/sync_prompts.py`: prompts stored in Langfuse win over code.

## Dashboards to build in the Langfuse UI
Latency per node, tokens per agent, failure rate by `availability`, and score trends by `eval.*`.
