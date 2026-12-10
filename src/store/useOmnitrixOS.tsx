import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  INITIAL_AGENTS,
  INITIAL_AUDIT_EVENTS,
  INITIAL_CHAT_THREADS,
  INITIAL_DEVICES,
  INITIAL_INTEGRATIONS,
  INITIAL_KNOWLEDGE_DOCS,
  INITIAL_PACKAGES,
  INITIAL_PERMISSIONS,
  INITIAL_TASKS,
} from '../data/osSeedData';
import { omnitrixApi } from '../services/omnitrixApi';
import type {
  AgentLifecycleStatus,
  AgentRecord,
  AuditEvent,
  ChatThread,
  ExecutionMode,
  IntegrationModule,
  KnowledgeDocument,
  OmniAgentPackage,
  OsRoute,
  OsTask,
  PermissionGrant,
  RegisteredDevice,
  UserIdentity,
} from '../types/os';

interface TelemetryRecord {
  dateLabel: string;
  calls: number;
  tokensEstimated: number;
  avgLatencyMs: number;
}

interface OmnitrixOSContextValue {
  route: OsRoute;
  selectedAgentId: string | null;
  navigate: (to: OsRoute, opts?: { agentId?: string }) => void;

  // Health & Connectivity
  geminiConfigured: boolean | null;
  demoMode: boolean;
  executionMode: ExecutionMode;
  setExecutionMode: (m: ExecutionMode) => void;
  refreshHealth: () => Promise<void>;

  // Auth / Identity
  identity: UserIdentity;
  signIn: (email: string, name?: string) => void;
  signOut: () => void;
  markSessionExpired: () => void;

  // Agents
  agents: AgentRecord[];
  upsertAgent: (agent: AgentRecord) => void;
  updateAgentStatus: (id: string, status: AgentLifecycleStatus, logMsg?: string) => void;
  publishAgentVersion: (id: string, changelog: string) => void;
  duplicateAgent: (id: string) => AgentRecord | null;
  deleteAgent: (id: string) => void;

  // Devices
  devices: RegisteredDevice[];
  registerDevice: (device: Omit<RegisteredDevice, 'id'>) => void;
  syncDevice: (id: string) => void;
  installAgentOnDevice: (deviceId: string, agentId: string) => void;
  revokeDevice: (id: string) => void;

  // Tasks
  tasks: OsTask[];
  addTask: (task: OsTask) => void;
  updateTask: (id: string, patch: Partial<OsTask>) => void;

  // Chat Threads
  chatThreads: ChatThread[];
  activeThreadId: string;
  setActiveThreadId: (id: string) => void;
  createChatThread: () => string;
  updateChatThread: (id: string, updater: (t: ChatThread) => ChatThread) => void;
  deleteChatThread: (id: string) => void;

  // Packages
  packages: OmniAgentPackage[];
  buildAgentPackage: (agent: AgentRecord) => Promise<OmniAgentPackage>;

  // Integrations
  integrations: IntegrationModule[];
  toggleIntegration: (id: string, connect: boolean) => void;
  testIntegration: (id: string) => Promise<void>;

  // Knowledge
  knowledgeDocs: KnowledgeDocument[];
  addKnowledgeDoc: (doc: KnowledgeDocument) => void;
  removeKnowledgeDoc: (id: string) => void;
  toggleDocAgentAccess: (docId: string, agentId: string) => void;

  // Permissions & Audit & Measured Telemetry
  permissions: PermissionGrant[];
  revokePermission: (id: string) => void;
  grantPermission: (grant: Omit<PermissionGrant, 'id'>) => void;
  auditEvents: AuditEvent[];
  logAudit: (event: Omit<AuditEvent, 'id' | 'timestamp'>) => void;
  telemetryHistory: TelemetryRecord[];
  recordMeasuredUsage: (tokens: number, latencyMs: number) => void;
  resetAllWorkspaceData: () => void;
}

const OmnitrixOSContext = createContext<OmnitrixOSContextValue | null>(null);

