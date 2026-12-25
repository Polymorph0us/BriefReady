# Phase 1 Evaluation Baseline

Evaluated on `benchmarks/eval-100.json` (frozen `test` split = 40 cases; total = 100 cases).

| Mode | Split | Unsupported-Confirmed | Confirmed P / R | Unclear P / R | Conflict Recall | Missing P / R |
| --- | --- | --- | --- | --- | --- | --- |
| local | test (frozen) | 0/80 | 10.0% / 100.0% | 36.4% / 100.0% | 50.0% | 38.1% / 100.0% |
| local | all (100) | 0/198 | 33.3% / 82.5% | 47.4% / 80.7% | 50.0% | 51.4% / 94.7% |

> Note: `GROQ_API_KEY` was not set during this run, so `hybrid`, `model`, and `plain-prompt` live comparisons were skipped/fell back to `local`.
