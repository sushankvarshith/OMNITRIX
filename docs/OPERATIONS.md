# Operations

## Processes

- API: `npm run dev` or build followed by `npm start`.
- Worker: embedded by default; set `EMBEDDED_WORKER=false` and use `npm run worker` for isolation.
- Runtime: separate terminal/device, `npm run runtime -- run`.
- Health: `GET /api/v1/health`.

Node 24 includes the SQLite driver used here. Node may print an experimental SQLite warning.

## Backup

For a simple consistent backup, stop API and worker, then copy the `data` directory (including any SQLite WAL/SHM files) to private backup storage. Restore while all processes are stopped. Do not copy only the main database file while writers are active. Backups contain private account documents and messages; protect them accordingly. Production automated backup/restore has not been validated.

## Recovery

Cloud model jobs use four-minute leases and bounded provider timeouts. An expired RUNNING cloud job is reclaimable; it may cause another generation charge, but cannot send messages or modify devices.

Runtime jobs are never reclaimed/replayed. The Runtime writes a receipt before reporting completion. On reconnect it submits pending receipts. If no receipt exists, it reports an interrupted failure; inspect the filesystem for a partially completed write. Cancellation cannot undo a write already started.

Runtime `sync` displays installed and latest server agent versions. Download and explicitly import the new version to approve permission changes.

## Deployment boundaries

Use HTTPS, a matching `APP_URL`, protected persistent database storage, and server-only provider keys. Set `HOST=0.0.0.0` behind your ingress if needed. No cross-origin API support is enabled. The same-origin check assumes correctly configured Host/APP_URL.

The application has a basic in-memory per-IP request limit; it is not a distributed abuse-prevention system. There are no production per-user cost quotas yet. Keep this release private until deployment hardening and provider limits have been reviewed.

## Verification

`npm test` covers the local vertical slice with an actual Runtime process and isolated SQLite database. `npm run lint` type-checks frontend, backend, Runtime and tests. `npm run build` creates the production web bundle.

Real provider calls, native mobile execution, email delivery, production load, and disaster recovery require separate acceptance work.
