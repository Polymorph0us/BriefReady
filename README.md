# BriefReady

BriefReady is a project-scoping and brief-auditing web application designed for freelancers, digital contractors, and small agencies. It converts unstructured client inquiries (emails, chat logs, meeting notes) into structured, quote-linked project briefs under a strict **Zero Silent Assumptions** policy.

Instead of extrapolating unstated requirements, BriefReady separates every point into **Confirmed** (backed by an exact verbatim substring quote), **Unclear** (subjective or ambiguous phrasing requiring definition), and **Missing (TBC)** (critical technical or business decisions omitted from the request), while generating a verified deliverables checklist and a prioritized client clarification questionnaire.

---

## Table of Contents

- [Core Philosophy](#core-philosophy)
- [Implemented Features](#implemented-features)
- [System Architecture](#system-architecture)
- [Processing Pipeline and Data Flow](#processing-pipeline-and-data-flow)
- [Technology Stack and Rationale](#technology-stack-and-rationale)
- [Architectural Tradeoffs](#architectural-tradeoffs)
- [Security and Privacy Model](#security-and-privacy-model)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Testing and Verification](#testing-and-verification)
- [Future Improvements](#future-improvements)

---

## Core Philosophy

1. **Zero Silent Assumptions:** Unverified or unstated specifications are never presented as confirmed scope.
2. **Verbatim Quote Verification:** Every item classified as `Confirmed` must match an exact character-for-character substring in the original client request. Any LLM-extracted `Confirmed` item that fails exact substring verification is automatically demoted to `Unclear`.
3. **Resilient Hybrid Execution:** The application operates deterministically with its local rule engine and adds Groq `openai/gpt-oss-20b` structured extraction when `GROQ_API_KEY` is configured, with a 15-second timeout fallback.

---

## Implemented Features

- **Request Input Canvas (`src/components/PasteCanvas.tsx`):**
  - Raw text input (10 to 10,000 characters) with live character counter and validation.
  - Pre-loaded sample inquiries (Artisanal Bakery, Fitness Coaching Portal, Law Firm Redesign).
  - Domain template hints (`Auto`, `E-Commerce`, `SaaS`, `Marketing`) to guide missing-decision checks and select matching vague-word filters.
  - Transparent processing and storage disclosure.
- **Dual-View Audit Workspace (`src/components/DualViewWorkspace.tsx`, `src/components/RawTextViewer.tsx`):**
  - Side-by-side layout linking the original client text with interactive requirement cards (`Confirmed`, `Unclear`, `Missing (TBC)`).
  - Synchronized span highlighting (`quoteStart` / `quoteEnd`) between the raw text viewer and requirement cards.
  - Inline re-editing and re-analysis of the raw client request.
- **Deterministic NLP and Ambiguity Engine (`src/lib/brief/vagueTerms.ts`, `src/lib/brief/ruleEngine.ts`):**
  - Dictionary of 128 subjective terms across 5 categories (`Design`, `Scope`, `Timeline`, `Technical`, `UX`) with ±20-character false-positive context filtering (e.g., ignoring `Modern` in `Modern Warfare`).
  - Tentative-scope phrase detection (e.g., `if possible`, `maybe`, `nice to have`).
  - Automatic vague-word filtering follows the selected project type; `Auto` scans all word sets. A manual filter can override it with SaaS, marketing, or E-Commerce vocabulary.
  - Multi-match confirmed pattern extraction; unparsed requirement sentences are routed to `Unclear` rather than silently confirmed.
  - Deterministic missing-decision checks (payments, delivery, content ownership, launch date, authentication/roles, budget).
- **Hybrid LLM Extraction and Verification (`src/lib/brief/llmExtractor.ts`, `src/lib/brief/mergeAndVerify.ts`):**
  - Groq `openai/gpt-oss-20b` integration using strict JSON Schema and Zod validation.
  - 15,000 ms `AbortController` timeout with automatic fallback to `local-rules` mode.
  - Merges LLM output with deterministic vague-term and missing-decision checks so template hints apply in both modes.
- **Interactive Brief Editing and Synchronization (`src/store/useBriefStore.ts`, `src/components/RequirementCard.tsx`):**
  - Inline editing of requirement titles, reasons, follow-up questions, and statuses with cancel-safe draft state.
  - Relational linking (`sourceItemId`) keeping `items`, `deliverables`, `questions`, and summary statistics synchronized across edits, status changes, and deletions.
  - Client-side guard that auto-demotes manually added `Confirmed` items lacking a verbatim quote.
- **Deliverables, Questionnaire, and Export (`src/lib/brief/exportBrief.ts`):**
  - Deliverables checklist derived strictly from `Confirmed` items.
  - Prioritized (`high`, `medium`, `low`), toggleable, and editable client follow-up questionnaire with live reply preview.
  - One-click clipboard copy (with `execCommand` fallback), Markdown (`.md`) download using dynamic backtick fencing, and full-report PDF export via `@media print`.
- **Local Session History (`src/components/HistoryDrawer.tsx`):**
  - Stores up to 15 analyzed briefs in browser `localStorage` (`briefready-storage-v1`) with load, individual delete, and clear-all controls.

---

## System Architecture

BriefReady is structured as a unified Next.js 15 App Router application combining server-side API orchestration with client-side state and document export.

```mermaid
flowchart TD
    User["User / Browser"] --> UI["Next.js 15 React 19 UI"]
    UI <--> Store["Zustand Store (localStorage)"]
    UI -->|"POST /api/analyze"| API["Next.js Route Handler (/api/analyze)"]

    API --> Guard["Body Size Guard (32 KB) & Rate Limiter (20 req/min)"]
    Guard --> ZodReq["AnalyzeRequestSchema (Zod)"]
    ZodReq --> LLM["extractWithLLM() - Groq openai/gpt-oss-20b (15s timeout)"]
    ZodReq --> Rules["Local Rule Engine & Vague Term Detector"]

    LLM -->|"Structured JSON or null on fallback"| Merge["mergeAndVerifyBrief()"]
    Rules --> Merge

    Merge --> Verify["findExactQuoteSpan() Verbatim Gate"]
    Verify --> ZodRes["BriefAnalysisSchema (Zod)"]
    ZodRes -->|"200 JSON"| UI
```

---

## Processing Pipeline and Data Flow

```mermaid
sequenceDiagram
    autonumber
    actor Builder
    participant FE as Next.js Client & Zustand
    participant API as POST /api/analyze
    participant LLM as Groq openai/gpt-oss-20b
    participant Merge as mergeAndVerifyBrief

    Builder->>FE: Paste raw client request & click Analyze
    FE->>API: POST { rawText, templateHint }
    API->>API: Check IP rate limit (429) & 32 KB body cap (413)
    API->>API: Validate rawText (10..10,000 chars) via Zod
    alt GROQ_API_KEY configured
        API->>LLM: Send <client_request> with JSON Schema (15s timeout)
        LLM-->>API: Structured JSON or timeout/error fallback
    end
    API->>Merge: Combine LLM output (if any) + ruleEngine + vagueTerms
    Merge->>Merge: Verify every Confirmed quote via rawText.indexOf()
    Merge->>Merge: Demote non-verbatim Confirmed items to Unclear
    Merge->>Merge: Build Deliverables & prioritized Client Questions
    Merge-->>API: Validated BriefAnalysis payload
    API-->>FE: HTTP 200 BriefAnalysis JSON
    FE->>FE: Persist to localStorage & render Dual-View Workspace
```

---

## Technology Stack and Rationale

| Layer | Technology | Rationale |
|---|---|---|
| Framework | Next.js 15 (App Router, TypeScript) | Consolidates frontend rendering and server-side API route handling in a single deployable unit, eliminating cross-origin setup and cold-start overhead between separate servers. |
| UI & Styling | React 19, Tailwind CSS v4, Lucide Icons | Enables rapid, responsive split-pane layouts, dark/light theming, and print-specific CSS (`@media print`) without heavy UI component library overhead. |
| State Management | Zustand (`persist` middleware) | Minimal boilerplate for synchronizing edits across the raw text highlighter, requirement cards, deliverables checklist, and `localStorage` session history. |
| Validation | Zod | Single source of truth for runtime validation of API inputs, Groq JSON responses, and synthesized brief payloads, paired with full TypeScript type inference. |
| AI Extraction | Groq `openai/gpt-oss-20b` (`json_schema`, strict mode) | Uses low reasoning effort and a 4,096-token completion cap, validates output with Zod, and allows 15 seconds before falling back. Truncated completions fall back to local rules. The browser waits up to 18 seconds for the API before using local rules. |
| Testing & Linting | Jest (`ts-jest`), ESLint 9 (`eslint-config-next`) | Fast unit and route-handler testing in Node alongside React 19 and Next.js static analysis. |

---

## Architectural Tradeoffs

1. **Next.js Route Handler vs. Separate Fastify Backend**
   - *Decision:* Implemented the backend as a Next.js App Router endpoint (`src/app/api/analyze/route.ts`) rather than a standalone Fastify server.
   - *Tradeoff:* Simplifies deployment, local development, and type sharing (`src/lib/brief/schema.ts`), at the cost of coupling API scaling to the Next.js runtime.
2. **CSS `@media print` vs. `@react-pdf/renderer`**
   - *Decision:* Implemented PDF export using a dedicated `hidden print:block` full-report layout and `window.print()`.
   - *Tradeoff:* Avoids large client-side PDF bundle sizes and React 19 peer-dependency conflicts, while relying on the browser's native print-to-PDF dialog for layout pagination.
3. **In-Memory Rate Limiter vs. Distributed Store**
   - *Decision:* Added an in-memory per-IP sliding-window rate limiter (`20` requests/minute) in `src/app/api/analyze/route.ts`.
   - *Tradeoff:* Zero external infrastructure required for MVP/single-instance hosting, though limits are per-instance in multi-instance serverless environments.
4. **Browser `localStorage` vs. Server Database**
   - *Decision:* Persisted the 15 most recent briefs exclusively in browser `localStorage` (`briefready-storage-v1`).
   - *Tradeoff:* Enables zero-login, zero-database onboarding and keeps historical sessions on the user's device, at the cost of no cross-device sync.
5. **Hybrid Rule Engine + LLM vs. LLM-Only**
   - *Decision:* Paired Groq `openai/gpt-oss-20b` with a deterministic regex/keyword engine and a strict `indexOf` verbatim quote gate.
   - *Tradeoff:* Guarantees the app functions without an API key and prevents silent LLM hallucinations, though local-only mode has narrower semantic coverage on novel domains than the LLM.

---

## Security and Privacy Model

- **Server-Side Secret Isolation:** `GROQ_API_KEY` is read exclusively on the server in `src/lib/brief/llmExtractor.ts` and is never exposed to client bundles.
- **Request Guards (`src/app/api/analyze/route.ts`):**
  - Enforces a `32,768`-byte raw payload limit (`HTTP 413`) prior to `JSON.parse`.
  - Enforces per-IP rate limiting (`20` requests/minute, `HTTP 429` with `Retry-After: 60`).
  - Validates trimmed input length (`10..10,000` characters) via Zod (`HTTP 400`).
- **Prompt-Injection Mitigation (`src/lib/brief/llmExtractor.ts`):** Wraps user input in `<client_request>...</client_request>` delimiters and instructs the model to treat the block strictly as untrusted data. Verbatim quote verification independently prevents fabricated `Confirmed` items.
- **HTTP Security Headers (`next.config.ts`):** Sets `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy`.
- **XSS and Export Safety:** React renders all client and model outputs as escaped text nodes (no `dangerouslySetInnerHTML`). Markdown exports compute dynamic backtick fence lengths (`>= 4` backticks) to prevent code-block breakouts.
- **Data Handling Disclosure:** Pasted request text is sent to the BriefReady server for analysis and, when `GROQ_API_KEY` is configured, forwarded to Groq for extraction. Brief history remains in the browser.

---

## Project Structure

```text
src/
├── app/
│   ├── api/analyze/route.ts       # POST /api/analyze (rate limit, 32 KB cap, Zod, LLM + rules)
│   ├── globals.css                # Tailwind v4 theme tokens & @media print rules
│   ├── layout.tsx                 # Root layout & metadata
│   └── page.tsx                   # Main workspace shell & SSR hydration guard
├── components/
│   ├── DualViewWorkspace.tsx      # Split-pane workspace, tabs, exports, & print view
│   ├── Header.tsx                 # Navigation bar, workflow stepper, theme toggle
│   ├── HistoryDrawer.tsx          # localStorage session history drawer
│   ├── PasteCanvas.tsx            # Input canvas, samples, template hints, privacy notice
│   ├── RawTextViewer.tsx          # Highlighted source text & inline re-analysis editor
│   └── RequirementCard.tsx        # Editable Confirmed / Unclear / Missing requirement card
├── lib/brief/
│   ├── __tests__/                 # Jest test suites (unit, 50-corpus, API route, LLM, store)
│   ├── exportBrief.ts             # Client questionnaire & Markdown formatter
│   ├── llmExtractor.ts            # Groq structured extraction client with 15s timeout & XML delimiters
│   ├── mergeAndVerify.ts          # Hybrid merger & verbatim quote verification gate
│   ├── ruleEngine.ts              # Deterministic confirmed/unclear/missing extractors
│   ├── samples.ts                 # Built-in sample client requests
│   ├── schema.ts                  # Zod schemas & TypeScript types
│   └── vagueTerms.ts              # 128-term subjective ambiguity dictionary
└── store/
    └── useBriefStore.ts           # Zustand store with localStorage persistence & item sync
```

---

## Getting Started

### Prerequisites

- Node.js 20+ and npm

### Installation

```bash
npm install
```

### Environment Configuration (Optional)

By default, BriefReady runs in **Local Rule Engine** mode with zero external API keys required. To enable Groq hybrid extraction, create `.env.local` from `.env.example`:

```bash
cp .env.example .env.local
```

Set your key in `.env.local`:

```env
GROQ_API_KEY=your_groq_api_key_here
```

### Development Server

```bash
npm run dev
```

Open `http://localhost:3000` in your browser.

---

## Testing and Verification

Run the automated test suite, type checker, linter, and production build:

```bash
npm test -- --verbose
npx tsc --noEmit
npm run lint
npm run build
```

### Test Coverage

- `src/lib/brief/__tests__/analyzer.test.ts`: Vague-term dictionary coverage (100+ terms), false-positive filtering, multi-match confirmed patterns, unparsed-clause demotion, hybrid missing-check preservation, and verbatim quote demotion.
- `src/lib/brief/__tests__/corpus50.test.ts`: 50 synthetic client requests verified for schema validity and 100% verbatim quote integrity.
- `src/lib/brief/__tests__/apiRoute.test.ts`: `POST /api/analyze` status codes (`200`, `400`, `413`, `429`) and `Retry-After` header verification.
- `src/lib/brief/__tests__/llmExtractor.test.ts`: Missing API key warning, `<client_request>` prompt wrapping, HTTP 500 fallback, invalid Zod JSON fallback, and `AbortError` timeout fallback.
- `src/lib/brief/__tests__/store.test.ts`: Zustand store synchronization across edits, status transitions, auto-demotion of unquoted additions, deletions, and history clearing.

---

## Future Improvements

1. **Contextual Negation and Contradiction Detection:** Detect negated requirements (e.g., `"we do not want a modern theme"`) and flag conflicting client constraints (e.g., enterprise scope paired with a minimal budget).
2. **Distributed Rate Limiting and Abuse Protection:** Replace the in-memory rate limiter with a Redis-backed limiter (e.g., Upstash) for multi-instance serverless deployments.
3. **Shareable Read-Only Client Briefs:** Optional encrypted or tokenized share links so builders can send the verified brief and questionnaire directly to clients.
4. **Expanded Domain Rule Packs and Multi-Language Support:** Broaden deterministic `CONFIRMED_PATTERNS` and `vagueTerms` dictionaries for mobile, AI/ML, and non-English client inquiries.
5. **End-to-End Browser Tests:** Add Playwright tests covering interactive editing, quote-span click-to-scroll, and print layout verification.
