export type CallOrbState =
  | 'OFFLINE'
  | 'READY'
  | 'RINGING'
  | 'LISTENING'
  | 'THINKING'
  | 'SPEAKING'
  | 'REPORTING'
  | 'COMPLETED'
  | 'ERROR';

export interface CallReceiverReadiness {
  telephony_provider: string;
  telephony_connected: boolean;
  plivo_configured: boolean;
  exotel_configured: boolean;
  exotel_phone_number?: string;
  stt_provider: string;
  stt_configured: boolean;
  tts_provider: string;
  tts_configured: boolean;
  smallest_configured: boolean;
  llm_provider: string;
  llm_configured: boolean;
  public_https: boolean;
  public_base_url: string;
  outbound_caller_enabled: boolean;
  test_mode_available: boolean;
  live_telephony_ready: boolean;
  supported_languages: string[];
  blockers: string[];
  saas_central_managed?: boolean;
  sms_verification_configured?: boolean;
  billing_gate_required?: boolean;
  byok_supported?: boolean;
}

export interface CallQuota {
  user_id: string;
  plan_tier: 'starter' | 'pro' | 'enterprise';
  monthly_call_minutes_limit: number;
  daily_calls_limit: number;
  max_concurrent_calls: number;
  monthly_spend_limit_usd: number;
  rate_limit_rpm: number;
  billing_authorized: boolean;
  updated_at: string;
}

export interface UsageSummary {
  month_key: string;
  day_key: string;
  today_calls: number;
  month_call_seconds: number;
  month_minutes: number;
  month_stt_seconds: number;
  month_tts_chars: number;
  month_llm_tokens_in: number;
  month_llm_tokens_out: number;
  month_number_rental_usd: number;
  month_estimated_cost_usd: number;
}

export interface TenantUsageOverview {
  quota: CallQuota;
  usage: UsageSummary;
  active_concurrent: number;
  remaining_minutes: number;
  remaining_daily_calls: number;
  remaining_spend_usd: number;
}

export interface TenantProvisioningRecord {
  user_id: string;
  connection_mode: 'browser_voice' | 'simulation' | 'virtual_number' | 'forwarding';
  selected_provider: 'plivo' | 'exotel';
  subaccount_id: string;
  subaccount_status: string;
  mobile_number: string;
  mobile_verified: boolean;
  verification_attempts: number;
  kyc_status: 'unverified' | 'pending_review' | 'approved' | 'rejected';
  kyc_entity_type: string;
  kyc_country: string;
  kyc_reference: string;
  provisioning_status: string;
  provisioned_number: string;
  forwarding_carrier: string;
  forwarding_verified: boolean;
  country_code?: string;
  forwarding_mode?: 'unconditional' | 'busy' | 'unanswered' | 'unreachable';
  verification_mode?: 'none' | 'pending' | 'dev_local' | 'sms_otp';
  trial_caller_verified?: boolean;
  last_error: string;
  updated_at: string;
}

export interface TenantProvisioningState {
  provisioning: TenantProvisioningRecord;
  quota: CallQuota;
  routes: TelephonyRoute[];
  provider_ready: boolean;
  provider_credential_source: string;
  public_https: boolean;
  operating_mode?: 'development_trial' | 'production';
  assigned_forwarding_number?: string;
  live_telephony_eligible: boolean;
  next_blocker: string | null;
  shared_number_supported: boolean;
}

export interface ByokKeyMeta {
  id: string;
  provider: string;
  key_hint: string;
  enabled: boolean;
  updated_at: string;
}

