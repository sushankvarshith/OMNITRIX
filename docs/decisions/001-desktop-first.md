# ADR 001 — Preserve frontend, complete a desktop-first vertical slice

Status: implemented for initial local release.

The repository already contained React/Vite screens and Express model endpoints. Most records were seeded browser state. The blueprint explicitly prioritizes website → package → Runtime → verified local task over breadth.

## Decision

Retain the landing experience and TypeScript toolchain. Introduce a connected workspace using an authenticated versioned Express API, SQLite WAL, transactional durable jobs, and a separate Node desktop Runtime CLI. The CLI executes only registered file tools and contacts the backend using a scoped revocable device token.

## Alternatives

Next.js + FastAPI + PostgreSQL + Redis/Celery would align with the suggested infrastructure and support broader deployment. It would also require replacing the existing stack and local service prerequisites before proving execution.

Tauri provides a native UI and better credential/keychain integration; it is the logical next Runtime host. The CLI proves the contract first.

## Consequences

One-command local setup, testable actual file execution and durable backend state. API and worker share a local database, so this is not a multi-node deployment architecture. Generic record tables provide flexibility but lack the relational constraints of the blueprint's full PostgreSQL schema. A future migration must preserve immutable versions, owner boundaries, task events and installation identity.

No unsupported adapter is advertised as connected. A missing model key is an actionable error, not a fabricated response.
