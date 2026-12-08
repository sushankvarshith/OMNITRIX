# OMNITRIX | Making AI Agents & Automation Accessible to Everyone

**PromptWars × NARAYANA! 2026 | Agentic AI & Automation | T Sushank Varshith**

Describe a job in ordinary language, review the tools an agent can use, and decide when it can run. The Omnitrix dial brings those agents into one workspace. A student can build a tutor for their notes; a small business can prototype a receptionist from a sample call transcript. Neither workflow requires writing an agent program.

## Try the showcase first

From the repository root (Node.js 24 and npm):

```sh
cd OMNITRIX16
npm ci
npm run build
npm run preview -- --port 4173
```

Open **http://localhost:4173**. The dial opens directly, with no account or API key. Use the wheel's arrow keys and Enter, or use the labeled workspace navigation. Typed commands work without microphone permission.

### Follow the presentation's call-receiver example

| Presentation step | What to do | What to look for |
|---|---|---|
| Describe → Generate | In **Agent Studio**, enter `Create a call receiver for a school admissions desk` and select **Generate configuration**. | A named reception assistant, editable instructions and a text tool. |
| Customize → Configure | Change its greeting or escalation instructions, review execution mode and allowed tools, then **Save agent**. | **My Agents** shows a versioned draft. |
| Download | **Test**, **Activate**, then **Export**. In **Packages**, download the `.omniagent`. | Inspect the JSON configuration and its payload checksum. The download contains data, not executable code. |
| Execute | Return to **My Agents**, open its workspace, and run `A parent called about admissions hours.` | A sample greeting, caller note and suggested follow-up appear in task history. Refresh to verify persistence. |

