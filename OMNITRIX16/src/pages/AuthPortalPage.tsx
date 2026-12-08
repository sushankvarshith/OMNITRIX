import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2, KeyRound, Lock, UserPlus } from 'lucide-react';
import { OmniCore3D } from '../components/3d/OmniCore3D';
import { useOmnitrixOS } from '../store/useOmnitrixOS';
import {
  OmniGlassPanel,
  OmniMetalButton,
  OmniStatusIndicator,
} from '../components/ui/OmniKit';

export const AuthPortalPage: React.FC<{
  mode: 'login' | 'register' | 'reset-password';
  reducedMotion?: boolean;
}> = ({ mode, reducedMotion = false }) => {
  const { identity, signIn, navigate } = useOmnitrixOS();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [activating, setActivating] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);

    if (!email.includes('@')) {
      setError('Enter a valid operator email address.');
      return;
    }

    if (mode !== 'reset-password' && password.length < 6) {
      setError('Passkey must contain at least 6 characters.');
      return;
    }

    if (mode === 'register' && name.trim().length < 2) {
      setError('Provide an operator identity name.');
      return;
    }

    setLoading(true);
    window.setTimeout(() => {
      setLoading(false);
      if (mode === 'reset-password') {
        setStatusMessage(
          `Recovery instructions queued for ${email} (Demo Workspace verification check complete).`
        );
        return;
      }

      signIn(email.trim(), mode === 'register' ? name.trim() : undefined);
      setActivating(true);
      window.setTimeout(() => {
        setActivating(false);
        navigate('/dashboard');
      }, 650);
    }, 350);
  };

  return (
    <div className="min-h-screen w-full bg-[#030506] text-[#F2F6F8] flex flex-col items-center justify-center p-4 relative overflow-hidden">
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(0, 140, 255, 0.14) 0%, rgba(3, 5, 6, 0.96) 58%, #030506 100%)',
        }}
        aria-hidden="true"
      />

      {/* Suspended Mechanical Omnitrix Core Backdrop */}
      <div className="relative z-10 flex flex-col items-center mb-4">
        <OmniCore3D
          variant="reactor"
          sizeClass="w-40 h-40"
          reducedMotion={reducedMotion}
        />
      </div>

      <OmniGlassPanel
        accent={activating ? 'lime' : 'blue'}
        className="relative z-10 w-full max-w-md p-6 space-y-4"
      >
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-base font-bold tracking-[0.18em] text-[#F2F6F8] uppercase">
              {mode === 'login'
                ? 'OMNITRIX SIGN IN'
                : mode === 'register'
                  ? 'CREATE OPERATOR ID'
                  : 'PASSKEY RECOVERY'}
            </h1>
            <p className="text-xs text-[#94A4AE] mt-0.5">
              {mode === 'login'
                ? 'Authenticate to unlock Command Center & DANER.'
                : mode === 'register'
                  ? 'Establish a new local operator session.'
                  : 'Request local identity verification reset.'}
            </p>
          </div>
          {identity.sessionState === 'expired' && (
            <OmniStatusIndicator label="Session Expired" tone="amber" />
          )}
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-[#24090B] border border-[#FF4545]/55 text-xs text-[#FFD0D0]">
            {error}
          </div>
        )}

        {statusMessage && (
          <div className="p-3 rounded-xl bg-[#081A0E] border border-[#A6FF36]/45 text-xs text-[#D8FFAA] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#A6FF36] shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}

        {activating ? (
          <div className="py-8 text-center space-y-2">
            <p className="font-display text-sm font-bold text-[#B6FF12] tracking-widest">
              CORE ACTIVATION COMPLETE
            </p>
            <p className="text-xs text-[#94A4AE]">Entering Command Center...</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3 text-xs">
            {mode === 'register' && (
              <label className="block">
                <span className="font-mono-tech text-[10px] text-[#94A4AE] uppercase">
                  Operator Name
                </span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Azmuth Prime"
                  className="mt-1 w-full h-10 px-3 rounded-xl bg-[#080C10] border border-white/15 text-[#F2F6F8]"
                />
              </label>
            )}

            <label className="block">
              <span className="font-mono-tech text-[10px] text-[#94A4AE] uppercase">Email</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="operator@omnitrix.os"
                className="mt-1 w-full h-10 px-3 rounded-xl bg-[#080C10] border border-white/15 text-[#F2F6F8]"
              />
            </label>

            {mode !== 'reset-password' && (
              <label className="block">
                <span className="font-mono-tech text-[10px] text-[#94A4AE] uppercase">
                  Passkey
                </span>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="mt-1 w-full h-10 px-3 rounded-xl bg-[#080C10] border border-white/15 text-[#F2F6F8]"
                />
              </label>
            )}

            <OmniMetalButton type="submit" variant="lime" className="w-full" loading={loading}>
              {mode === 'login' ? (
                <>
                  <Lock className="w-3.5 h-3.5" /> Authenticate & Enter
                </>
              ) : mode === 'register' ? (
                <>
                  <UserPlus className="w-3.5 h-3.5" /> Register Identity
                </>
              ) : (
                <>
                  <KeyRound className="w-3.5 h-3.5" /> Verify Recovery
                </>
              )}
            </OmniMetalButton>
          </form>
        )}

        <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-1 text-[#94A4AE] hover:text-white cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Main Dial Home
          </button>
          <div className="flex gap-3">
            {mode !== 'login' && (
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="text-[#58DFFF] hover:underline cursor-pointer"
              >
                Sign In
              </button>
            )}
            {mode !== 'register' && (
              <button
                type="button"
                onClick={() => navigate('/register')}
                className="text-[#B6FF12] hover:underline cursor-pointer"
              >
                Create Account
              </button>
            )}
            {mode !== 'reset-password' && (
              <button
                type="button"
                onClick={() => navigate('/reset-password')}
                className="text-[#94A4AE] hover:text-white cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </OmniGlassPanel>
    </div>
  );
};
