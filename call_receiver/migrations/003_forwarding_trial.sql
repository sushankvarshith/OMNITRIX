-- OMNITRIX AI Call Receiver — Migration 003: Personal Mobile Forwarding, Trial Routing & Rich Personalization

ALTER TABLE agent_settings ADD COLUMN conversation_tone TEXT NOT NULL DEFAULT 'calm_professional';
ALTER TABLE agent_settings ADD COLUMN owner_available INTEGER NOT NULL DEFAULT 0;
ALTER TABLE agent_settings ADD COLUMN urgent_handling TEXT NOT NULL DEFAULT 'notify_immediately';
ALTER TABLE agent_settings ADD COLUMN spam_handling TEXT NOT NULL DEFAULT 'screen_and_log';
ALTER TABLE agent_settings ADD COLUMN business_personal_mode TEXT NOT NULL DEFAULT 'balanced';
ALTER TABLE agent_settings ADD COLUMN callback_preference TEXT NOT NULL DEFAULT 'ask_preferred_time';
ALTER TABLE agent_settings ADD COLUMN summary_detail_level TEXT NOT NULL DEFAULT 'detailed';

ALTER TABLE tenant_provisioning ADD COLUMN country_code TEXT NOT NULL DEFAULT '+91';
ALTER TABLE tenant_provisioning ADD COLUMN forwarding_mode TEXT NOT NULL DEFAULT 'unanswered';
ALTER TABLE tenant_provisioning ADD COLUMN verification_mode TEXT NOT NULL DEFAULT 'none';
ALTER TABLE tenant_provisioning ADD COLUMN trial_caller_verified INTEGER NOT NULL DEFAULT 0;

ALTER TABLE calls ADD COLUMN call_source TEXT NOT NULL DEFAULT 'simulated';
ALTER TABLE calls ADD COLUMN forwarded_from TEXT NOT NULL DEFAULT '';
