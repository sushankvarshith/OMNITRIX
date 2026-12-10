# OMNITRIX AI Call Receiver — Multi-Tenant SaaS Setup & Operations Guide

> **Zero-Setup End-User Architecture:** Registered OMNITRIX users never install Python/Node or obtain API keys. All LLM, STT/TTS, and telephony credentials are centrally managed on the server (`D:\omnitrix\.env` or `call_receiver\.env`). Optional BYOK keys remain purely opt-in and encrypted server-side.

---

## 1. Accounts & API Keys to Create

| Provider / Service | Why Needed | Credentials Obtained | Mandatory / Optional |
|---|---|---|---|
| **Google AI Studio** (`aistudio.google.com`) | Primary NLU & call report summarization LLM | `GEMINI_API_KEY` | **Mandatory** for AI intelligence (deterministic NLU works as offline fallback) |
| **Deepgram** (`console.deepgram.com`) | Streaming STT (`nova-2`) & low-latency male TTS (`aura-orion-en`) for real phone calls | `DEEPGRAM_API_KEY` | **Mandatory for live phone calls** · Optional for Browser Voice Mode |
| **Plivo** (`console.plivo.com`) | Primary multi-tenant telephony provider (Subaccounts, DID search/rental, SIP/XML audio WebSockets, SMS OTP) | `PLIVO_AUTH_ID`, `PLIVO_AUTH_TOKEN`, `PLIVO_SMS_FROM` | **Mandatory for automated live phone provisioning** · Optional for Browser Voice Mode |
| **Smallest.ai** (`smallest.ai`) | Native Telugu (`te`) & Hindi (`hi`) Indian speech recognition (`Pulse`) & synthesis (`Lightning v3.1`) | `SMALLEST_API_KEY` | **Optional** (enabled for native Telugu & Hindi carrier speech; English/Hindi also supported via Deepgram) |
| **OpenAI / Groq** | Automatic LLM failover if Gemini hits rate limits | `OPENAI_API_KEY` / `GROQ_API_KEY` | **Optional** |
| **Exotel** (`my.exotel.com`) | Alternative Indian telephony carrier adapter (requires manual ExoPhone/App Bazar allocation) | `EXOTEL_SID`, `EXOTEL_API_KEY`, `EXOTEL_API_TOKEN` | **Optional** (only if using Exotel instead of Plivo) |

---

## 2. Where to Configure Credentials

1. Copy `.env.example` in the repository root (`D:\omnitrix\.env.example`) to `D:\omnitrix\.env` (or `call_receiver\.env` for microservice-only overrides).
2. Generate strong random 32-byte secrets for internal proxy signing & BYOK encryption:
   - `CALL_RECEIVER_INTERNAL_SECRET`
   - `CALL_RECEIVER_SECRET_KEY`
3. Set `CALL_RECEIVER_PUBLIC_URL` to your **public HTTPS URL** (for local live-webhook testing, point a tunnel like Cloudflare Tunnel or ngrok `https://...` to `http://localhost:3000`).
4. **Security rule:** Never place keys in `src/` or commit `.env`. Express authenticates users via `omni_session` HTTP-only cookies and forwards `X-Omnitrix-User-Id` + `X-Omnitrix-Internal-Secret` to FastAPI (`127.0.0.1:8742`).

---

## 3. Exact Startup Commands

### Development (Single Terminal)
```powershell
npm install
.\.venv311\Scripts\pip.exe install -r call_receiver\requirements.txt
npm run dev
```
- Express + Vite listens on `http://localhost:3000`.
- Opening **AI Call Receiver** calls `POST /api/call-receiver/ensure-running`, which spawns `uvicorn call_receiver.main:app --host 127.0.0.1 --port 8742` automatically.

### Production / Split Services
```powershell
# Terminal 1: Python Voice Microservice
.\.venv311\Scripts\uvicorn.exe call_receiver.main:app --host 127.0.0.1 --port 8742

# Terminal 2: Production Frontend Build + Express Gateway
npm run build
$env:NODE_ENV="production"
$env:TRUST_PROXY="true"
npm start
```

### Docker Deployment
```bash
docker build -f Dockerfile.call_receiver -t omnitrix-call-receiver .
docker run -d -p 8742:8742 --env-file .env omnitrix-call-receiver
```

