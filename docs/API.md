# API v1

Base path: `/api/v1`. JSON responses. Errors have `error.code`, `error.message`, and normally `error.requestId`. Browser authentication uses an HttpOnly session cookie. Runtime uses `Authorization: Bearer <device token>`; that token is rejected outside `/runtime/*`.

| Method | Route | Purpose |
|---|---|---|
| GET | `/health` | Health and model configuration |
| POST | `/auth/register`, `/auth/login` | `{email,password,name?}` |
| POST | `/auth/logout` | Invalidate current session |
| GET | `/me`, `/dashboard` | User and measured workspace records |
| GET/POST | `/agents` | List/create; strict configuration |
| POST | `/agents/bootstrap` | Idempotently provision the five owned core configurations in PAUSED state |
| POST | `/agents/builtin/:key/activate` | Atomically activate the chosen owned core agent for wheel launch |
| POST | `/agents/generate` | `{prompt}` → validated model proposal |
| PATCH | `/agents/:id` | New immutable configuration version |
| GET | `/agents/:id/versions` | Owned snapshots |
| POST | `/agents/:id/test` | `{input?}`; local contract check or cloud sandbox |
| POST | `/agents/:id/activate`, `/pause`, `/archive` | Lifecycle |
| POST | `/agents/:id/packages` | Build checksum envelope |
| GET | `/packages`, `/packages/:id/download` | List/download |
| GET/POST | `/tasks` | List/submit durable work |
| GET | `/tasks/:id` | Status, event timeline and result |
| POST | `/tasks/:id/approval`, `/cancel` | Validated transitions |
| GET | `/devices` | Public device records, never token hashes |
| POST | `/devices/register` | `{name}` → one-time raw token |
| POST | `/devices/:id/revoke` | Disable token immediately |
| POST | `/runtime/heartbeat` | Update last-seen |
| GET | `/runtime/sync`, `/runtime/pending` | Versions/installations, running work |
| POST | `/runtime/installations` | Verify/install package envelope |
| POST | `/runtime/claim` | Claim approved job for this device |
| POST | `/runtime/tasks/:id/result` | `{success,output,checksum?}` |
| GET/POST | `/files` | Owned UTF-8 knowledge `{name,content}` |
| DELETE | `/files/:id` | Remove knowledge source |
| GET/POST | `/conversations` | List/create |
| POST | `/conversations/:id/messages` | `{text}` → persisted turn |
| GET | `/integrations` | Honest adapter configuration status |
| GET | `/account/export` | Download private account data |
| DELETE | `/account` | `{password}` confirmation |

Task input:

```json
{
  "input": "Create a note",
  "tool": "files.write",
  "deviceId": "registered-device-uuid",
  "agentId": "optional-active-agent-uuid",
  "path": "note.md",
  "content": "# A verified note",
  "idempotencyKey": "unique-client-request-id"
}
```

Cloud tools are `text.generate` and `knowledge.answer` (the latter uses `fileIds`). Local tools are `files.list` and `files.write`. Unknown fields/tools are rejected. The server derives ownership; clients cannot assign task owners or final status.

States: `WAITING_APPROVAL → QUEUED → RUNNING → COMPLETED | FAILED`, with cancellation from any nonterminal state. Cloud requests begin at QUEUED. Terminal transitions cannot be approved again.

Agent lifecycle is independent of task state. PAUSED/ARCHIVED agents reject new work and are excluded from cloud/Runtime queue claims. Queued work remains QUEUED until reactivated. Already-running operations can finish. Omitted `agentId` binds to the user's DANER configuration and cannot bypass its paused state.

Core version 1 configurations are shipped and schema-validated; activation does not falsely mark them provider-tested. An edited core version follows the same test-before-activation rule as custom configurations.
