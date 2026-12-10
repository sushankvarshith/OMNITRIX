import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Cpu, Eye, EyeOff, Fingerprint, LockKeyhole, ShieldCheck, Sparkles } from 'lucide-react';
import { request } from '../services/liveApi';
import './auth.css';

type User = { id: string; name: string; email: string; isDemo?: boolean };
const AuthContext = createContext<{ user: User; signOut: () => Promise<void>; clearSession: () => void } | null>(null);
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('Authentication is required.');
  return context;
}
const authPaths = new Set(['/login', '/signin', '/register', '/reset-password']);
const logoutSignal = 'omnitrix_logout_event';

export function AuthGate({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [sessionError, setSessionError] = useState('');
  const [mode, setMode] = useState(window.location.pathname === '/register' ? 'register' : 'login');
  const generation = useRef(0);
  const initialRedirect = new URLSearchParams(window.location.search).get('redirect');
  const desiredPath = useRef(
    authPaths.has(window.location.pathname)
      ? (initialRedirect && initialRedirect.startsWith('/') && !initialRedirect.startsWith('//') ? initialRedirect : '/dashboard')
      : window.location.pathname
  );
  function route(path: string) {
    window.history.replaceState({}, '', path);
  }
  function clearSession() {
    generation.current++;
    setUser(null); setChecking(false); setMode('login'); setSessionError('');
    desiredPath.current = '/dashboard';
    route('/login');
    try { localStorage.setItem(logoutSignal, `${Date.now()}-${Math.random()}`); } catch { /* Storage may be disabled. */ }
  }
  async function verify(block = false) {
    const current = ++generation.current;
    if (block) setChecking(true);
    try {
      const identity = await request<User>('/me');
      if (current !== generation.current) return;
      if (authPaths.has(window.location.pathname)) route('/dashboard');
      setUser(identity); setSessionError('');
    } catch (error) {
      if (current !== generation.current) return;
      setUser(null);
      if ((error as any).status !== 401) setSessionError('Unable to verify your session. Check your connection and try again.');
      const register = window.location.pathname === '/register';
      setMode(register ? 'register' : 'login');
      route(`${register ? '/register' : '/login'}${window.location.search}`);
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
  if (!user) return <AccessPage mode={mode} desiredRoute={desiredPath.current} sessionError={sessionError} onMode={next => { setMode(next); setSessionError(''); route(next === 'register' ? '/register' : '/login'); }} onSuccess={identity => {
    generation.current++;
    route(desiredPath.current.startsWith('/') && !desiredPath.current.startsWith('//') ? desiredPath.current : '/dashboard');
    setUser(identity); setSessionError('');
  }} />;
  return <AuthContext.Provider value={{ user, clearSession, signOut: async () => { await request('/auth/logout', 'POST', {}); clearSession(); } }}>
    <React.Fragment key={user.id}>{children}</React.Fragment>
  </AuthContext.Provider>;
}

function AccessPage({ mode, desiredRoute, sessionError, onMode, onSuccess }: { mode: string; desiredRoute: string; sessionError: string; onMode: (mode: string) => void; onSuccess: (user: User) => void }) {
  const register = mode === 'register';
  const redirectParam = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('redirect') || '' : '';
  const isCodePartnerEntry = desiredRoute.startsWith('/agents/codepartner') || redirectParam.startsWith('/agents/codepartner') || (typeof window !== 'undefined' && window.location.pathname.startsWith('/agents/codepartner'));
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleConfigured, setGoogleConfigured] = useState<boolean | null>(null);
  const [prototypeMode, setPrototypeMode] = useState<boolean>(false);
  const [showLegal, setShowLegal] = useState<'privacy' | 'terms' | null>(null);
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    setError(''); setPassword(''); setConfirm(''); setVisible(false);
    document.title = isCodePartnerEntry ? 'Welcome to CODEPARTNER — OMNITRIX' : `${register ? 'Create account' : 'Sign in'} — OMNITRIX`;
    heading.current?.focus();
    const qs = new URLSearchParams(window.location.search);
    const oauthErr = qs.get('oauth_error');
    if (oauthErr) setError(`Google authentication failed (${oauthErr.replaceAll('_', ' ')}). Please try again.`);
    fetch('/api/v1/health')
      .then((r) => r.json())
      .then((d) => {
        setGoogleConfigured(Boolean(d?.googleOauthConfigured));
        setPrototypeMode(Boolean(d?.codepartnerPrototypeMode));
      })
      .catch(() => {
        setGoogleConfigured(false);
        setPrototypeMode(false);
      });
  }, [mode, isCodePartnerEntry]);
  async function enterDemoWorkspace(overrideEmail?: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      // Prototype mode never sends, validates, logs, or stores passwords.
      const cleanEmail = (overrideEmail || '').trim();
      const result = await request<{ user: User }>('/auth/demo-session', 'POST', cleanEmail ? { email: cleanEmail } : {});
      document.title = 'CODEPARTNER — OMNITRIX';
      onSuccess(result.user);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function startGoogleSignIn() {
    if (!googleConfigured) {
      setError('Google OAuth requires GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET on the server. Use OMNITRIX email sign-in below or configure Google OAuth credentials.');
      return;
    }
    setGoogleBusy(true);
    const target = isCodePartnerEntry ? '/agents/codepartner' : '/dashboard';
    window.location.href = `/api/v1/auth/google/start?redirect=${encodeURIComponent(target)}`;
  }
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
  if (isCodePartnerEntry) {
    const handleCodePartnerSubmit = async (e: React.FormEvent) => {
      if (prototypeMode) {
        e.preventDefault();
        await enterDemoWorkspace(email);
        return;
      }
      await submit(e);
    };
    return (
      <main className="min-h-screen w-full bg-[#080A0F] text-[#E8EDF5] flex flex-col items-center justify-center p-4 sm:p-6 relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_20%,rgba(36,91,255,0.14),transparent_55%)]" aria-hidden="true" />
        <div className="w-full max-w-[440px] rounded-2xl bg-[#11151D]/95 border border-[#252D39] backdrop-blur-xl p-6 sm:p-8 shadow-2xl relative z-10 space-y-5">
          <div className="flex flex-col items-center text-center space-y-2.5">
            <div className="relative w-16 h-16 flex items-center justify-center">
              <div className="absolute inset-0 rounded-full border border-[#245BFF]/50 animate-spin" style={{ animationDuration: '9s' }} />
              <div className="absolute inset-1.5 rounded-full border border-[#B8FF36]/40 border-dashed animate-spin" style={{ animationDuration: '6s', animationDirection: 'reverse' }} />
              <div className="w-10 h-10 rounded-xl bg-[#171E29] border border-[#245BFF]/60 flex items-center justify-center text-[#B8FF36] font-mono font-bold text-sm">&lt;/&gt;</div>
            </div>
            <span className="text-[10px] font-mono tracking-[0.25em] uppercase text-[#8490A3]">OMNITRIX · CODEPARTNER</span>
            <h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold tracking-tight text-[#E8EDF5] focus:outline-none">Welcome to CODEPARTNER</h1>
            <p className="text-xs text-[#8490A3]">Your intelligent development workspace.</p>
            <p className="text-[11px] font-mono text-[#B8FF36]/90">Your Code. Your Vision. Your AI Partner.</p>
            {prototypeMode && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#245BFF]/15 border border-[#245BFF]/40 text-[10px] font-mono text-[#E8EDF5]">
                Prototype Demo Mode · No credentials stored
              </span>
            )}
          </div>

          <form onSubmit={handleCodePartnerSubmit} className="space-y-3" aria-busy={busy}>
            {!prototypeMode && register && (
              <input aria-label="Full name" required minLength={2} maxLength={100} placeholder="Full name" value={name} onChange={e => setName(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#080A0F] border border-[#252D39] text-sm text-[#E8EDF5] focus:outline-none focus:border-[#245BFF]" />
            )}
            <input
              aria-label="Email address"
              type={prototypeMode ? 'text' : 'email'}
              required={!prototypeMode}
              maxLength={254}
              placeholder={prototypeMode ? 'demo@codepartner.local (optional)' : 'you@example.com'}
              value={email}
              onChange={e => setEmail(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#080A0F] border border-[#252D39] text-sm text-[#E8EDF5] focus:outline-none focus:border-[#245BFF]"
            />
            <div className="relative">
              <input
                aria-label="Password"
                type={visible ? 'text' : 'password'}
                required={!prototypeMode}
                minLength={prototypeMode ? undefined : 10}
                maxLength={128}
                placeholder={prototypeMode ? 'Demo access (not verified or stored)' : 'Password (min 10 chars)'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                className="w-full h-10 pl-3 pr-10 rounded-lg bg-[#080A0F] border border-[#252D39] text-sm text-[#E8EDF5] focus:outline-none focus:border-[#245BFF]"
              />
              <button
                type="button"
                aria-label={visible ? 'Hide password' : 'Show password'}
                onClick={() => setVisible(v => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8490A3] hover:text-[#E8EDF5] cursor-pointer"
              >
                {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {!prototypeMode && register && (
              <input aria-label="Confirm password" type={visible ? 'text' : 'password'} required minLength={10} maxLength={128} placeholder="Confirm password" value={confirm} onChange={e => setConfirm(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#080A0F] border border-[#252D39] text-sm text-[#E8EDF5] focus:outline-none focus:border-[#245BFF]" />
            )}
            {(error || sessionError) && <div className="text-xs text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-lg px-3 py-2" role="alert">{error || sessionError}</div>}
            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <button type="submit" disabled={busy} className="flex-1 h-10 rounded-xl bg-[#245BFF] hover:bg-[#1E4FE0] text-white font-semibold text-sm cursor-pointer disabled:opacity-60">
                {busy ? 'Entering…' : prototypeMode ? 'Sign In' : register ? 'Create Account' : 'Sign In'}
              </button>
              {prototypeMode && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void enterDemoWorkspace()}
                  className="flex-1 h-10 rounded-xl bg-[#B8FF36] hover:bg-[#c8ff62] text-[#080A0F] font-semibold text-sm cursor-pointer disabled:opacity-60"
                >
                  Continue to Demo
                </button>
              )}
            </div>
          </form>

          <button
            type="button"
            disabled={googleBusy || busy || (prototypeMode && !googleConfigured)}
            onClick={startGoogleSignIn}
            className="w-full h-10 rounded-xl bg-[#171E29] hover:bg-[#1D2634] border border-[#252D39] text-[#E8EDF5] font-medium text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.7 12.3c0-.8-.1-1.6-.2-2.4H12v4.6h6.6c-.3 1.5-1.1 2.8-2.4 3.6v3h3.9c2.3-2.1 3.6-5.2 3.6-8.8z"/><path fill="#34A853" d="M12 24c3.3 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.2 0-5.9-2.1-6.8-5H1.1v3.1C3.1 21.3 7.2 24 12 24z"/><path fill="#FBBC05" d="M5.2 14.3c-.2-.7-.4-1.5-.4-2.3s.1-1.6.4-2.3V6.6H1.1C.4 8.2 0 10 0 12s.4 3.8 1.1 5.4l4.1-3.1z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.4.6 4.6 1.8l3.5-3.5C18 1.1 15.3 0 12 0 7.2 0 3.1 2.7 1.1 6.6l4.1 3.1c.9-2.9 3.6-4.9 6.8-4.9z"/></svg>
            {googleBusy
              ? 'Redirecting to Google…'
              : googleConfigured === false
                ? 'Continue with Google (Unavailable in prototype mode)'
                : 'Continue with Google'}
          </button>

          <div className="flex items-center justify-between text-[11px] text-[#8490A3] pt-1">
            {!prototypeMode ? (
              <button type="button" onClick={() => onMode(register ? 'login' : 'register')} className="hover:text-[#E8EDF5] underline cursor-pointer">
                {register ? 'Already have an account? Sign in' : 'New here? Create account'}
              </button>
            ) : (
              <span className="text-[10px] font-mono text-[#8490A3]">Demo workspace session</span>
            )}
            <button type="button" onClick={() => { window.history.replaceState({}, '', '/'); window.location.href = '/'; }} className="hover:text-[#B8FF36] cursor-pointer">
              Return to OMNITRIX
            </button>
          </div>
          <div className="flex items-center justify-center gap-4 text-[10px] text-[#8490A3] border-t border-[#252D39] pt-3">
            <button type="button" onClick={() => setShowLegal('privacy')} className="hover:text-[#E8EDF5] cursor-pointer">Privacy Policy</button>
            <button type="button" onClick={() => setShowLegal('terms')} className="hover:text-[#E8EDF5] cursor-pointer">Terms of Service</button>
          </div>
          {showLegal && (
            <div className="text-[11px] text-[#8490A3] bg-[#171E29] border border-[#252D39] rounded-lg p-3 space-y-1">
              <div className="flex justify-between text-[#E8EDF5] font-semibold">
                <span>{showLegal === 'privacy' ? 'Privacy Policy' : 'Terms of Service'}</span>
                <button type="button" onClick={() => setShowLegal(null)} className="text-xs cursor-pointer">Close</button>
              </div>
              <p>{showLegal === 'privacy' ? 'Projects, conversations, and optional encrypted provider keys are strictly isolated per user account with HttpOnly session cookies.' : 'Workspace code executes inside isolated per-project directories subject to server quotas and safety policies.'}</p>
            </div>
          )}
        </div>
      </main>
    );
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