---

## 4. Webhook URLs & Telephony Setup

When configuring Plivo (or via automated `POST /onboarding/provision` once billing & KYC are approved), bind:
- **Answer / Inbound Webhook (`POST`)**:
  `https://<YOUR_PUBLIC_DOMAIN>/api/call-receiver/telephony/inbound?provider=plivo`
- **Hangup / Status Events Webhook (`POST`)**:
  `https://<YOUR_PUBLIC_DOMAIN>/api/call-receiver/telephony/events?provider=plivo`
- **Bidirectional Media Stream WebSocket (`WSS`)** *(returned automatically in `<Stream>` XML)*:
  `wss://<YOUR_PUBLIC_DOMAIN>/api/call-receiver/telephony/media/plivo?call_id=<ID>&token=<STREAM_TOKEN>`

*(For Exotel, change `?provider=plivo` to `?provider=exotel` and bind your Exotel Voicebot/Stream endpoint.)*

---

## 5. How to Test Each Mode

### A. Browser Voice Mode & Simulation Sandbox (Zero External Keys Required)
1. Register or sign in at `http://localhost:3000/register`.
2. Open **Call Receiver** in the left navigation.
3. Click **Activate agent** in **Overview** (connection mode defaults to **Browser Voice**).
4. Open **Test Agent** → click **Start Browser Test Call**.
5. Speak (after clicking **Enable Browser Test Mic**) or type caller turns (e.g., *"Hi, this is Rahul from AIML. Meeting moved to Friday at 2 PM in Lab 3."*).
6. Click **Interrupt (Barge-In)** mid-speech to test cancellation, then **End & Report** to inspect the grounded **Call Intelligence Report** in **Call Logs** and updated metering in **Setup & Quotas**.

### B. Live Telephone Call Mode (After Adding Plivo + Deepgram + HTTPS URL)
1. Ensure `PLIVO_AUTH_ID`, `PLIVO_AUTH_TOKEN`, `DEEPGRAM_API_KEY`, and `CALL_RECEIVER_PUBLIC_URL=https://...` are set in `.env`.
2. Open **Call Receiver → Setup & Quotas**, pick **Dedicated Virtual DID** (or **Carrier Forwarding**).
3. Complete **1. Verify Owner Mobile (OTP)** (`CALL_RECEIVER_SMS_WEBHOOK_URL` or `PLIVO_SMS_FROM` sends the SMS; for isolated dev without an SMS gateway, temporarily set `CALL_RECEIVER_ALLOW_DEV_OTP=true`).
4. Complete **2. Telecom KYC Attestation**.
5. Check **Authorize metered carrier number rental charges** (billing gate prevents surprise charges).
6. Click **Provision Line** to create a tenant Plivo subaccount, bind the OMNITRIX Answer/Hangup webhooks, purchase the DID, and register the unambiguous route.
7. *(Optional Carrier Forwarding)* Select your mobile carrier (Jio, Airtel, Vi, AT&T, T-Mobile, Verizon) → **Get Forwarding Codes** → dial the conditional forward USSD code (`*403*`, `**61*`, etc.) from your verified handset.
8. Call the provisioned DID from any phone and watch the 3D Orb, live transcript, interrupt handling, and post-call report update over `WS: Live`.

### C. Multi-User & Tenant Isolation Verification
1. Open an incognito window alongside your main browser (`http://localhost:3000/register`) and register a second account.
2. Activate Call Receiver and run a test call on Account A, verify Account A's **Setup & Quotas** increments (`1 / 25 calls`, STT/TTS/LLM totals) and **Call Logs** displays the call.
3. Confirm Account B shows `0 / 25 calls` and `No calls recorded yet.`, cannot view Account A's calls, and cannot claim a DID already routed to Account A (`409` conflict / unambiguous route enforcement).

---

## 6. Database Migrations
- SQLite WAL (`data/call_receiver.sqlite`) automatically applies `call_receiver/migrations/*.sql` (`001_init.sql`, `002_multitenant_saas.sql`) on startup.
- For production multi-instance deployments, provision PostgreSQL, apply `001_init.sql` + `002_multitenant_saas.sql`, and set `CALL_RECEIVER_DATABASE_URL`.
