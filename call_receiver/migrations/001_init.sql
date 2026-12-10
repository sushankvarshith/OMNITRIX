-- OMNITRIX AI Call Receiver Schema (SQLite WAL local dev & PostgreSQL compatible)
-- Every tenant-owned record carries user_id and enforces strict ownership filtering.

CREATE TABLE IF NOT EXISTS agent_settings (
    user_id TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 0,
    activation_mode TEXT NOT NULL DEFAULT 'manual',
    owner_name TEXT NOT NULL DEFAULT 'Owner',
    greeting TEXT NOT NULL DEFAULT 'Hello, I''m the owner''s AI assistant. They''re unavailable right now. How can I help?',
    persona TEXT NOT NULL DEFAULT 'assistant',
    custom_instructions TEXT NOT NULL DEFAULT '',
    primary_language TEXT NOT NULL DEFAULT 'en',
    auto_detect_language INTEGER NOT NULL DEFAULT 1,
    voice_id TEXT NOT NULL DEFAULT 'male-calm',
    schedule_timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    schedule_start TEXT NOT NULL DEFAULT '09:00',
    schedule_end TEXT NOT NULL DEFAULT '21:00',
    recording_consent_required INTEGER NOT NULL DEFAULT 1,
    allow_recording INTEGER NOT NULL DEFAULT 0,
    allow_transcript INTEGER NOT NULL DEFAULT 1,
    allow_transfer INTEGER NOT NULL DEFAULT 0,
    transfer_number TEXT NOT NULL DEFAULT '',
    retention_days INTEGER NOT NULL DEFAULT 30,
    notify_in_app INTEGER NOT NULL DEFAULT 1,
    notify_webhook INTEGER NOT NULL DEFAULT 0,
    notify_webhook_url TEXT NOT NULL DEFAULT '',
    auto_summary INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS telephony_routes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    provider TEXT NOT NULL DEFAULT 'plivo',
    phone_number TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL DEFAULT 'Primary Line',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_telephony_routes_user ON telephony_routes(user_id);

CREATE TABLE IF NOT EXISTS calls (
    call_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    provider_call_id TEXT,
    is_test INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL,
    outcome TEXT NOT NULL DEFAULT 'in_progress',
    caller_number TEXT NOT NULL DEFAULT 'unknown',
    caller_name TEXT,
    identity_verified INTEGER NOT NULL DEFAULT 0,
    organization TEXT,
    relationship TEXT,
    language TEXT NOT NULL DEFAULT 'en',
    category TEXT NOT NULL DEFAULT 'general',
    priority TEXT NOT NULL DEFAULT 'medium',
    urgency_reason TEXT,
    consent_status TEXT NOT NULL DEFAULT 'pending',
    recording_ref TEXT,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    duration_seconds INTEGER NOT NULL DEFAULT 0,
    disconnect_reason TEXT,
    finalized INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_calls_provider_call ON calls(provider, provider_call_id) WHERE provider_call_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_calls_user_started ON calls(user_id, started_at DESC);

CREATE TABLE IF NOT EXISTS call_turns (
    turn_id TEXT PRIMARY KEY,
    call_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    speaker TEXT NOT NULL,
    text TEXT NOT NULL,
    delivered INTEGER NOT NULL DEFAULT 1,
    interrupted INTEGER NOT NULL DEFAULT 0,
    language TEXT NOT NULL DEFAULT 'en',
    timestamp TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_call_turns_call ON call_turns(call_id, seq);

CREATE TABLE IF NOT EXISTS reports (
    call_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'report_pending',
    report_json TEXT NOT NULL,
    owner_corrections_json TEXT,
    report_version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reports_user ON reports(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS contacts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    phone_number TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    relationship TEXT NOT NULL DEFAULT 'unknown',
    trust_level TEXT NOT NULL DEFAULT 'standard',
    preferred_language TEXT NOT NULL DEFAULT 'en',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    UNIQUE(user_id, phone_number)
);
CREATE INDEX IF NOT EXISTS idx_contacts_user ON contacts(user_id);

CREATE TABLE IF NOT EXISTS knowledge_items (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'faq',
    shareable INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_knowledge_user ON knowledge_items(user_id);

CREATE TABLE IF NOT EXISTS call_rules (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    condition_type TEXT NOT NULL,
    condition_value TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL DEFAULT 'answer',
    priority_override TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_call_rules_user ON call_rules(user_id);

CREATE TABLE IF NOT EXISTS notification_events (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    call_id TEXT NOT NULL,
    priority TEXT NOT NULL,
    channel TEXT NOT NULL,
    delivery_status TEXT NOT NULL,
    message TEXT NOT NULL,
    dedup_key TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notification_events(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS consent_audit_records (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    call_id TEXT,
    event_type TEXT NOT NULL,
    detail TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_user ON consent_audit_records(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS report_jobs (
    job_id TEXT PRIMARY KEY,
    call_id TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
);
