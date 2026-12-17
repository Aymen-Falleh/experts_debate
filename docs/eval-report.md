# Debate quality: before and after

> These results predate the 2026-12-17 changes to research, citations, prompts and models. The evaluation has not been rerun since; see [qa-report.md](qa-report.md) for what was checked.

Date: 2026-12-16. Harness: `evals/run_eval.py`, the first 4 ideas in `evals/ideas.json`, one debate each.

## Problem
Experts converged. In all 4 baseline debates every expert ended round 2 with the same stance. On the leftover-food idea, four "support" and one "mixed" became five "oppose".

Contributing causes in the code:
- An expert's own round-1 position was listed under "Other experts said".
- Experts saw summaries but not stances, and so did the verdict step.

## Change
- Round 2 separates "your own position" from the others' and shows stances.
- Experts keep their stance unless a specific argument changes it, which they must name.
- The verdict weighs arguments rather than votes and states the strongest objection, or says nobody disagreed.

## Results

| Metric | Before | After | |
|---|---|---|---|
| Debates ending unanimous | 4 of 4 | 2 of 4 | better |
| Experts changing stance | 0.375 | 0.00 | see limits |
| Shared phrasing in round 2 | 0.053 | 0.007 | better |
| Judge: non-redundancy | 0.70 | 0.75 | slightly better |
| Judge: concreteness | 0.90 | 0.85 | slightly worse |
| Judge: verdict follows from debate | 1.00 | 0.90 | worse |
| Answers received | 100% | 100% | same |

Of the two debates still unanimous, the fax-only social network was opposed by everyone from the start, and the Tunisia websites idea stayed "mixed" throughout.

## Decision
Kept, because it fixes the main problem. This is a judgement call: the plan asked for no drop in judge scores, and two dropped. Each drop equals one point out of five on one or two ideas.

## Limits
- **Four ideas, one run each.** Differences in the judge scores this small cannot be told apart from chance. Round-1 answers also vary between runs.
- **Nobody changed their mind in the new version.** That may be over-correction: a good debate should sometimes persuade someone.
- **The judge is the same model as the debaters** (`gpt-oss-120b`), so it may be lenient.
- Rate limits can switch an answer to the smaller fallback model; runs do not record which model answered.
- An earlier baseline attempt lost 4 of 6 debates to rate limits. Those rows were discarded and two of the ideas rerun.

## Next
Run the full idea set over several days, repeat each idea, and check whether experts change stance when given a genuinely strong counter-argument.
