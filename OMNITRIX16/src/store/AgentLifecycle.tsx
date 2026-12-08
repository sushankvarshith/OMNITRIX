import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Pause, Play, LoaderCircle } from 'lucide-react';
import { request } from '../services/liveApi';
import { useAuth } from '../auth/AuthGate';

export interface LiveAgent {
  id: string;
  builtinKey?: string;
  status: 'DRAFT' | 'TESTED' | 'ACTIVE' | 'PAUSED' | 'ARCHIVED';
  version: number;
  testedVersion?: number;
  config: { name: string; description: string; instructions: string; mode: string; tools: string[]; maxSteps: number; timeout: number };
}
interface AgentContextValue {
  agents: LiveAgent[];
  loading: boolean;
  error: string;
  pending: Set<string>;
  refresh: () => Promise<void>;
  setStatus: (agent: LiveAgent, active: boolean) => Promise<LiveAgent>;
  activateBuiltin: (key: string) => Promise<LiveAgent>;
}
const AgentContext = createContext<AgentContextValue | null>(null);
export function AgentLifecycleProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [agents, setAgents] = useState<LiveAgent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(new Set<string>());
  const locks = useRef(new Set<string>());
  const revision = useRef(0);
  const mounted = useRef(true);
  const signalKey = `omnitrix_agents_changed_${user.id}`;
  const refresh = useCallback(async () => {
    const generation = ++revision.current;
    const result = await request<LiveAgent[]>('/agents');
    if (mounted.current && generation === revision.current) { setAgents(result); setError(''); }
  }, []);
  useEffect(() => {
    mounted.current = true;
    request('/agents/bootstrap', 'POST', {}).then(() => refresh()).catch(e => { if (mounted.current) setError(e.message); }).finally(() => { if (mounted.current) setLoading(false); });
    const update = () => { void refresh().catch(e => { if (mounted.current) setError(e.message); }); };
    const storage = (e: StorageEvent) => { if (e.key === signalKey) update(); };
    const timer = setInterval(update, 4000);
    window.addEventListener('focus', update);
    window.addEventListener('storage', storage);
    return () => { mounted.current = false; revision.current++; clearInterval(timer); window.removeEventListener('focus', update); window.removeEventListener('storage', storage); };
  }, [refresh, signalKey]);
  const mutate = async (lock: string, path: string) => {
    if (locks.current.has(lock)) throw new Error('An agent state change is already in progress.');
    locks.current.add(lock); setPending(new Set(locks.current));
    try {
      const result = await request<LiveAgent>(path, 'POST', {});
      revision.current++; // Discard older list requests arriving after this mutation.
      if (mounted.current) {
        setAgents(prev => prev.some(a => a.id === result.id) ? prev.map(a => a.id === result.id ? result : a) : [...prev, result]);
        setError('');
        try { localStorage.setItem(signalKey, `${Date.now()}-${Math.random()}`); } catch { /* Polling still synchronizes tabs. */ }
      }
      return result;
    } finally { locks.current.delete(lock); if (mounted.current) setPending(new Set(locks.current)); }
  };
  return <AgentContext.Provider value={{
    agents, loading, error, pending, refresh,
    setStatus: (agent, active) => mutate(agent.id, `/agents/${agent.id}/${active ? 'activate' : 'pause'}`),
    activateBuiltin: key => {
      const agent = agents.find(a => a.builtinKey === key);
      return mutate(agent?.id || key, `/agents/builtin/${encodeURIComponent(key)}/activate`);
    },
  }}>{children}</AgentContext.Provider>;
}
export function useAgentLifecycle() {
  const context = useContext(AgentContext);
  if (!context) throw new Error('AgentLifecycleProvider is required.');
  return context;
}
export function AgentLifecycleButton({ agent }: { agent: LiveAgent }) {
  const { setStatus, pending } = useAgentLifecycle();
  const [error, setError] = useState('');
  const active = agent.status === 'ACTIVE';
  const busy = pending.has(agent.id);
  return <div className="agent-toggle">
    <button type="button" disabled={busy} className={active ? 'secondary agent-pause' : 'agent-activate'} aria-label={`${active ? 'Pause' : 'Activate'} ${agent.config.name}`} onClick={async () => {
      setError('');
      try { await setStatus(agent, !active); } catch (e) { setError((e as Error).message); }
    }}>
      {busy ? <LoaderCircle size={16} className="agent-spinner" /> : active ? <Pause size={16} /> : <Play size={16} />}
      {busy ? (active ? 'Pausing…' : 'Activating…') : active ? 'Pause agent' : 'Activate agent'}
    </button>
    {error && <small className="agent-control-error" role="alert">{error}</small>}
  </div>;
}
