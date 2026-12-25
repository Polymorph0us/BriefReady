# BriefReady Phase 1 Threat Model

## 1. System Overview & Data Flows
1. **Browser Client (`PasteCanvas`, `DualViewWorkspace`, `useBriefStore`)**
   - Holds pasted client requests, brief state, and optional opt-in history in `localStorage` (7-day TTL).
2. **Next.js API Route (`POST /api/analyze`)**
   - Validates payload (`MAX_RAW_TEXT_CHARS = 10,000`, `MAX_BODY_BYTES = 42,048`).
   - Enforces per-IP rate limiting and daily token budget via Upstash Redis REST (with in-memory fallback).
   - Runs `extractWithLLM` (Groq) when `GROQ_API_KEY` is configured and budget allows, then `mergeAndVerifyBrief` + Phase 1 state derivation.
3. **External LLM Provider (Groq)**
   - Receives `<client_request>` text + regex-detected vague-term spans.
   - Configured with Zero Data Retention (ZDR) at the organization level; no training on client text.

## 2. Trust Boundaries
- **TB1: Browser <-> API Route:** Untrusted user input; validated with Zod (`AnalyzeRequestSchema`), size-capped, and rate-limited.
- **TB2: API Route <-> Groq LLM:** Untrusted model output; constrained by `strict: true` JSON Schema, 15s timeout, `finish_reason === 'length'` check, Zod validation, and verbatim quote verification (`findExactQuoteSpan`). Unverified `Confirmed` claims are rejected, never surfaced as confirmed.
- **TB3: Client Text <-> Prompt Injection:** Client text is wrapped in `<client_request>` delimiters; state is derived deterministically in TypeScript (`stateMachine.ts`), never delegated to the LLM.
- **TB4: Browser Storage <-> Sensitive Client Data:** History persistence is opt-in (`historyEnabled: false` by default) and expires after 7 days.

## 3. Threats & Mitigations
| Threat | Mitigation |
| --- | --- |
| Prompt injection forcing fabricated scope | `<client_request>` isolation + deterministic verbatim quote gate + pure state machine (`deriveClaimState`) |
| Hallucinated Confirmed requirements | Unmatched quotes rejected in `mergeAndVerifyBrief`; count logged without logging raw text |
| Unsupported manual edits inheriting proof | `updateItem` / `changeItemStatus` re-verify against `rawText`; unsupported edits demote to `Unclear` with `user_note` provenance |
| Quota exhaustion / DoS across instances | Distributed Upstash Redis per-IP rate limit (20 req/min) + daily token budget fallback to local mode |
| XSS / Clickjacking / Content injection | CSP (`default-src 'self'`, `frame-ancestors 'none'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` |
| Sensitive text leakage in logs/errors | `readProviderError` redacts `apiKey` and `rawText`; quote rejection logs counts only |