**What this demonstrates:** the static build runs a deterministic browser simulation. It does not answer real calls, contact Gemini, access Gmail, or control a desktop. For a real approved file operation, follow [First real local task](#first-real-local-task) in the connected app. Demo packages are previews; generate a package in the connected account for Runtime installation.

## Two ways to run the project

| | Static showcase (`OMNITRIX16/`) | Connected platform (repository root) |
|---|---|---|
| Frontend | React, TypeScript, Vite; hash routes work on static hosts | React dial and workspace served by Express |
| Identity and storage | Guest workspace in this browser's localStorage | Cookie session, account-owned records and SQLite WAL |
| Generation and execution | Rule-based drafts and sample responses; optional browser speech | Server-side Gemini for text tasks; a device-authorized Node Runtime for scoped file operations; optional local Python DANER assistant |
| Feasibility | Static assets, no always-on application server | API/worker must run for cloud jobs; desktop execution requires a connected device and explicit permissions |

The deck's hybrid execution idea is implemented as a choice of **tools and execution mode**. Cloud agents generate text or use uploaded sources. Local document agents can list or create files inside a granted workspace. Export alone does not grant device access. Live telephony and mobile execution remain outside this release. The deck's research references are not a list of installed services: this implementation uses SQLite and Gemini, and does not require PostgreSQL, Supabase or Twilio.

**How the technical approach maps to the MVP:** React, Tailwind CSS and Vite power the interface. Express handles registration, session checks, versioning and the job queue; Python FastAPI, Pydantic and Uvicorn serve the optional DANER assistant. The slide’s testing and monitoring stages are visible in **My Agents → Test**, **Command Center** and **Task History**. A package checksum verifies content integrity; the connected Runtime separately verifies ownership and permissions before installation. The showcase deploys as plain static files without Docker.

## Start on Windows

Requires **Node.js 24+** and npm.

```powershell
npm ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
# Edit .env: set GEMINI_API_KEY for live AI.
npm run dev
```

Open **http://localhost:3000**. Sign in or create an account (password: at least 10 characters). Authentication is required before the main dial or any workspace page is displayed. Each account starts with five paused core agent configurations. Tasks and device registrations are created by the operator.

The shared authentication gate verifies the server session on initial load, browser Back/Forward, tab focus, and restored pages. Logout unmounts account UI and propagates to other tabs; opening a protected URL or pressing Back after logout returns to sign-in. User identity is never accepted from browser local storage.

The API binds to localhost by default. `HOST=0.0.0.0` enables network access. Set `APP_URL` to the actual browser origin when deploying.

### What works without an API key?

Accounts, agent configuration/versioning, local-agent validation and activation, packages, knowledge storage, device registration, and real Runtime file actions. Model-backed actions fail explicitly until a valid key is configured.

### First real local task

1. Explore Templates → Local Document Agent → Customize → Save.
2. My Agents → Test → Activate → Export.
3. Packages → Download the `.omniagent`.
4. Runtime & Devices → enter a device name → Issue device credential. Copy the token.
5. In a second PowerShell terminal at the project root:

```powershell
$env:OMNITRIX_DEVICE_TOKEN="paste-issued-token"
$env:OMNITRIX_ALLOW_FILES="true"
$env:OMNITRIX_WORKSPACE="D:\OmnitrixWorkspace"
npm run runtime -- import "C:\path\to\download.omniagent" --grant-files
npm run runtime -- run
```

6. My Agents → your local agent → Open workspace → `files.write` → select device → provide task description, a new `notes.md` filename, and exact file contents.
7. Create approval request → inspect and approve it.
8. Runtime creates the file, reads it back, verifies SHA-256, and reports the result. Task History shows the durable event timeline.

Runtime only creates **new** flat `.txt`, `.md`, `.json`, or `.csv` files within the selected workspace; it never overwrites existing files or executes package code.

### Activate, pause, and launch from the wheel

- The five core wheel agents are real account-owned configurations, initially paused. Each has its own workspace and an **Activate agent / Pause agent** control.
- My Agents uses the same saved state and controls, including for custom agents.
- Align a wheel agent and confirm it: the server activates it first, then the existing launch animation plays and its workspace opens. If activation fails, the wheel shows the error and stays in place. My Agents is a collection shortcut and does not activate anything.
- Pause blocks new tasks and keeps queued tasks on hold in both cloud workers and Runtime. Already-running work can finish; individual tasks have a separate Cancel control.
- Core configurations can be enabled without a provider call. Edited versions and custom agents still require their version test before activation. A model key is still required for model execution.
- Activation does not connect missing adapters. Research supports synthesis, Observer supports text-described diagnostics, and Call Receiver supports transcript/greeting-policy text evaluation; live search, screen capture and telephony remain unavailable.
- Changes synchronize across pages and browser tabs. Wheel confirmation activates the selected agent; visiting DANER also activates its assistant when applicable.

### Cloud tasks and tutor

Configure `GEMINI_API_KEY` and optionally `GEMINI_MODEL` in `.env`; restart the server.

- Main Chatbot: persisted conversations using the real provider.
- `text.generate` in an active cloud agent workspace: durable generation executed by the worker.
- Knowledge: upload UTF-8 `.txt`, `.md`, or `.csv`, up to 100 KB.
- Smart Tutor: activate the template, select `knowledge.answer`, choose sources, and submit a question. The model receives source line references; citations are model-generated and are not independently entailment-validated.

Closing the browser does not cancel accepted cloud jobs. The API/worker process must remain running.

### Independent worker

Set `EMBEDDED_WORKER=false` on the API, then run:

```powershell
npm run worker
```

API and worker must use the **same local SQLite database path**. SQLite WAL is the durable queue; no Redis service is needed for this release. Expired cloud generation leases can be reclaimed. Non-idempotent local writes are never replayed automatically.

### Build and verify

```powershell
npm run lint
npm test
npm run build
$env:NODE_ENV="production"
npm start
```

Production cookies require HTTPS; use a TLS reverse proxy and configure `APP_URL`. For local HTTP development, leave `NODE_ENV` unset. `npm run preview` serves only static assets and is not a substitute for the API.

The test suite creates isolated temporary accounts/database/workspace and runs the actual Runtime child process.

## Structure

| Path | Purpose |
|---|---|
| `src/App.tsx` | Original landing/dial; routes into live workspace |
| `src/pages/LiveWorkspace.tsx` | Connected application screens |
| `src/pages/live.css` | Responsive dark/lime workspace style |
| `backend/api.ts` | Versioned API, sessions, ownership and lifecycle rules |
| `backend/core.ts` | SQLite schema, transactions, package contracts |
| `backend/model.ts` | Server-only Gemini gateway |
| `backend/worker.ts` | Durable cloud worker and lease recovery |
| `runtime/cli.ts` | Device-authenticated local execution host |
| `tests/platform.test.ts` | End-to-end and security-boundary checks |
| `docs/` | Architecture decision, status, API and operations |

The original prototype screens remain in `src/pages` as design references. Live routes use `LiveWorkspace`; browser-local prototype state is not imported into authenticated accounts.

## Storage and credentials

- Server data: `data/omnitrix.sqlite` (ignored by Git).
- Passwords: salted scrypt hashes; session/device tokens: hashed server-side.
- Browser sessions: HttpOnly, SameSite=Strict, seven-day expiry.
- Provider key: server environment only; never embedded in packages.
- Runtime token: environment variable; supply from an OS secret manager for deployments. This CLI does not yet integrate native credential storage.
- Runtime receipts: `.receipts/` inside its workspace, used to report completed work after disconnection.
- Account Settings provides export and password-confirmed account deletion.

## DANER — Intelligent Automation Agent

DANER is OMNITRIX's dedicated digital automation assistant. It transforms natural-language instructions into real-world actions across browsers, desktop applications, email, and files.

### Start DANER Backend (Python FastAPI)

DANER runs on a separate Python backend. In a separate PowerShell window:

```powershell
# Install dependencies (one-time)
pip install -r daner/requirements.txt
python -m playwright install chromium

# Configure
if (!(Test-Path daner/.env)) { Copy-Item daner/.env.example daner/.env }
# Edit daner/.env: set GEMINI_API_KEY for live AI

# Start
python daner/main.py
# DANER API: http://127.0.0.1:8741
```

### Run DANER Tests

```powershell
python -m daner.tests.test_daner
```

### Scope and limits

Use the connected DANER service on a trusted, single-operator desktop. Its voice, memory and automation process are shared on that machine; it is not a tenant-isolated cloud service. Browser HTTP requests go through the signed-in, local-only Express bridge. Keep the Python listener on loopback. Browser speech support depends on the browser and permission; the command box remains available.

[Static deployment](OMNITRIX16/README.md) ? [API contracts](docs/API.md) ? [Operations and backups](docs/OPERATIONS.md) ? [Delivery status](docs/STATUS.md) ? [DANER third-party notices](daner/THIRD_PARTY_NOTICES.md)
