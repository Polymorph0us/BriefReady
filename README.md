# BriefReady

Turn vague client requests into verified, quote-linked project briefs with **zero silent assumptions**.

## Quick Start

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

- Click **Run Bakery Demo** (or pick any sample request, or paste your own email/chat log).
- Click **Analyze Request** to inspect the dual-view brief, deliverables checklist, and copy-ready client questionnaire.
- Optionally add `OPENAI_API_KEY` in `.env.local` to enable hybrid `gpt-4o-mini` Structured Outputs alongside the local rule engine (with a 5-second timeout fallback and strict verbatim quote verification).

## Tests & Build

```bash
npm test
npm run build
```
