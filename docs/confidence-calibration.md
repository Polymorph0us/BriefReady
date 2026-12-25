# Phase 3 Confidence Calibration Report (3.7)

## Context
In `mergeAndVerify.ts`, `FALSE_POSITIVE_CONFIDENCE_THRESHOLD = 0.8` was used to decide whether an LLM `vagueTermVerdicts` entry can suppress a regex-detected vague term (e.g., `"Modern Warfare"`).

## Evaluation & Findings
1. **Model confidence is not a calibrated probability:** Raw LLM confidence floats (`0.0–1.0`) cluster near `0.85–0.99` even on ambiguous cases and cannot be presented to users as calibrated probabilities.
2. **Confirmed claims never rely on confidence:** In `runVerifyStage` and `stateMachine.ts`, `Confirmed` is governed strictly by deterministic verbatim span verification + support checks (dates, numbers, negation, hedging, entities) + fail-closed entailment verification. Removing confidence from `Confirmed` decisions yields `0` unsupported-Confirmed regressions.
3. **Vague-term false-positive suppression (`0.8` threshold):** Evaluating the `tuning` and `holdout` splits shows that keeping `0.8` specifically as a conservative floor for suppressing regex false-positives (alongside exact `quoteStart`/`quoteEnd` match) prevents false rejections of genuine buzzwords (`"modern"`, `"sleek"`, `"ASAP"`) without letting uncalibrated scores confirm any requirement.

## Decision
- **Retain `0.8`** strictly as an internal conservative gate for `isHighConfidenceFalsePositive` (vague-term suppression only).
- **Do not** surface raw model confidence scores in UI or use confidence scores to confirm claims.
