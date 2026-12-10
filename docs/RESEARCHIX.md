# RESEARCHIX

RESEARCHIX replaces the former Deep Research workspace at `/agents/research`.

## Runtime

- Provider: the existing server-side `GEMINI_API_KEY`
- Model: `GEMINI_MODEL`, falling back to the existing OMNITRIX default
- Search: DuckDuckGo HTML retrieval (no second API key)
- Endpoint: authenticated `POST /api/researchix`
- Health: `GET /api/researchix/health`
- Sessions: `GET /api/researchix/sessions`
- Events: `GET /api/researchix/:id/events` (SSE)
- Exports: `GET /api/researchix/:id/export?format=md|pdf|docx`

The service uses bounded `auto`, `quick`, `deep`, and `expert` budgets, deduplicates
URLs, validates public HTTP(S) targets and redirects, retrieves page evidence, and
asks Gemini to synthesize a citation-aware Markdown report. Uploaded reference text
is request-scoped and is not persisted by RESEARCHIX. PDF and DOCX text is extracted
on the server; the extracted private content is used for the active run only.

Research sessions, status, phase checkpoints, metrics, source metadata, and the final
report are persisted in the existing owner-scoped SQLite records. The event stream
replays persisted events, so a browser reconnect can recover the visible timeline.
Cancellation is persisted and prevents a completed worker from overwriting a
cancelled session.

The upload batch is capped at 50 MB, with a 20 MB per-file limit and 20 files per
run. Credentials and sensitive key files are excluded by the browser workspace.

## Local execution

```powershell
npm install
npm run dev
```

Set `GEMINI_API_KEY` in `.env`. `GEMINI_MODEL` is optional and should be set to a
model available to the configured Google GenAI key.

## Current limits

PDF extraction covers text streams; image-only/scanned PDFs require OCR, which is
intentionally not a mandatory dependency. DOCX extraction reads the main document
body and does not execute macros or embedded content. PDF/DOCX exports are
lightweight generated documents and do not reproduce advanced Markdown styling.
In-process research work still consumes provider calls if the Node process itself
is terminated; the persisted checkpoint remains available for inspection, but
automatic resume is not yet implemented.
