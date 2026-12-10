# OMNITRIX — CODEPARTNER Architecture & Operations Guide

> **Parent Platform:** OMNITRIX (`http://localhost:3000`)  
> **Reference Engine Attribution:** Built on the architecture and SDK protocols of [anomalyco/opencode](https://github.com/anomalyco/opencode) (**MIT License**).  
> **Zero-Setup End-User Experience:** Users sign in once (Google OAuth PKCE or OMNITRIX email/password), select models, code, run programs, inspect diffs/checkpoints, and preview apps directly in the browser without installing Python, Node, Java, or Git locally.

---

## 1. Architecture Overview

| Layer | Component | Responsibility |
|---|---|---|
| **Frontend UI** | `CodePartnerWorkspacePage.tsx`, `CodePartnerLanding.tsx`, `QuickCodingWorkspace.tsx`, `CodePartnerIDE.tsx`, `CodePartnerModals.tsx` | Animated landing composer, Quick Coding runner, full Monaco multi-tab IDE, xterm.js interactive terminal, live responsive preview, diff/checkpoint review |
| **API Gateway & Auth** | `server.ts`, `backend/api.ts`, `backend/core.ts` | Google OAuth 2.0 (PKCE + CSRF state), GitHub OAuth & encrypted token storage, HttpOnly `omni_session` cookies, SSE & WS terminal proxy, preview framing guard |
| **CODEPARTNER Backend** | `codepartner/` (FastAPI on `127.0.0.1:8743`) | OpenCode bridge (`opencode_bridge.py`), multi-provider LLM router (Gemini / OpenAI / Anthropic / OpenRouter / Ollama), backend-enforced 6 modes, isolated workspace jail, sandbox runner, checkpoints/diffs, Git ops, ZIP export, Vercel/Netlify deploy |

---

## 2. Environment Variables (`D:\omnitrix\.env`)

See `D:\omnitrix\.env.example` and `D:\omnitrix\codepartner\.env.example` for all placeholders:

- **Google OAuth Setup:**
  1. Create an OAuth 2.0 Web Application credential in Google Cloud Console.
  2. Set Authorized Redirect URI to `http://localhost:3000/api/v1/auth/google/callback` (and your production HTTPS domain callback).
  3. Set `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` in `.env`.
- **GitHub OAuth Setup (optional; PAT connect also works in UI):**
  1. Register a GitHub OAuth App with callback `http://localhost:3000/api/v1/auth/github/callback`.
  2. Set `GITHUB_OAUTH_CLIENT_ID` and `GITHUB_OAUTH_CLIENT_SECRET` in `.env`.
- **AI Providers (Platform-Managed + Optional User BYOK):**
  - `GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `OLLAMA_BASE_URL`
- **Optional Isolated OpenCode Server (`opencode serve`):**
  - `OPENCODE_SERVER_URL`, `OPENCODE_SERVER_USERNAME`, `OPENCODE_SERVER_PASSWORD`

---

## 3. Startup & Verification Commands

```powershell
# 1. Install frontend dependencies
npm install

# 2. Start OMNITRIX (auto-launches DANER :8741, Call Receiver :8742, CODEPARTNER :8743 on demand)
npm run dev

# 3. Run automated verification suites
npx tsc --noEmit
npm test
D:\omnitrix\.venv311\Scripts\python.exe -m pytest codepartner/tests/test_codepartner.py call_receiver/tests/test_call_receiver.py daner/tests/test_daner.py -v
npm run build
```

---

## 4. Cloud Container / Sandbox Requirements for Multi-User Production

- Development mode runs each project command inside `data/codepartner_workspaces/<user_id>/<project_id>/` with path-jail checks, command safety policy, and sanitized environment variables (host API keys stripped).
- For untrusted multi-tenant production hosting, enable `CODEPARTNER_DOCKER_SANDBOX=true` with a hardened container/microVM runner (gVisor / Kata / Firecracker) using dedicated unprivileged sandbox networks — never mount `/var/run/docker.sock` inside user containers.