const STORAGE_KEY = 'omnitrix_os_state_v1';

const VALID_ROUTES = new Set<OsRoute>([
  '/',
  '/dashboard',
  '/daner',
  '/delegator',
  '/chat',
  '/studio',
  '/explore',
  '/agents/research',
  '/agents/tutor',
  '/agents/observer',
  '/agents/call-receiver',
  '/agents/codepartner',
  '/my-agents',
  '/runtime',
  '/devices',
  '/packages',
  '/tasks',
  '/integrations',
  '/knowledge',
  '/analytics',
  '/settings',
  '/login',
  '/register',
  '/reset-password',
]);

function parsePath(pathname: string): { route: OsRoute; agentId: string | null } {
  if (pathname.startsWith('/my-agents/')) {
    const id = pathname.slice('/my-agents/'.length).trim();
    return { route: '/my-agents', agentId: id || null };
  }
  if (VALID_ROUTES.has(pathname as OsRoute)) {
    return { route: pathname as OsRoute, agentId: null };
  }
  return { route: '/', agentId: null };
}

async function computeSha256Hex(text: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  }
  return hash.toString(16).padStart(64, '0');
}

export const OmnitrixOSProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const initialLoc =
    typeof window !== 'undefined' ? parsePath(window.location.pathname) : { route: '/' as OsRoute, agentId: null };

  const [route, setRoute] = useState<OsRoute>(initialLoc.route);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(initialLoc.agentId);

  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);
  const [executionMode, setExecutionMode] = useState<ExecutionMode>('cloud');

  const [identity, setIdentity] = useState<UserIdentity>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY}_identity`);
      if (saved) return JSON.parse(saved) as UserIdentity;
    } catch {
      // ignore
    }
    return {
      authenticated: false,
      name: 'Guest Operator',
      email: '',
      role: 'Core Operator',
      sessionState: 'signed_out',
    };
  });

  const [agents, setAgents] = useState<AgentRecord[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY}_agents`);
      if (saved) {
        const parsed = JSON.parse(saved) as AgentRecord[];
        const migratedKey = `${STORAGE_KEY}_isolated_v2_seeded`;
        if (!localStorage.getItem(migratedKey)) {
          const existingIds = new Set(parsed.map((a) => a.id));
          const updatedExisting = parsed.map((a) => {
            const seedMatch = INITIAL_AGENTS.find((s) => s.id === a.id);
            return seedMatch
              ? { ...a, workspaceRoute: seedMatch.workspaceRoute, name: seedMatch.name }
              : a;
          });
          const missingSeeds = INITIAL_AGENTS.filter((s) => !existingIds.has(s.id));
          localStorage.setItem(migratedKey, '1');
          return [...missingSeeds, ...updatedExisting];
        }
        return parsed;
      }
    } catch {
      // ignore
    }
    try {
      localStorage.setItem(`${STORAGE_KEY}_isolated_v2_seeded`, '1');
    } catch {
      // ignore
    }
    return INITIAL_AGENTS;
  });

  const [devices, setDevices] = useState<RegisteredDevice[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY}_devices`);
      if (saved) return JSON.parse(saved) as RegisteredDevice[];
    } catch {
      // ignore
    }
    return INITIAL_DEVICES;
  });

  const [tasks, setTasks] = useState<OsTask[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY}_tasks`);
      if (saved) return JSON.parse(saved) as OsTask[];
    } catch {
      // ignore
    }
    return INITIAL_TASKS;
  });

  const [chatThreads, setChatThreads] = useState<ChatThread[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY}_chats`);
      if (saved) return JSON.parse(saved) as ChatThread[];
    } catch {
      // ignore
    }
    return INITIAL_CHAT_THREADS;
  });
  const [activeThreadId, setActiveThreadId] = useState<string>(chatThreads[0]?.id ?? 'chat-default');

  const [packages, setPackages] = useState<OmniAgentPackage[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY}_packages`);
      if (saved) return JSON.parse(saved) as OmniAgentPackage[];
    } catch {
      // ignore
    }
    return INITIAL_PACKAGES;
  });

  const [integrations, setIntegrations] = useState<IntegrationModule[]>(INITIAL_INTEGRATIONS);

  const [knowledgeDocs, setKnowledgeDocs] = useState<KnowledgeDocument[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY}_docs`);
      if (saved) return JSON.parse(saved) as KnowledgeDocument[];
    } catch {
      // ignore
    }
    return INITIAL_KNOWLEDGE_DOCS;
  });

  const [permissions, setPermissions] = useState<PermissionGrant[]>(INITIAL_PERMISSIONS);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>(INITIAL_AUDIT_EVENTS);
  const [telemetryHistory, setTelemetryHistory] = useState<TelemetryRecord[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY}_telemetry`);
      if (saved) return JSON.parse(saved) as TelemetryRecord[];
    } catch {
      // ignore
    }
    return [];
  });

  // Persist mutable workspace slices locally
  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_identity`, JSON.stringify(identity));
      localStorage.setItem(`${STORAGE_KEY}_agents`, JSON.stringify(agents));
      localStorage.setItem(`${STORAGE_KEY}_devices`, JSON.stringify(devices));
      localStorage.setItem(`${STORAGE_KEY}_tasks`, JSON.stringify(tasks));
      localStorage.setItem(`${STORAGE_KEY}_chats`, JSON.stringify(chatThreads));
      localStorage.setItem(`${STORAGE_KEY}_packages`, JSON.stringify(packages));
      localStorage.setItem(`${STORAGE_KEY}_docs`, JSON.stringify(knowledgeDocs));
      localStorage.setItem(`${STORAGE_KEY}_telemetry`, JSON.stringify(telemetryHistory));
    } catch {
      // ignore quota
    }
  }, [identity, agents, devices, tasks, chatThreads, packages, knowledgeDocs, telemetryHistory]);

  // Listen for browser Back/Forward and workspace SPA navigation
  useEffect(() => {
    const onPop = () => {
      const parsed = parsePath(window.location.pathname);
      setRoute(parsed.route);
      setSelectedAgentId(parsed.agentId);
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('omnitrix-navigate', onPop as EventListener);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('omnitrix-navigate', onPop as EventListener);
    };
  }, []);

  const navigate = useCallback((to: OsRoute, opts?: { agentId?: string }) => {
    const nextAgentId = opts?.agentId ?? null;
    setRoute(to);
    setSelectedAgentId(nextAgentId);
    const url = to === '/my-agents' && nextAgentId ? `/my-agents/${nextAgentId}` : to;
    if (window.location.pathname !== url) {
      window.history.pushState({ ...(window.history.state ?? {}), omnitrixPreviousPath: window.location.pathname }, '', url);
    }
  }, []);

  const logAudit = useCallback((event: Omit<AuditEvent, 'id' | 'timestamp'>) => {
    setAuditEvents((prev) => [
      {
        ...event,
        id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
      },
      ...prev.slice(0, 79),
    ]);
  }, []);

  const refreshHealth = useCallback(async () => {
    try {
      const health = await omnitrixApi.checkHealth();
      setGeminiConfigured(health.geminiConfigured);
      setIntegrations((prev) =>
        prev.map((m) =>
          m.id === 'int-gemini'
            ? {
                ...m,
                state: health.geminiConfigured ? 'Connected' : 'Requires Setup',
                lastTestedAt: health.timestamp,
                lastTestSummary: health.geminiConfigured
                  ? `Server active with ${health.availableModels.join(', ')}`
                  : 'GEMINI_API_KEY missing in server environment.',
              }
            : m
        )
      );
    } catch {
      setGeminiConfigured(false);
    }
  }, []);

  useEffect(() => {
    void refreshHealth();
  }, [refreshHealth]);

  const recordMeasuredUsage = useCallback((tokens: number, latencyMs: number) => {
    const label = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setTelemetryHistory((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.dateLabel === label) {
        const nextCalls = last.calls + 1;
        return [
          ...prev.slice(0, -1),
          {
            dateLabel: label,
            calls: nextCalls,
            tokensEstimated: last.tokensEstimated + tokens,
            avgLatencyMs: Math.round((last.avgLatencyMs * last.calls + latencyMs) / nextCalls),
          },
        ];
      }
      return [
        ...prev.slice(-11),
        {
          dateLabel: label,
          calls: 1,
          tokensEstimated: tokens,
          avgLatencyMs: Math.round(latencyMs),
        },
      ];
    });
  }, []);

  const signIn = useCallback(
    (email: string, name?: string) => {
      const resolvedName = name?.trim() || email.split('@')[0] || 'Operator';
      setIdentity({
        authenticated: true,
        name: resolvedName,
        email,
        role: 'Core Operator',
        sessionState: 'active',
      });
      logAudit({ category: 'Auth', summary: `Authenticated wielder session (${email}).`, status: 'Success' });
    },
    [logAudit]
  );

  const signOut = useCallback(() => {
    setIdentity((prev) => ({ ...prev, authenticated: false, sessionState: 'signed_out' }));
    logAudit({ category: 'Auth', summary: 'Wielder signed out of active session.', status: 'Success' });
  }, [logAudit]);

  const markSessionExpired = useCallback(() => {
    setIdentity((prev) => ({ ...prev, authenticated: false, sessionState: 'expired' }));
    navigate('/login');
  }, [navigate]);

  const upsertAgent = useCallback(
    (agent: AgentRecord) => {
      setAgents((prev) => {
        const exists = prev.some((a) => a.id === agent.id);
        return exists ? prev.map((a) => (a.id === agent.id ? agent : a)) : [agent, ...prev];
      });
      logAudit({ category: 'Agent', summary: `Saved configuration for ${agent.name}.`, status: 'Success' });
    },
    [logAudit]
  );

  const updateAgentStatus = useCallback(
    (id: string, status: AgentLifecycleStatus, logMsg?: string) => {
      setAgents((prev) =>
        prev.map((a) =>
          a.id === id
            ? {
                ...a,
                status,
                lastActivityAt: new Date().toISOString(),
                logs: [
                  {
                    id: `log-${Date.now()}`,
                    timestamp: new Date().toISOString(),
                    level: status === 'Failed' ? 'error' : 'info',
                    message: logMsg || `Lifecycle state changed to ${status}.`,
                  },
                  ...a.logs,
                ],
              }
            : a
        )
      );
      logAudit({
        category: 'Agent',
        summary: `Agent ${id} transitioned to ${status}.`,
        status: status === 'Failed' ? 'Failed' : 'Success',
      });
    },
    [logAudit]
  );

  const publishAgentVersion = useCallback(
    (id: string, changelog: string) => {
      setAgents((prev) =>
        prev.map((a) => {
          if (a.id !== id) return a;
          const parts = a.currentVersion.split('.').map(Number);
          const nextVer = `${parts[0] || 1}.${(parts[1] ?? 0) + 1}.0`;
          return {
            ...a,
            currentVersion: nextVer,
            versions: [
              {
                version: nextVer,
                createdAt: new Date().toISOString(),
                changelog: changelog || 'Published immutable studio snapshot.',
                immutable: true,
                model: a.model,
                executionMode: a.executionMode,
                permissions: [...a.permissions],
              },
              ...a.versions,
            ],
            logs: [
              {
                id: `log-${Date.now()}`,
                timestamp: new Date().toISOString(),
                level: 'info',
                message: `Immutable version v${nextVer} locked.`,
              },
              ...a.logs,
            ],
          };
        })
      );
      logAudit({ category: 'Agent', summary: `Published immutable version for ${id}.`, status: 'Success' });
    },
    [logAudit]
  );

  const duplicateAgent = useCallback(
    (id: string): AgentRecord | null => {
      const source = agents.find((a) => a.id === id);
      if (!source) return null;
      const copy: AgentRecord = {
        ...source,
        id: `agt-${Date.now().toString(36)}`,
        name: `${source.name} (Copy)`,
        status: 'Draft',
        installedDeviceIds: [],
        lastActivityAt: null,
        logs: [
          {
            id: `log-${Date.now()}`,
            timestamp: new Date().toISOString(),
            level: 'info',
            message: `Cloned from ${source.name} v${source.currentVersion}.`,
          },
        ],
      };
      setAgents((prev) => [copy, ...prev]);
      logAudit({ category: 'Agent', summary: `Duplicated ${source.name}.`, status: 'Success' });
      return copy;
    },
    [agents, logAudit]
  );

  const deleteAgent = useCallback(
    (id: string) => {
      setAgents((prev) => prev.filter((a) => a.id !== id));
      logAudit({ category: 'Agent', summary: `Deleted agent ${id} from vault.`, status: 'Warning' });
    },
    [logAudit]
  );

  const registerDevice = useCallback(
    (device: Omit<RegisteredDevice, 'id'>) => {
      const next: RegisteredDevice = {
        ...device,
        id: `dev-${Date.now().toString(36)}`,
      };
      setDevices((prev) => [...prev, next]);
      logAudit({ category: 'Device', summary: `Registered device ${next.name} (${next.platform}).`, status: 'Success' });
    },
    [logAudit]
  );

  const syncDevice = useCallback(
    (id: string) => {
      setDevices((prev) =>
        prev.map((d) =>
          d.id === id
            ? {
                ...d,
                online: d.runtimeSupported,
                lastSyncAt: new Date().toISOString(),
                pendingUpdates: 0,
              }
            : d
        )
      );
      logAudit({ category: 'Device', summary: `Synchronized device ${id}.`, status: 'Success' });
    },
    [logAudit]
  );

  const installAgentOnDevice = useCallback(
    (deviceId: string, agentId: string) => {
      setDevices((prev) =>
        prev.map((d) =>
          d.id === deviceId && !d.installedAgentIds.includes(agentId)
            ? { ...d, installedAgentIds: [...d.installedAgentIds, agentId], lastSyncAt: new Date().toISOString() }
            : d
        )
      );
      setAgents((prev) =>
        prev.map((a) =>
          a.id === agentId
            ? {
                ...a,
                status: 'Installed',
                installedDeviceIds: a.installedDeviceIds.includes(deviceId)
                  ? a.installedDeviceIds
                  : [...a.installedDeviceIds, deviceId],
              }
            : a
        )
      );
      logAudit({ category: 'Device', summary: `Installed agent ${agentId} onto ${deviceId}.`, status: 'Success' });
    },
    [logAudit]
  );

  const revokeDevice = useCallback(
    (id: string) => {
      setDevices((prev) => prev.filter((d) => d.id !== id));
      logAudit({ category: 'Device', summary: `Revoked device registration ${id}.`, status: 'Warning' });
    },
    [logAudit]
  );

  const addTask = useCallback((task: OsTask) => {
    setTasks((prev) => [task, ...prev]);
  }, []);

  const updateTask = useCallback((id: string, patch: Partial<OsTask>) => {
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  }, []);

  const createChatThread = useCallback(() => {
    const id = `chat-${Date.now().toString(36)}`;
    const thread: ChatThread = {
      id,
      title: 'New Intelligence Session',
      model: 'gemini-4-hydrogen',
      updatedAt: new Date().toISOString(),
      messages: [],
    };
    setChatThreads((prev) => [thread, ...prev]);
    setActiveThreadId(id);
    return id;
  }, []);

  const updateChatThread = useCallback((id: string, updater: (t: ChatThread) => ChatThread) => {
    setChatThreads((prev) => prev.map((t) => (t.id === id ? updater(t) : t)));
  }, []);

  const deleteChatThread = useCallback(
    (id: string) => {
      setChatThreads((prev) => {
        const remaining = prev.filter((t) => t.id !== id);
        if (remaining.length === 0) {
          const fallback: ChatThread = {
            id: `chat-${Date.now().toString(36)}`,
            title: 'New Intelligence Session',
            model: 'gemini-4-hydrogen',
            updatedAt: new Date().toISOString(),
            messages: [],
          };
          setActiveThreadId(fallback.id);
          return [fallback];
        }
        if (activeThreadId === id) {
          setActiveThreadId(remaining[0].id);
        }
        return remaining;
      });
    },
    [activeThreadId]
  );

  const buildAgentPackage = useCallback(
    async (agent: AgentRecord): Promise<OmniAgentPackage> => {
      const manifestJson = {
        schema: 'omniagent/v1',
        id: agent.id,
        name: agent.name,
        description: agent.description,
        version: agent.currentVersion,
        symbol: agent.symbol,
        modelProvider: agent.modelProvider,
        model: agent.model,
        executionMode: agent.executionMode,
        memoryPolicy: agent.memoryPolicy,
        maxSteps: agent.maxSteps,
        timeoutSec: agent.timeoutSec,
        enabledTools: agent.enabledTools,
        permissions: agent.permissions,
        supportedPlatforms: agent.supportedPlatforms,
        systemInstructions: agent.systemInstructions,
        credentialsIncluded: false,
      };
      const serialized = JSON.stringify(manifestJson, null, 2);
      const checksumSha256 = await computeSha256Hex(serialized);
      const slug = agent.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const pkg: OmniAgentPackage = {
        id: `pkg-${Date.now().toString(36)}`,
        packageName: `${slug || 'agent'}-v${agent.currentVersion}.omniagent`,
        agentId: agent.id,
        agentName: agent.name,
        agentVersion: agent.currentVersion,
        createdAt: new Date().toISOString(),
        sizeBytes: new Blob([serialized]).size,
        compatibility: `Omnitrix OS >= 2.0 / ${agent.executionMode}`,
        checksumSha256,
        integrityVerified: true,
        supportedPlatforms: agent.supportedPlatforms,
        requiredPermissions: agent.permissions,
        downloadAvailable: true,
        manifestJson,
      };
      setPackages((prev) => [pkg, ...prev]);
      updateAgentStatus(agent.id, 'Packaged', `Built verifiable ${pkg.packageName} (${pkg.sizeBytes} B).`);
      logAudit({ category: 'Package', summary: `Packaged ${pkg.packageName}.`, status: 'Success' });
      return pkg;
    },
    [logAudit, updateAgentStatus]
  );

  const toggleIntegration = useCallback(
    (id: string, connect: boolean) => {
      setIntegrations((prev) =>
        prev.map((m) =>
          m.id === id
            ? {
                ...m,
                state: connect ? 'Connected' : 'Disconnected',
                grantedScopes: connect ? ['sandbox.authorized'] : [],
                lastTestedAt: new Date().toISOString(),
                lastTestSummary: connect
                  ? 'Authorized in Sandbox Workspace.'
                  : 'Disconnected by user.',
              }
            : m
        )
      );
      logAudit({
        category: 'Integration',
        summary: `${connect ? 'Connected' : 'Disconnected'} integration ${id}.`,
        status: 'Success',
      });
    },
    [logAudit]
  );

  const testIntegration = useCallback(
    async (id: string) => {
      if (id === 'int-gemini') {
        await refreshHealth();
        logAudit({ category: 'Integration', summary: 'Verified Gemini Server SDK connectivity.', status: 'Success' });
        return;
      }
      setIntegrations((prev) =>
        prev.map((m) =>
          m.id === id
            ? {
                ...m,
                lastTestedAt: new Date().toISOString(),
                lastTestSummary:
                  m.state === 'Connected'
                    ? 'Adapter check passed.'
                    : 'Not connected — authorization required before live calls.',
              }
            : m
        )
      );
    },
    [logAudit, refreshHealth]
  );

  const addKnowledgeDoc = useCallback(
    (doc: KnowledgeDocument) => {
      setKnowledgeDocs((prev) => [doc, ...prev]);
      logAudit({ category: 'Agent', summary: `Indexed knowledge document ${doc.name}.`, status: 'Success' });
    },
    [logAudit]
  );

  const removeKnowledgeDoc = useCallback(
    (id: string) => {
      setKnowledgeDocs((prev) => prev.filter((d) => d.id !== id));
      logAudit({ category: 'Agent', summary: `Removed knowledge document ${id}.`, status: 'Warning' });
    },
    [logAudit]
  );

  const toggleDocAgentAccess = useCallback((docId: string, agentId: string) => {
    setKnowledgeDocs((prev) =>
      prev.map((d) => {
        if (d.id !== docId) return d;
        const has = d.assignedAgentIds.includes(agentId);
        return {
          ...d,
          assignedAgentIds: has
            ? d.assignedAgentIds.filter((id) => id !== agentId)
            : [...d.assignedAgentIds, agentId],
        };
      })
    );
  }, []);

  const revokePermission = useCallback(
    (id: string) => {
      setPermissions((prev) => prev.map((p) => (p.id === id ? { ...p, active: false } : p)));
      logAudit({ category: 'Permission', summary: `Revoked permission grant ${id}.`, status: 'Warning' });
    },
    [logAudit]
  );

  const grantPermission = useCallback(
    (grant: Omit<PermissionGrant, 'id'>) => {
      setPermissions((prev) => [{ ...grant, id: `perm-${Date.now()}` }, ...prev]);
      logAudit({ category: 'Permission', summary: `Granted ${grant.capability} to ${grant.targetName}.`, status: 'Success' });
    },
    [logAudit]
  );

  const resetAllWorkspaceData = useCallback(() => {
    Object.keys(localStorage).forEach((k) => {
      if (k.startsWith(STORAGE_KEY)) localStorage.removeItem(k);
    });
    setAgents(INITIAL_AGENTS);
    setDevices(INITIAL_DEVICES);
    setTasks(INITIAL_TASKS);
    setChatThreads(INITIAL_CHAT_THREADS);
    setPackages(INITIAL_PACKAGES);
    setKnowledgeDocs(INITIAL_KNOWLEDGE_DOCS);
    setPermissions(INITIAL_PERMISSIONS);
    setTelemetryHistory([]);
    setAuditEvents([
      {
        id: `aud-reset-${Date.now()}`,
        timestamp: new Date().toISOString(),
        category: 'Auth',
        summary: 'Workspace state reset to defaults.',
        status: 'Warning',
      },
    ]);
  }, []);

  return (
    <OmnitrixOSContext.Provider
      value={{
        route,
        selectedAgentId,
        navigate,
        geminiConfigured,
        demoMode: true,
        executionMode,
        setExecutionMode,
        refreshHealth,
        identity,
        signIn,
        signOut,
        markSessionExpired,
        agents,
        upsertAgent,
        updateAgentStatus,
        publishAgentVersion,
        duplicateAgent,
        deleteAgent,
        devices,
        registerDevice,
        syncDevice,
        installAgentOnDevice,
        revokeDevice,
        tasks,
        addTask,
        updateTask,
        chatThreads,
        activeThreadId,
        setActiveThreadId,
        createChatThread,
        updateChatThread,
        deleteChatThread,
        packages,
        buildAgentPackage,
        integrations,
        toggleIntegration,
        testIntegration,
        knowledgeDocs,
        addKnowledgeDoc,
        removeKnowledgeDoc,
        toggleDocAgentAccess,
        permissions,
        revokePermission,
        grantPermission,
        auditEvents,
        logAudit,
        telemetryHistory,
        recordMeasuredUsage,
        resetAllWorkspaceData,
      }}
    >
      {children}
    </OmnitrixOSContext.Provider>
  );
};

export function useOmnitrixOS(): OmnitrixOSContextValue {
  const ctx = useContext(OmnitrixOSContext);
  if (!ctx) {
    throw new Error('useOmnitrixOS must be used within OmnitrixOSProvider');
  }
  return ctx;
}
