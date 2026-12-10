export type OsRoute =
  | '/'
  | '/dashboard'
  | '/daner'
  | '/delegator'
  | '/chat'
  | '/studio'
  | '/explore'
  | '/agents/research'
  | '/agents/tutor'
  | '/agents/observer'
  | '/agents/call-receiver'
  | '/agents/codepartner'
  | '/my-agents'
  | '/runtime'
  | '/devices'
  | '/packages'
  | '/tasks'
  | '/integrations'
  | '/knowledge'
  | '/analytics'
  | '/settings'
  | '/login'
  | '/register'
  | '/reset-password';

export type ExecutionMode = 'cloud' | 'local' | 'hybrid';

export type AgentLifecycleStatus =
  | 'Draft'
  | 'Tested'
  | 'Cloud Activated'
  | 'Packaged'
  | 'Installed'
  | 'Running'
  | 'Paused'
  | 'Archived'
  | 'Failed';

export type AgentSymbolId =
  | 'orbital-research'
  | 'neural-tutor'
  | 'optical-sensor'
  | 'comms-sphere'
  | 'dna-core'
  | 'quantum-shield';

export interface AgentVersionRecord {
  version: string;
  createdAt: string;
  changelog: string;
  immutable: boolean;
  model: string;
  executionMode: ExecutionMode;
  permissions: string[];
}

export interface AgentLogEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  message: string;
}

export interface AgentRecord {
  id: string;
  name: string;
  description: string;
  symbol: AgentSymbolId;
  systemInstructions: string;
  modelProvider: 'Google Gemini' | 'FastAPI Custom';
  model: 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';
  enabledTools: string[];
  knowledgeIds: string[];
  supportedPlatforms: ('Web Cloud' | 'Windows Runtime' | 'macOS Runtime' | 'Linux Runtime' | 'Mobile Companion')[];
  executionMode: ExecutionMode;
  memoryPolicy: 'session' | 'persistent-vault' | 'stateless';
  maxSteps: number;
  timeoutSec: number;
  permissions: string[];
  status: AgentLifecycleStatus;
  currentVersion: string;
  versions: AgentVersionRecord[];
  installedDeviceIds: string[];
  lastActivityAt: string | null;
  logs: AgentLogEntry[];
  sourceTemplateId?: string;
  workspaceRoute?: OsRoute;
}

export type DanerCoreState =
  | 'idle'
  | 'listening'
  | 'understanding'
  | 'planning'
  | 'waiting_approval'
  | 'executing'
  | 'completed'
  | 'failed';

export type TaskStepStatus =
  | 'Pending'
  | 'Running'
  | 'Waiting for approval'
  | 'Verified'
  | 'Failed'
  | 'Skipped'
  | 'Cancelled';

export interface TaskStep {
  id: string;
  title: string;
  purpose: string;
  tool: string;
  status: TaskStepStatus;
  requiresApproval: boolean;
  canExecuteInCloud: boolean;
  output?: string;
  error?: string;
}

export type TaskOverallStatus =
  | 'Active'
  | 'Queued'
  | 'Awaiting Approval'
  | 'Completed'
  | 'Partially Completed'
  | 'Failed'
  | 'Cancelled';

export interface ApprovalPayload {
  proposedAction: string;
  targetResource: string;
  affectedRecipient?: string;
  dataAccessed: string;
  requiredPermissions: string[];
  expectedResult: string;
  riskExplanation: string;
}

export interface OsTask {
  id: string;
  agentId: string;
  agentName: string;
  requestedOperation: string;
  executionMode: ExecutionMode;
  deviceId: string;
  deviceName: string;
  status: TaskOverallStatus;
  startedAt: string;
  completedAt?: string;
  durationMs?: number;
  progressPercent: number | null; // null = indeterminate (honest!)
  steps: TaskStep[];
  approval?: ApprovalPayload;
  permissionHistory: { timestamp: string; event: string }[];
  finalResult?: string;
  errorMessage?: string;
}

export interface ChatAttachment {
  id: string;
  name: string;
  sizeBytes: number;
  mimeType: string;
  content: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  model?: string;
  citations?: string[];
  attachments?: ChatAttachment[];
  isError?: boolean;
}

export interface ChatThread {
  id: string;
  title: string;
  model: 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';
  updatedAt: string;
  messages: ChatMessage[];
}

export interface RegisteredDevice {
  id: string;
  name: string;
  kind: 'desktop' | 'laptop' | 'smartphone' | 'cloud';
  platform: string;
  online: boolean;
  runtimeSupported: boolean;
  runtimeVersion: string | null;
  lastSyncAt: string | null;
  installedAgentIds: string[];
  capabilities: string[];
  grantedPermissions: string[];
  pendingUpdates: number;
  unavailableReason?: string;
  isDemoNode: boolean;
}

export interface OmniAgentPackage {
  id: string;
  packageName: string;
  agentId: string;
  agentName: string;
  agentVersion: string;
  createdAt: string;
  sizeBytes: number;
  compatibility: string;
  checksumSha256: string;
  integrityVerified: boolean;
  supportedPlatforms: string[];
  requiredPermissions: string[];
  downloadAvailable: boolean;
  manifestJson: Record<string, unknown>;
}

export interface IntegrationModule {
  id: string;
  name: string;
  category:
    | 'AI Model Providers'
    | 'Web Search Providers'
    | 'Email'
    | 'Calendar'
    | 'Cloud Storage'
    | 'Speech-to-Text'
    | 'Text-to-Speech'
    | 'Telephony';
  provider: string;
  state: 'Connected' | 'Disconnected' | 'Requires Setup' | 'Error';
  capabilities: string[];
  grantedScopes: string[];
  requiredAuth: string;
  lastTestedAt: string | null;
  lastTestSummary?: string;
}

export interface KnowledgeDocument {
  id: string;
  name: string;
  category: 'Technical Spec' | 'Study Material' | 'Policy' | 'Dataset' | 'Transcript';
  sizeBytes: number;
  uploadedAt: string;
  state: 'uploading' | 'processing' | 'indexed' | 'failed' | 'unavailable';
  content: string;
  wordCount: number;
  assignedAgentIds: string[];
}

export interface PermissionGrant {
  id: string;
  capability: string;
  targetType: 'Agent' | 'Device' | 'Integration';
  targetId: string;
  targetName: string;
  scope: string;
  grantedAt: string;
  expiresAt: string | null;
  active: boolean;
}

export interface AuditEvent {
  id: string;
  timestamp: string;
  category: 'Task' | 'Permission' | 'Device' | 'Integration' | 'Agent' | 'Auth' | 'Package';
  summary: string;
  status: 'Success' | 'Pending' | 'Warning' | 'Failed';
  redactedMeta?: string;
}

export interface UserIdentity {
  authenticated: boolean;
  name: string;
  email: string;
  role: string;
  sessionState: 'active' | 'expired' | 'signed_out';
}

export interface ExploreTemplate {
  id: string;
  name: string;
  tagline: string;
  category: 'Research' | 'Education' | 'Vision' | 'Communications' | 'Engineering';
  symbol: AgentSymbolId;
  workspaceRoute?: OsRoute;
  version: string;
  executionModes: ExecutionMode[];
  platforms: string[];
  capabilities: string[];
  requiredPermissions: string[];
  availability: 'Operational (Live Gemini)' | 'Sandbox Mode (Requires External Integration)' | 'Template Blueprint';
  availabilityNote: string;
  defaultInstructions: string;
  defaultTools: string[];
}
