# Accuracy benchmark

`cases.json` contains 30 invented messages and hand-written expected items. Cases 01–20 are the tuning split; cases 21–30 are holdout. The holdout cases are reserved for final reporting and must not be used to change rule or prompt behavior.

Run `npm run benchmark` to score the deterministic local rule path and the hybrid LLM path separately. When the configured LLM call falls back, the case increments the fallback count and is excluded from hybrid LLM metrics. If no LLM key is configured, the report will show fallbacks and `n/a` metrics instead of treating local fallback output as LLM output. Configured requests run sequentially with at least 6.2 seconds between calls.

Confirmed and Unclear items match one-to-one when their quote text matches an expected quote after case folding and whitespace collapsing. Missing items match one-to-one when their category and title/reason/question text match the expected topic's fixed alias rule in `src/lib/brief/benchmark.ts`. Unmatched predictions count as false positives; unmatched expected items count as false negatives. Per-bucket precision, recall, and F1 use those counts. Overall F1 is micro-averaged across all three buckets. “Invented Confirmed” counts unmatched Confirmed predictions against the hand-written expected answers; non-verbatim Confirmed items are reported separately as an independent quote-integrity check.

The benchmark prints baseline measurements but does not write a results file. Save the baseline after the expected answers have been reviewed and approved.
