import React, { useEffect } from 'react';
import { screenix, useScreenix } from './session';
import { useAgentLifecycle } from '../store/AgentLifecycle';
import { useOmnitrixOS } from '../store/useOmnitrixOS';
import { useAuth } from '../auth/AuthGate';

// Mounted under the authenticated app, outside its route switch.
export function ScreenixIndicator() {
  const { user } = useAuth();
  const { agents } = useAgentLifecycle();
  const { route, navigate } = useOmnitrixOS();
  const state = useScreenix();
  const status = agents.find(a => a.builtinKey === 'screen-observer')?.status;
  useEffect(() => {
    const stop = () => { screenix.stop(); screenix.clear(); };
    window.addEventListener('pagehide', stop);
    return () => { window.removeEventListener('pagehide', stop); stop(); };
  }, [user.id]);
  useEffect(() => {
    if (status && status !== 'ACTIVE' && !['Standby', 'Error'].includes(screenix.state.phase)) screenix.stop('SCREENIX was deactivated.');
  }, [status]);
  if (route === '/agents/observer' || ['Error', 'Standby'].includes(state.phase)) return null;
  return <aside style={{ position: 'fixed', bottom: 12, left: 12, zIndex: 1000, background: '#10151c', color: '#e8edf5', padding: 10, border: '1px solid #245bff', borderRadius: 12 }}>
    <button onClick={() => navigate('/agents/observer')}>SCREENIX · {state.phase} · screen {state.paused ? 'paused' : state.source ? 'shared' : 'off'} · mic {state.mic && !state.muted ? 'on' : 'off'}</button>
    <button style={{ marginLeft: 12 }} onClick={() => screenix.stop()}>Stop sharing</button>
  </aside>;
}
