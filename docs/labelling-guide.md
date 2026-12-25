# BriefReady Phase 1 Labelling Guide

## Purpose
This guide defines how two independent labellers annotate client-agency threads into **Phase 1 Claims, Evidence, Slots, and States** so inter-annotator agreement can be measured (target Cohen's $\kappa \ge 0.70$).

## Agreed States
Every claim or decision slot resolves to one of five states:

1. **Confirmed**
   - Supported by at least one **verbatim quote** (`quoteStart`..`quoteEnd` in `source.text`).
   - Not contradicted by another active claim on the same slot.
   - Not negated or explicitly excluded.
2. **Unclear**
   - Mentioned in the thread, but lacks a concrete, testable definition (e.g., subjective buzzwords like `"modern"`, `"ASAP"`, `"simple to use"`), or is tentative (`"maybe"`, `"might"`, `"later"`), or lacks verbatim support.
3. **Conflicting**
   - Two or more active claims on the same slot contradict each other (e.g., `"budget is $500"` vs `"budget is $3,000"`), or a confirmed scope claim conflicts with a tight budget/timeline slot.
4. **Excluded**
   - Explicitly ruled out or negated by the client (e.g., `"no mobile app"`, `"we don't need Stripe"`, `"skip blog"`).
5. **Missing**
   - A required or applicable decision slot from the Decision Catalogue has no claims or evidence in the thread (e.g., e-commerce site with no payment gateway or delivery rules).

## Provenance Rules
- `request`: Original pasted client brief or inquiry.
- `client_reply`: Subsequent client clarification message.
- `user_note`: Freelancer/agency internal note or unverified edit. **Never** auto-promotes to `Confirmed` without verbatim client evidence.

## Tie-Breaking & Dispute Resolution
1. Both labellers annotate independently without seeing each other's labels.
2. Compute Cohen's $\kappa$ across the 30 dual-labelled threads (`node scripts/compute-kappa.cjs <file>`).
3. Any disagreement on state or slot assignment is resolved in a joint review session; the adjudicated label becomes the gold record.
4. Do not tune rules on the frozen `test` split.
