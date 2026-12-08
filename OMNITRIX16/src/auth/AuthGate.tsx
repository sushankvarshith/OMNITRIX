import { staticDemo, workspacePath, workspaceUrl } from '../services/demoMode';
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Cpu, Eye, EyeOff, Fingerprint, LockKeyhole, ShieldCheck, Sparkles } from 'lucide-react';
import { request } from '../services/liveApi';
import { demoUser } from '../services/staticDemo';
import './auth.css';

type User = { id: string; name: string; email: string };
const AuthContext = createContext<{ user: User; signOut: () => Promise<void>; clearSession: () => void } | null>(null);
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('Authentication is required.');
  return context;
}
const authPaths = new Set(['/login', '/signin', '/register', '/reset-password']);
const logoutSignal = staticDemo ? 'omnitrix16.logout' : 'omnitrix_logout_event';

export function AuthGate({ children }: { children: React.ReactNode }) {
  if (!staticDemo) return <AccountGate>{children}</AccountGate>;
  const returnHome = () => window.location.replace(window.location.pathname + window.location.search);
  return <AuthContext.Provider value={{ user: demoUser, clearSession: returnHome, signOut: async () => returnHome() }}>
    {children}
  </AuthContext.Provider>;
}

function AccountGate({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [sessionError, setSessionError] = useState('');
  const [mode, setMode] = useState(workspacePath() === '/register' ? 'register' : 'login');
  const generation = useRef(0);
  const desiredPath = useRef(authPaths.has(workspacePath()) ? '/dashboard' : workspacePath());
  function route(path: string) {
    window.history.replaceState({}, '', workspaceUrl(path));
  }
  function clearSession() {
    generation.current++;
    setUser(null); setChecking(false); setMode('login'); setSessionError('');
    desiredPath.current = staticDemo ? '/' : '/dashboard';
    route('/login');
    try { localStorage.setItem(logoutSignal, `${Date.now()}-${Math.random()}`); } catch { /* Storage may be disabled. */ }
  }
  async function verify(block = false) {
    const current = ++generation.current;
    if (block) setChecking(true);
    try {
      const identity = await request<User>('/me');
      if (current !== generation.current) return;
      if (authPaths.has(workspacePath())) route('/dashboard');
      setUser(identity); setSessionError('');
    } catch (error) {
      if (current !== generation.current) return;
      setUser(null);
      if ((error as any).status !== 401) setSessionError('Unable to verify your session. Check your connection and try again.');
      const register = workspacePath() === '/register';
      setMode(register ? 'register' : 'login');
      if (!staticDemo) route(register ? '/register' : '/login');
    } finally {
      if (current === generation.current) setChecking(false);
    }
  }
  useEffect(() => {
    void verify(true);
    const expired = () => { generation.current++; setUser(null); setChecking(false); setMode('login'); route('/login'); };
    const back = () => { void verify(true); };
    const restored = (event: PageTransitionEvent) => { if (event.persisted) void verify(true); };
    const focused = () => { void verify(); };
    const storage = (event: StorageEvent) => { if (event.key === logoutSignal) expired(); };
    window.addEventListener('omnitrix:unauthorized', expired);
    window.addEventListener('popstate', back);
    window.addEventListener('pageshow', restored);
    window.addEventListener('focus', focused);
    window.addEventListener('storage', storage);
    return () => {
      generation.current++;
      window.removeEventListener('omnitrix:unauthorized', expired);
      window.removeEventListener('popstate', back);
      window.removeEventListener('pageshow', restored);
      window.removeEventListener('focus', focused);
      window.removeEventListener('storage', storage);
    };
  }, []);
  if (checking) return <div className="auth-screen auth-loading" role="status"><div className="auth-mark"><Cpu size={30} /></div><p>Verifying your secure session…</p></div>;
  if (!user) return <AccessPage mode={mode} sessionError={sessionError} onMode={next => { setMode(next); setSessionError(''); route(next === 'register' ? '/register' : '/login'); }} onSuccess={identity => {
    generation.current++;
    route(desiredPath.current.startsWith('/') && !desiredPath.current.startsWith('//') ? desiredPath.current : '/dashboard');
    setUser(identity); setSessionError('');
  }} />;
  return <AuthContext.Provider value={{ user, clearSession, signOut: async () => { await request('/auth/logout', 'POST', {}); clearSession(); } }}>
    <React.Fragment key={user.id}>{children}</React.Fragment>
  </AuthContext.Provider>;
}

function AccessPage({ mode, sessionError, onMode, onSuccess }: { mode: string; sessionError: string; onMode: (mode: string) => void; onSuccess: (user: User) => void }) {
  const register = mode === 'register';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    setError(''); setPassword(''); setConfirm(''); setVisible(false);
    document.title = staticDemo ? 'Enter demo — OMNITRIX' : `${register ? 'Create account' : 'Sign in'} — OMNITRIX`;
    heading.current?.focus();
  }, [mode]);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (register && password !== confirm) { setError('Passwords do not match. Please check and try again.'); return; }
    setBusy(true); setError('');
    try {
      const result = await request<{ user: User }>(`/auth/${register ? 'register' : 'login'}`, 'POST', { email: email.trim(), password, ...(register ? { name: name.trim() } : {}) });
      document.title = 'OMNITRIX — Connected Intelligence';
      onSuccess(result.user);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <main className="auth-screen">
    <section className="auth-story" aria-label="Welcome to OMNITRIX">
      <div className="auth-brand"><div className="auth-mark"><Cpu size={25} /></div><span>OMNITRIX<small>CONNECTED INTELLIGENCE</small></span></div>
      <div className="auth-story-body">
        <span className="auth-kicker"><span /> YOUR PRIVATE INTELLIGENCE WORKSPACE</span>
        <h1>One identity.<br />Infinite <span>possibilities.</span></h1>
        <p>Create intelligent agents, turn ideas into action, and keep your entire workspace connected.</p>
        <div className="auth-orbit" aria-hidden="true"><div /><div /><Fingerprint size={86} strokeWidth={1} /><span className="auth-orbit-dot" /></div>
        <div className="auth-benefits"><div><ShieldCheck size={21} /><span>Your workspace, protected<small>Private agents and data tied to your account.</small></span></div><div><Sparkles size={21} /><span>Pick up where you left off<small>Your saved work stays connected across sessions.</small></span></div></div>
      </div>
      <p className="auth-story-foot"><LockKeyhole size={13} /> Authenticated access. You’re in control.</p>
    </section>
    <section className="auth-form-side">
      <div className="auth-mobile-brand"><Cpu size={22} /> OMNITRIX</div>
      <div className="auth-form-wrap">
        <div className="auth-tabs" aria-label="Account access"><button type="button" disabled={busy} aria-pressed={!register} className={!register ? 'selected' : ''} onClick={() => onMode('login')}>Sign in</button><button type="button" disabled={busy} aria-pressed={register} className={register ? 'selected' : ''} onClick={() => onMode('register')}>Create account</button></div>
        <div className="auth-form-icon"><LockKeyhole size={23} /></div>
        <h2 ref={heading} tabIndex={-1}>{register ? 'Start your journey.' : 'Welcome back.'}</h2>
        <p className="auth-description">{register ? 'Create your OMNITRIX account to access your own intelligent workspace.' : 'Sign in to access your agents, tasks, and connected workspace.'}</p>
        <form onSubmit={submit} aria-busy={busy}>
          <fieldset disabled={busy}>
            {register && <label htmlFor="auth-name">Full name<input id="auth-name" name="name" autoComplete="name" required minLength={2} maxLength={100} placeholder="Your name" value={name} onChange={e => setName(e.target.value)} /></label>}
            <label htmlFor="auth-email">Email address<input id="auth-email" name="email" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} required maxLength={254} placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} /></label>
            <label htmlFor="auth-password">Password<span className="auth-password"><input id="auth-password" name="password" type={visible ? 'text' : 'password'} autoComplete={register ? 'new-password' : 'current-password'} required minLength={10} maxLength={128} aria-describedby={register ? 'password-help' : undefined} placeholder={register ? 'Create a strong password' : 'Enter your password'} value={password} onChange={e => setPassword(e.target.value)} /><button type="button" aria-label={visible ? 'Hide password' : 'Show password'} aria-pressed={visible} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18} /> : <Eye size={18} />}</button></span></label>
            {register && <><p id="password-help" className={`auth-password-help ${password.length >= 10 ? 'valid' : ''}`}><Check size={13} /> At least 10 characters</p><label htmlFor="auth-confirm">Confirm password<input id="auth-confirm" name="confirmPassword" type={visible ? 'text' : 'password'} autoComplete="new-password" required minLength={10} maxLength={128} placeholder="Re-enter your password" value={confirm} onChange={e => setConfirm(e.target.value)} /></label></>}
            {(error || sessionError) && <div className="auth-error" role="alert">{error || sessionError}</div>}
            <button className="auth-submit" type="submit">{busy ? 'Please wait…' : register ? 'Create account' : 'Sign in to OMNITRIX'}{!busy && <ArrowRight size={18} />}</button>
          </fieldset>
        </form>
        <p className="auth-switch">{register ? 'Already have an account?' : 'New to OMNITRIX?'} <button disabled={busy} onClick={() => onMode(register ? 'login' : 'register')}>{register ? 'Sign in' : 'Create an account'}</button></p>
        <div className="auth-security"><ShieldCheck size={16} /><span>Your session is secured with an HttpOnly cookie.<br />Sign out when using a shared device.</span></div>
      </div>
      <p className="auth-form-foot">OMNITRIX · Your intelligence, connected.</p>
    </section>
  </main>;
}