export interface CallReceiverSettings {
  user_id: string;
  enabled: boolean;
  activation_mode: string;
  owner_name: string;
  greeting: string;
  persona: string;
  custom_instructions: string;
  primary_language: string;
  auto_detect_language: boolean;
  voice_id: string;
  schedule_timezone: string;
  schedule_start: string;
  schedule_end: string;
  recording_consent_required: boolean;
  allow_recording: boolean;
  allow_transcript: boolean;
  allow_transfer: boolean;
  transfer_number: string;
  retention_days: number;
  notify_in_app: boolean;
  notify_webhook: boolean;
  notify_webhook_url: string;
  auto_summary: boolean;
  conversation_tone?: 'calm_professional' | 'warm_friendly' | 'concise_executive';
  owner_available?: boolean;
  urgent_handling?: 'notify_immediately' | 'transfer_if_allowed' | 'standard';
  spam_handling?: 'screen_and_log' | 'polite_decline' | 'block_silently';
  business_personal_mode?: 'balanced' | 'business_first' | 'personal_friendly';
  callback_preference?: 'ask_preferred_time' | 'always_promise_callback' | 'no_callback_promise';
  summary_detail_level?: 'concise' | 'detailed';
  updated_at: string;
}

export interface CallAnalytics {
  total_calls: number;
  handled: number;
  urgent: number;
  spam_filtered: number;
  avg_duration_seconds: number;
  by_category: Record<string, number>;
  by_language: Record<string, number>;
}

export interface CallRecord {
  call_id: string;
  user_id: string;
  provider: string;
  provider_call_id?: string | null;
  is_test: boolean;
  state: CallOrbState;
  outcome: string;
  caller_number: string;
  caller_name?: string | null;
  identity_verified: boolean;
  organization?: string | null;
  relationship?: string | null;
  language: string;
  category: string;
  priority: string;
  urgency_reason?: string | null;
  consent_status: string;
  started_at: string;
  ended_at?: string | null;
  duration_seconds: number;
  disconnect_reason?: string | null;
  finalized: boolean;
  report_status?: string;
  quick_summary?: string;
  call_source?: 'simulated' | 'direct_trial' | 'forwarded_live';
  forwarded_from?: string;
  callback_requested?: boolean;
}

export interface CallTurn {
  turn_id: string;
  call_id: string;
  seq: number;
  speaker: 'caller' | 'ai';
  text: string;
  delivered: boolean;
  interrupted: boolean;
  language: string;
  timestamp: string;
}

export interface CallReportData {
  call_id: string;
  user_id: string;
  provider_call_id?: string | null;
  is_test: boolean;
  started_at: string;
  ended_at?: string | null;
  duration_seconds: number;
  caller_number: string;
  caller_name?: string | null;
  identity_verified: boolean;
  organization?: string | null;
  relationship?: string | null;
  language: string;
  intents: string[];
  category: string;
  priority: string;
  urgency_reason?: string | null;
  quick_summary: string;
  detailed_summary: string;
  key_details: string[];
  action_items: { description: string; due_at?: string | null; evidence_turn_ids: string[] }[];
  callback_requested: boolean;
  callback_time?: string | null;
  transcript: CallTurn[];
  recording_ref?: string | null;
  consent_status: string;
  status: string;
  confidence_notes: string;
  created_at: string;
  report_version: number;
}

export interface CallReportEnvelope {
  call_id: string;
  user_id: string;
  status: string;
  report: CallReportData;
  owner_corrections: { corrected_at: string; fields: Record<string, unknown> }[];
  report_version: number;
  created_at: string;
  updated_at: string;
}

export interface CallStatusSnapshot {
  user_id: string;
  agent_state: CallOrbState;
  settings: CallReceiverSettings;
  readiness: CallReceiverReadiness;
  active_call: CallRecord | null;
  sequence: number;
  analytics?: CallAnalytics;
  routes?: TelephonyRoute[];
  usage?: TenantUsageOverview;
  provisioning?: TenantProvisioningState;
  missed_events: CallUiEvent[];
}

export interface CallUiEvent {
  type: string;
  session_id: string;
  sequence: number;
  timestamp: string;
  data: Record<string, any>;
}

export interface KnowledgeItem {
  id: string;
  title: string;
  content: string;
  category: string;
  shareable: boolean;
  updated_at: string;
}

