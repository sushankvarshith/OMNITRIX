-- OMNITRIX AI Call Receiver — Migration 002: Centralized Multi-Tenant SaaS Support
-- Adds per-user quotas, granular usage/cost ledger, encrypted optional BYOK store,
-- and automated onboarding / KYC / telephony provisioning workflows.

CREATE TABLE IF NOT EXISTS user_quotas (
    user_id TEXT PRIMARY KEY,
    plan_tier TEXT NOT NULL DEFAULT 'starter',
    monthly_call_minutes_limit INTEGER NOT NULL DEFAULT 60,
    daily_calls_limit INTEGER NOT NULL DEFAULT 25,
    max_concurrent_calls INTEGER NOT NULL DEFAULT 2,
    monthly_spend_limit_usd REAL NOT NULL DEFAULT 5.0,
    rate_limit_rpm INTEGER NOT NULL DEFAULT 60,
    billing_authorized INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS usage_ledger (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    call_id TEXT NOT NULL,
    call_seconds INTEGER NOT NULL DEFAULT 0,
    stt_seconds REAL NOT NULL DEFAULT 0.0,
    tts_chars INTEGER NOT NULL DEFAULT 0,
    llm_tokens_in INTEGER NOT NULL DEFAULT 0,
    llm_tokens_out INTEGER NOT NULL DEFAULT 0,
    number_rental_usd REAL NOT NULL DEFAULT 0.0,
    estimated_cost_usd REAL NOT NULL DEFAULT 0.0,
    cost_source TEXT NOT NULL DEFAULT 'estimated_rate_card',
    month_key TEXT NOT NULL,
    day_key TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usage_user_month ON usage_ledger(user_id, month_key);
CREATE INDEX IF NOT EXISTS idx_usage_user_day ON usage_ledger(user_id, day_key);

CREATE TABLE IF NOT EXISTS user_api_keys (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    encrypted_key TEXT NOT NULL,
    key_hint TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL,
    UNIQUE(user_id, provider)
);
CREATE INDEX IF NOT EXISTS idx_user_api_keys_user ON user_api_keys(user_id);

CREATE TABLE IF NOT EXISTS tenant_provisioning (
    user_id TEXT PRIMARY KEY,
    connection_mode TEXT NOT NULL DEFAULT 'browser_voice',
    selected_provider TEXT NOT NULL DEFAULT 'plivo',
    subaccount_id TEXT NOT NULL DEFAULT '',
    subaccount_status TEXT NOT NULL DEFAULT 'not_started',
    mobile_number TEXT NOT NULL DEFAULT '',
    mobile_verified INTEGER NOT NULL DEFAULT 0,
    verification_code_hash TEXT NOT NULL DEFAULT '',
    verification_expires_at TEXT NOT NULL DEFAULT '',
    verification_attempts INTEGER NOT NULL DEFAULT 0,
    kyc_status TEXT NOT NULL DEFAULT 'not_submitted',
    kyc_entity_type TEXT NOT NULL DEFAULT 'individual',
    kyc_country TEXT NOT NULL DEFAULT 'IN',
    kyc_reference TEXT NOT NULL DEFAULT '',
    provisioning_status TEXT NOT NULL DEFAULT 'unprovisioned',
    provisioned_number TEXT NOT NULL DEFAULT '',
    forwarding_carrier TEXT NOT NULL DEFAULT '',
    forwarding_verified INTEGER NOT NULL DEFAULT 0,
    last_error TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
);

