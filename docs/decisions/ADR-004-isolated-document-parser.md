# ADR-004: Isolated Child-Process Document Parser

- **Status:** Accepted (implemented in Phase 6)
- **Context:** Uploaded PDF and DOCX files are untrusted input vulnerable to decompression bombs, malformed streams, memory exhaustion, and crashes.
- **Decision:** Execute `packages/core/src/documentParserWorker.cjs` via `child_process.spawn` with stripped environment variables (no DB/API secrets), `--max-old-space-size=128`, a 5-second `SIGKILL` timeout, stdout caps, and ZIP/FlateDecode bomb limits using only Node built-in modules.
- **Alternatives considered:** In-process parsing inside Fastify (rejected because a crash or hang takes down the API server).
- **Consequences:** Parser crashes and timeouts fail cleanly as `FAILED` documents without affecting other requests; server-only code is isolated under `@briefready/core/phase6`.
- **Trade-offs:** Spawning a child process per document adds minor startup overhead compared to a warm worker pool.