export interface CallRule {
  id: string;
  name: string;
  condition_type: string;
  condition_value: string;
  action: string;
  priority_override: string;
  enabled: boolean;
}

export interface CallerContact {
  id: string;
  phone_number: string;
  name: string;
  relationship: string;
  trust_level: 'trusted' | 'standard' | 'blocked';
  preferred_language: string;
  notes: string;
}

export interface TelephonyRoute {
  id: string;
  provider: string;
  phone_number: string;
  label: string;
  active: boolean;
}

export interface NotificationItem {
  id: string;
  call_id: string;
  priority: string;
  channel: string;
  delivery_status: string;
  message: string;
  created_at: string;
}

async function crRequest<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(`/api/call-receiver${path}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed: any = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { detail: text };
  }
  if (!res.ok) {
    const msg =
      parsed?.detail ||
      parsed?.error?.message ||
      parsed?.error ||
      `Call Receiver API failed (${res.status})`;
    throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }
  return parsed as T;
}

export const callReceiverApi = {
  ensureRunning: () => crRequest<{ status: string }>('/ensure-running', 'POST', {}),
  getStatus: (afterSeq = 0) => crRequest<CallStatusSnapshot>(`/status?after_seq=${afterSeq}`),
  updateSettings: (patch: Partial<CallReceiverSettings>) =>
    crRequest<{ settings: CallReceiverSettings; snapshot: CallStatusSnapshot }>('/settings', 'PATCH', patch),
  activate: () => crRequest<CallStatusSnapshot>('/activate', 'POST', {}),
  deactivate: () => crRequest<CallStatusSnapshot>('/deactivate', 'POST', {}),

  listCalls: (params?: { search?: string; priority?: string; category?: string; outcome?: string; call_source?: string; include_test?: boolean }) => {
    const q = new URLSearchParams();
    if (params?.search) q.set('search', params.search);
    if (params?.priority) q.set('priority', params.priority);
    if (params?.category) q.set('category', params.category);
    if (params?.outcome) q.set('outcome', params.outcome);
    if (params?.call_source) q.set('call_source', params.call_source);
    if (params?.include_test !== undefined) q.set('include_test', String(params.include_test));
    const qs = q.toString();
    return crRequest<{ items: CallRecord[]; total: number }>(`/calls${qs ? `?${qs}` : ''}`);
  },
  getCallDetail: (callId: string) =>
    crRequest<{ call: CallRecord; turns: CallTurn[]; report: CallReportEnvelope | null }>(`/calls/${encodeURIComponent(callId)}`),
  correctReport: (callId: string, fields: Record<string, any>) =>
    crRequest<CallReportEnvelope>(`/calls/${encodeURIComponent(callId)}/report`, 'PATCH', fields),
  deleteCall: (callId: string) => crRequest<{ deleted: boolean }>(`/calls/${encodeURIComponent(callId)}`, 'DELETE'),
  purgeExpired: () => crRequest<{ purged: number }>('/privacy/purge', 'POST', {}),

  listRoutes: () => crRequest<{ items: TelephonyRoute[] }>('/routes'),
  addRoute: (data: { phone_number: string; provider: string; label: string }) =>
    crRequest<TelephonyRoute>('/routes', 'POST', data),
  deleteRoute: (id: string) => crRequest<{ deleted: boolean }>(`/routes/${encodeURIComponent(id)}`, 'DELETE'),

  // SaaS Onboarding, Quotas, Provisioning & Optional BYOK
  getOnboardingState: () => crRequest<TenantProvisioningState>('/onboarding/state'),
  setConnectionMode: (connection_mode: string, selected_provider?: string) =>
    crRequest<TenantProvisioningState>('/onboarding/connection-mode', 'POST', {
      connection_mode,
      selected_provider: selected_provider || null,
    }),
  startMobileVerification: (mobile_number: string, country_code = '+91', use_dev_mode = false) =>
    crRequest<{
      sent: boolean;
      status: string;
      channel: string;
      verification_mode?: string;
      mobile_number: string;
      message: string;
      dev_otp_preview?: string;
      provisioning: TenantProvisioningRecord;
    }>('/onboarding/mobile/start', 'POST', { mobile_number, country_code, use_dev_mode }),
  confirmMobileVerification: (code: string) =>
    crRequest<{ verified: boolean; assigned_forwarding_number?: string; state: TenantProvisioningState }>('/onboarding/mobile/verify', 'POST', { code }),
  disconnectMobile: () =>
    crRequest<{ disconnected: boolean; deactivation_reminder: string; state: TenantProvisioningState }>('/onboarding/mobile/disconnect', 'POST', {}),
  submitKyc: (data: {
    entity_type: 'individual' | 'business';
    country: string;
    full_name: string;
    document_reference: string;
    accepted_telecom_terms: boolean;
  }) => crRequest<{ kyc_status: string; kyc_reference: string; state: TenantProvisioningState }>('/onboarding/kyc', 'POST', data),
  configureForwarding: (data: {
    carrier: string;
    forwarding_mode: string;
    forwarding_verified?: boolean;
    trial_caller_verified?: boolean;
  }) =>
    crRequest<{
      ready: boolean;
      status: string;
      carrier: string;
      carrier_label: string;
      forwarding_mode: string;
      assigned_number: string;
      target_for_carrier?: string;
      message: string;
      dial_codes: Record<string, string>;
      selected_activate_code?: string;
      selected_deactivate_code?: string;
      phone_settings_steps?: string[];
      carrier_note?: string;
      state: TenantProvisioningState;
    }>('/onboarding/forwarding', 'POST', data),
  testForwardingConnection: () =>
    crRequest<{
      checks: Record<string, any>;
      ready_for_direct_trial_calls: boolean;
      ready_for_forwarded_calls: boolean;
      distinction_notice: string;
    }>('/onboarding/forwarding/test', 'POST', {}),
  provisionNumber: (data?: { provider?: string; country_iso?: string; number_pattern?: string }) =>
    crRequest<{
      ok: boolean;
      status: string;
      message: string;
      provisioned_number?: string;
      subaccount_id?: string;
      state: TenantProvisioningState;
    }>('/onboarding/provision', 'POST', data || {}),
  getUsage: () => crRequest<TenantUsageOverview>('/usage'),
  updateQuota: (patch: Partial<CallQuota>) => crRequest<TenantUsageOverview>('/quota', 'PATCH', patch),
  listByok: () => crRequest<{ items: ByokKeyMeta[] }>('/byok'),
  upsertByok: (provider: string, secret_key: string) =>
    crRequest<ByokKeyMeta>('/byok', 'POST', { provider, secret_key }),
  deleteByok: (provider: string) =>
    crRequest<{ deleted: boolean }>(`/byok/${encodeURIComponent(provider)}`, 'DELETE'),

  listKnowledge: () => crRequest<{ items: KnowledgeItem[] }>('/knowledge'),
  addKnowledge: (data: { title: string; content: string; category: string; shareable: boolean }) =>
    crRequest<KnowledgeItem>('/knowledge', 'POST', data),
  deleteKnowledge: (id: string) => crRequest<{ deleted: boolean }>(`/knowledge/${encodeURIComponent(id)}`, 'DELETE'),

  listRules: () => crRequest<{ items: CallRule[] }>('/rules'),
  addRule: (data: { name: string; condition_type: string; condition_value: string; action: string; priority_override?: string }) =>
    crRequest<CallRule>('/rules', 'POST', data),
  deleteRule: (id: string) => crRequest<{ deleted: boolean }>(`/rules/${encodeURIComponent(id)}`, 'DELETE'),

  listContacts: () => crRequest<{ items: CallerContact[] }>('/contacts'),
  upsertContact: (data: Omit<CallerContact, 'id'>) => crRequest<CallerContact>('/contacts', 'POST', data),
  deleteContact: (id: string) => crRequest<{ deleted: boolean }>(`/contacts/${encodeURIComponent(id)}`, 'DELETE'),

  listNotifications: () => crRequest<{ items: NotificationItem[] }>('/notifications'),
  getAnalytics: () => crRequest<CallAnalytics>('/analytics'),

  // Test mode session
  startTestSession: async (callerNumber = '+910000000000', callerName?: string, language?: 'en') => {
    const body = { caller_number: callerNumber, caller_name: callerName || null };
    if (!language) {
      return crRequest<{ call: CallRecord; opening_turn: CallTurn; is_test: boolean }>('/test/session', 'POST', body);
    }
    try {
      return await crRequest<{ call: CallRecord; opening_turn: CallTurn; is_test: boolean }>('/test/session', 'POST', { ...body, language });
    } catch (error) {
      // Keep the test flow usable with a Call Receiver process that has not yet loaded
      // the optional session-language field. Newer backend versions honor English.
      if (error instanceof Error && error.message.includes('Extra inputs are not permitted') && error.message.includes('"language"')) {
        return crRequest<{ call: CallRecord; opening_turn: CallTurn; is_test: boolean }>('/test/session', 'POST', body);
      }
      throw error;
    }
  },
  submitTestTurn: (callId: string, text: string, isPartial = false) =>
    crRequest<{ caller_turn?: CallTurn; ai_turn?: CallTurn; nlu?: any; policy_blocked?: string | null; closed?: boolean }>(
      `/test/session/${encodeURIComponent(callId)}/turn`,
      'POST',
      { text, is_partial: isPartial }
    ),
  interruptTestSession: (callId: string) =>
    crRequest<{ interrupted: boolean }>(`/test/session/${encodeURIComponent(callId)}/interrupt`, 'POST', {}),
  pushTestAudioLevel: (callId: string, inbound: number, outbound: number) =>
    crRequest(`/test/session/${encodeURIComponent(callId)}/audio`, 'POST', { inbound, outbound }),
  endTestSession: (callId: string, partial = false) =>
    crRequest<{ call: CallRecord; report: CallReportEnvelope | null }>(`/test/session/${encodeURIComponent(callId)}/end?partial=${partial}`, 'POST', {}),
};

export function connectCallReceiverEvents(
  getAfterSeq: () => number,
  onEvent: (ev: CallUiEvent) => void,
  onConnectionChange?: (connected: boolean) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  let ws: WebSocket | null = null;
  let closed = false;
  let reconnectTimer: number | null = null;
  let pingTimer: number | null = null;

  const connect = () => {
    if (closed) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/api/call-receiver/events?after_seq=${getAfterSeq()}`;
    try {
      ws = new WebSocket(url);
    } catch {
      onConnectionChange?.(false);
      reconnectTimer = window.setTimeout(connect, 2500);
      return;
    }

    ws.onopen = () => {
      onConnectionChange?.(true);
      pingTimer = window.setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send('ping');
          } catch {
            // ignore
          }
        }
      }, 15000);
    };

    ws.onmessage = (msg) => {
      if (msg.data === 'pong') return;
      try {
        const ev = JSON.parse(msg.data) as CallUiEvent;
        onEvent(ev);
      } catch {
        // ignore non-JSON frame
      }
    };

    ws.onclose = () => {
      onConnectionChange?.(false);
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
      if (!closed) {
        reconnectTimer = window.setTimeout(connect, 2500);
      }
    };

    ws.onerror = () => {
      try {
        ws?.close();
      } catch {
        // ignore
      }
    };
  };

  connect();
  return () => {
    closed = true;
    if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    if (pingTimer !== null) window.clearInterval(pingTimer);
    try {
      ws?.close();
    } catch {
      // ignore
    }
  };
}
