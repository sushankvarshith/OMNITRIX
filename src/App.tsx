import React, { useCallback, useEffect, useRef, useState } from 'react';
const LiveWorkspace = React.lazy(() => import('./pages/LiveWorkspace').then(module => ({ default: module.LiveWorkspace })));
import { request } from './services/liveApi';
import { omnitrixApi } from './services/omnitrixApi';
import { AuthGate, useAuth } from './auth/AuthGate';
import { AgentLifecycleProvider, useAgentLifecycle } from './store/AgentLifecycle';
import { DanerProvider } from './store/DanerContext';
import { ScreenixIndicator } from './screenix/Indicator';
import {
  Battery,
  BatteryCharging,
  Sun,
  User,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { AmbientBackdrop } from './components/AmbientBackdrop';
import { LeftFeaturesPanel } from './components/LeftFeaturesPanel';
import { OmnitrixDial } from './components/OmnitrixDial';
import { OmnitrixHourglassIcon } from './components/OmnitrixIcons';
import { RightAiPanel, type AiChatMessage } from './components/RightAiPanel';
import { AlienDatabaseView } from './components/sections/AlienDatabaseView';
import { DnaScannerView } from './components/sections/DnaScannerView';
import { GalleryView } from './components/sections/GalleryView';
import { GamesView } from './components/sections/GamesView';
import { OmnitrixAiConsoleView } from './components/sections/OmnitrixAiConsoleView';
import { SectionModalShell } from './components/sections/SectionModalShell';
import { SettingsView, type OmnitrixSettings } from './components/sections/SettingsView';
import { TransformationsView } from './components/sections/TransformationsView';
import { OmniToastProvider } from './components/ui/OmniKit';
import {
  ALIEN_SPECIES,
  OMNITRIX_OPTIONS,
  type OmnitrixDialId,
  type OmnitrixDialOption,
  type OmnitrixSectionId,
} from './data/omnitrixData';
import { OmnitrixOSProvider, useOmnitrixOS } from './store/useOmnitrixOS';
import type { OsRoute } from './types/os';
import { soundEngine } from './utils/soundEngine';

const DEFAULT_SETTINGS: OmnitrixSettings = {
  soundEnabled: false, // Muted by default per OS audio specification; user can unmute anytime
  volume: 0.35,
  glowIntensity: 1.0,
  sensitivity: 1.0,
  autoSnap: true,
  is3DMode: true,
  reducedMotion: false,
};

type TopNavItem =
  | { kind: 'home'; label: string }
  | { kind: 'section'; id: OmnitrixSectionId; label: string }
  | { kind: 'os'; route: OsRoute; label: string };

const TOP_NAV_LINKS: TopNavItem[] = [
  { kind: 'home', label: 'Home' },
  { kind: 'os', route: '/dashboard', label: 'Command Center' },
  { kind: 'os', route: '/delegator', label: 'DELEGATOR' },
  { kind: 'os', route: '/daner', label: 'DANER' },
  { kind: 'os', route: '/studio', label: 'Agent Studio' },
  { kind: 'os', route: '/dashboard', label: 'Dashboard' },
  { kind: 'os', route: '/chat', label: 'Voice AI' },
];

function OmnitrixRootShell() {
  const { route, navigate, recordMeasuredUsage } = useOmnitrixOS();
  const { user, signOut } = useAuth();
  const { activateBuiltin } = useAgentLifecycle();
  const identity = { ...user, authenticated: true };

  const [settings, setSettings] = useState<OmnitrixSettings>(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    return { ...DEFAULT_SETTINGS, reducedMotion: Boolean(prefersReduced) };
  });

  const [activeDialOptionId, setActiveDialOptionId] =
    useState<OmnitrixDialId>('daner');
  const [openSectionId, setOpenSectionId] = useState<OmnitrixSectionId | null>(null);
  const [dialTargetRequest, setDialTargetRequest] =
    useState<OmnitrixDialId | null>(null);
  const [flashSettleKey, setFlashSettleKey] = useState<number>(0);
  const [transformAlienId, setTransformAlienId] = useState<string>(ALIEN_SPECIES[0].id);

  // Mobile/Tablet drawer tab when below lg breakpoint
  const [mobilePanelTab, setMobilePanelTab] = useState<'features' | 'ai'>('ai');
  const [showProfilePopover, setShowProfilePopover] = useState(false);
  const profilePopoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showProfilePopover) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !profilePopoverRef.current?.contains(event.target)) {
        setShowProfilePopover(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowProfilePopover(false);
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [showProfilePopover]);

  // Real connectivity & power state
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [batteryLevel, setBatteryLevel] = useState<number>(93);
  const [batteryCharging, setBatteryCharging] = useState<boolean>(true);

  // Homepage AI conversation state
  const [messages, setMessages] = useState<AiChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Welcome to the Omnitrix. Ask about any alien species, DNA matrix, or destination.',
    },
  ]);
  const [isAiThinking, setIsAiThinking] = useState(false);
  const [homeConversationId, setHomeConversationId] = useState('');

  // Sync sound engine with settings
  useEffect(() => {
    soundEngine.enabled = settings.soundEnabled;
    soundEngine.volume = settings.volume;
  }, [settings.soundEnabled, settings.volume]);

  // Monitor live network & battery telemetry
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{
        level: number;
        charging: boolean;
        addEventListener: (ev: string, fn: () => void) => void;
        removeEventListener: (ev: string, fn: () => void) => void;
      }>;
    };

    let cleanupBattery: (() => void) | undefined;
    if (nav.getBattery) {
      nav
        .getBattery()
        .then((bat) => {
          const syncBat = () => {
            setBatteryLevel(Math.round(bat.level * 100));
            setBatteryCharging(bat.charging);
          };
          syncBat();
          bat.addEventListener('levelchange', syncBat);
          bat.addEventListener('chargingchange', syncBat);
          cleanupBattery = () => {
            bat.removeEventListener('levelchange', syncBat);
            bat.removeEventListener('chargingchange', syncBat);
          };
        })
        .catch(() => undefined);
    }

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      cleanupBattery?.();
    };
  }, []);

  const handleSendAiMessage = useCallback(
    async (promptText: string) => {
      const userMsg: AiChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: promptText,
      };
      setMessages((prev) => [...prev, userMsg]);
      setIsAiThinking(true);
      const started = Date.now();

      try {
        const conversationId = homeConversationId || (await request('/conversations', 'POST', {})).id;
        setHomeConversationId(conversationId);
        const conversation = await request(`/conversations/${conversationId}/messages`, 'POST', { text: promptText });
        const data = { reply: conversation.messages.at(-1).text as string };

        recordMeasuredUsage(
          Math.ceil((promptText.length + data.reply.length) / 4),
          Date.now() - started
        );

        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: data.reply!,
          },
        ]);
        soundEngine.playHover();
      } catch (err: unknown) {
        const errorText =
          err instanceof Error ? err.message : 'Unable to reach Omnitrix AI core.';
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'assistant',
            text: errorText,
            isError: true,
          },
        ]);
      } finally {
        setIsAiThinking(false);
      }
    },
    [homeConversationId, recordMeasuredUsage]
  );

  const handleSelectFeature = useCallback(
    (sectionId: OmnitrixSectionId, launchImmediately = false) => {
      if (launchImmediately) {
        soundEngine.playSelect();
        setOpenSectionId(sectionId);
      }
    },
    []
  );

  const handleConfirmDialOption = useCallback(
    (option: OmnitrixDialOption) => {
      setFlashSettleKey((k) => k + 1);
      navigate(option.route);
    },
    [navigate]
  );

  useEffect(() => {
    if (!flashSettleKey) return;
    const t = window.setTimeout(() => setFlashSettleKey(0), 460);
    return () => window.clearTimeout(t);
  }, [flashSettleKey]);

  // HOMEPAGE (/) — Preserved 100% visually identically with seamless OS connections
  const activeSectionMeta =
    OMNITRIX_OPTIONS.find((o) => o.id === openSectionId) ?? null;

  return (
    <div className="relative min-h-screen w-full flex flex-col justify-between overflow-x-hidden text-white">
      {/* Cosmic Deep Space Backdrop, Obsidian Crystal Terrain & Armored Pedestal */}
      <AmbientBackdrop
        glowIntensity={settings.glowIntensity}
        reducedMotion={settings.reducedMotion}
      />

      {/* TOP NAVIGATION */}
      <header className="relative z-30 w-full max-w-[1440px] mx-auto px-4 sm:px-8 pt-4 sm:pt-6 flex items-center justify-between gap-4">
        <a className="omni-skip" href="#dial-main" onClick={e => { e.preventDefault(); document.getElementById('dial-main')?.focus(); }}>Skip to Omnitrix dial</a>
        {/* Top Left: OMNITRIX Logo Capsule */}
        <button
          type="button"
          onClick={() => {
            soundEngine.playTick();
            setOpenSectionId(null);
            setShowProfilePopover(false);
          }}
          className="omni-capsule flex items-center gap-3 px-4 py-2 rounded-full hover:border-[#B7FF00]/65 transition-all cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B7FF00]"
        >
          <span className="w-8 h-8 rounded-full bg-[#07111F] border border-[#B7FF00]/80 flex items-center justify-center text-[#B7FF00] shadow-[0_0_14px_rgba(183,255,0,0.48)]">
            <OmnitrixHourglassIcon className="w-5 h-5" />
          </span>
          <span className="text-left leading-none">
            <span className="block font-display text-sm sm:text-base font-bold tracking-[0.22em] text-white">
              OMNITRIX
            </span>
            <span className="block font-display text-[9px] tracking-[0.34em] text-[#B7FF00] mt-1">
              INTERFACE
            </span>
          </span>
        </button>

        {/* Top Center: Clean Single-Line Navigation Links */}
        <nav
          aria-label="Primary navigation"
          className="hidden xl:flex items-center gap-7 text-[13px] font-medium"
        >
          {TOP_NAV_LINKS.map((item) => {
            const isActive =
              item.kind === 'home'
                ? openSectionId === null
                : item.kind === 'section'
                  ? openSectionId === item.id
                  : false;
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  soundEngine.playTick();
                  setShowProfilePopover(false);
                  if (item.kind === 'home') {
                    setOpenSectionId(null);
                  } else if (item.kind === 'os') {
                    navigate(item.route);
                  } else {
                    handleSelectFeature(item.id, true);
                  }
                }}
                className={`relative py-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B7FF00] ${
                  isActive
                    ? 'text-[#B7FF00] font-semibold'
                    : 'text-[#DCE6F5] hover:text-white'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    className="absolute left-0 right-0 -bottom-0.5 h-[2px] rounded-full bg-[#B7FF00] shadow-[0_0_8px_#B7FF00]"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Top Right: Sound Toggle, Visual Settings, Profile Icon */}
        <div ref={profilePopoverRef} className="relative z-[70] flex items-center shrink-0">
          <div className="omni-capsule flex items-center px-2 py-1.5 rounded-full">
            <button
              type="button"
              onClick={() => {
                const next = !settings.soundEnabled;
                setSettings((s) => ({ ...s, soundEnabled: next }));
                if (next) {
                  soundEngine.enabled = true;
                  soundEngine.playTick();
                }
              }}
              aria-label={settings.soundEnabled ? 'Mute interface audio' : 'Enable interface audio'}
              title={settings.soundEnabled ? 'Sound On' : 'Sound Muted'}
              className={`p-2 rounded-full transition-colors cursor-pointer ${
                settings.soundEnabled
                  ? 'text-[#E6EFFC] hover:text-[#B7FF00]'
                  : 'text-[#6D819E] hover:text-white'
              }`}
            >
              {settings.soundEnabled ? (
                <Volume2 className="w-4 h-4" />
              ) : (
                <VolumeX className="w-4 h-4" />
              )}
            </button>

            <span className="w-[1px] h-4 bg-white/15 mx-1" aria-hidden="true" />

            <button
              type="button"
              onClick={() => {
                soundEngine.playTick();
                setShowProfilePopover(false);
                setOpenSectionId('settings');
              }}
              aria-label="Open visual and core settings"
              title="Visual Settings"
              className="p-2 rounded-full text-[#E6EFFC] hover:text-[#B7FF00] transition-colors cursor-pointer"
            >
              <Sun className="w-4 h-4" />
            </button>

            <span className="w-[1px] h-4 bg-white/15 mx-1" aria-hidden="true" />

            <button
              type="button"
              onClick={() => {
                soundEngine.playTick();
                setShowProfilePopover((v) => !v);
              }}
              aria-label="Toggle wielder profile"
              aria-expanded={showProfilePopover}
              aria-haspopup="dialog"
              aria-controls="wielder-profile-popover"
              title="Wielder Profile & OS Hub"
              className={`p-2 rounded-full transition-colors cursor-pointer ${
                showProfilePopover ? 'text-[#B7FF00]' : 'text-[#E6EFFC] hover:text-[#B7FF00]'
              }`}
            >
              <User className="w-4 h-4" />
            </button>
          </div>

          {/* Wielder Profile & OS Subsystem Popover */}
          {showProfilePopover && (
            <div id="wielder-profile-popover" role="dialog" aria-label="Wielder profile and workspace navigation" className="omni-glass-panel absolute right-0 top-full mt-2 w-[min(18rem,calc(100vw-2rem))] rounded-2xl p-4 z-[80] max-h-[calc(100vh-6rem)] overflow-y-auto">
              <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-full bg-[#09162B] border border-[#B7FF00]/70 flex items-center justify-center text-[#B7FF00]">
                    <OmnitrixHourglassIcon className="w-5 h-5" />
                  </span>
                  <div>
                    <p className="font-display text-xs font-bold text-white tracking-wider">
                      {identity.name.toUpperCase()}
                    </p>
                    <p className="text-[11px] font-mono-tech text-[#B7FF00]">
                      {identity.authenticated ? 'DNA Lock Verified' : 'Guest Session'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowProfilePopover(false)}
                  aria-label="Close profile"
                  className="p-1 text-[#8EA4C4] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-1.5 text-[11px]">
                <button type="button" className="col-span-2 px-2.5 py-2 rounded-lg border border-white/20 text-left text-[#B7FF00]" onClick={() => { void signOut().catch(() => window.alert('Sign out failed. Please check your connection and try again.')); }}>Sign out of your account</button>
                {(
                  [
                    ['/dashboard', 'Command Center'],
                    ['/daner', 'DANER AI'],
                    ['/chat', 'Main Chatbot'],
                    ['/studio', 'Agent Studio'],
                    ['/explore', 'Explore Agents'],
                    ['/my-agents', 'My Agents'],
                    ['/runtime', 'Runtime'],
                    ['/packages', 'Packages'],
                    ['/tasks', 'Task Center'],
                    ['/integrations', 'Integrations'],
                    ['/analytics', 'Analytics'],
                    ['/settings', 'OS Settings'],
                    ['/login', 'Auth Portal'],
                  ] as [OsRoute, string][]
                ).map(([r, label]) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      setShowProfilePopover(false);
                      navigate(r);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#081224]/90 border border-white/10 hover:border-[#B7FF00] text-left text-[#DCE7F9] hover:text-[#B7FF00] cursor-pointer truncate"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </header>

      {/* MAIN HERO INTERFACE */}
      <main id="dial-main" tabIndex={-1} className="relative z-20 flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-8 py-4 lg:py-0 flex flex-col justify-center">
        <h1 className="sr-only">Omnitrix agent selection and workspace navigation</h1>
        <div className="grid grid-cols-1 lg:grid-cols-[276px_1fr_298px] xl:grid-cols-[302px_1fr_326px] items-center gap-6 xl:gap-10">
          {/* Desktop Left Features Panel */}
          <div className="hidden lg:block">
            <LeftFeaturesPanel
              onNavigate={navigate}
              activeRoute={route}
            />
          </div>

          {/* Centerpiece: Radial Omnitrix Selection Mechanism */}
          <div className="flex flex-col items-center justify-center py-2">
            <OmnitrixDial
              activeOptionId={activeDialOptionId}
              onActiveOptionChange={setActiveDialOptionId}
              onConfirmOption={handleConfirmDialOption}
              onPrepareOption={async (option) => {
                if (option.id !== 'my-agents') {
                  if (option.id === 'daner' && typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('daner-dial-activate'));
                  }
                  await activateBuiltin(option.id);
                }
                if (option.id === 'daner') {
                  // Start backend immediately; wait briefly so warm starts confirm cleanly without blocking cold UI
                  await Promise.race([
                    omnitrixApi.ensureDanerRunning(),
                    new Promise<void>((resolve) => window.setTimeout(resolve, 2500)),
                  ]);
                } else if (option.id === 'codepartner') {
                  await Promise.race([
                    omnitrixApi.ensureCodePartnerRunning(),
                    new Promise<void>((resolve) => window.setTimeout(resolve, 2500)),
                  ]);
                }
              }}
              is3DMode={settings.is3DMode}
              glowIntensity={settings.glowIntensity}
              sensitivity={settings.sensitivity}
              autoSnap={settings.autoSnap}
              reducedMotion={settings.reducedMotion}
              externalTargetId={dialTargetRequest}
              onExternalTargetHandled={() => setDialTargetRequest(null)}
            />
          </div>

          {/* Desktop Right AI Panel */}
          <div className="hidden lg:block">
            <RightAiPanel
              messages={messages}
              isThinking={isAiThinking}
              onSendMessage={handleSendAiMessage}
              onExpandConsole={() => {
                navigate('/daner');
              }}
              glowIntensity={settings.glowIntensity}
            />
          </div>
        </div>

        {/* Tablet & Mobile Accessible Panels */}
        <div className="lg:hidden mt-6 max-w-xl w-full mx-auto">
          <div className="flex items-center gap-1 p-1 rounded-full bg-[#070E1B]/90 border border-[#006BFF]/30 mb-3">
            <button
              type="button"
              onClick={() => {
                soundEngine.playTick();
                setMobilePanelTab('ai');
              }}
              className={`flex-1 py-2 rounded-full text-xs font-display tracking-wider uppercase transition-colors cursor-pointer ${
                mobilePanelTab === 'ai'
                  ? 'bg-[#B7FF00] text-[#030407] font-bold'
                  : 'text-[#9FB3CE] hover:text-white'
              }`}
            >
              Omnitrix AI
            </button>
            <button
              type="button"
              onClick={() => {
                soundEngine.playTick();
                setMobilePanelTab('features');
              }}
              className={`flex-1 py-2 rounded-full text-xs font-display tracking-wider uppercase transition-colors cursor-pointer ${
                mobilePanelTab === 'features'
                  ? 'bg-[#B7FF00] text-[#030407] font-bold'
                  : 'text-[#9FB3CE] hover:text-white'
              }`}
            >
              Features
            </button>
          </div>

          {mobilePanelTab === 'ai' ? (
            <RightAiPanel
              messages={messages}
              isThinking={isAiThinking}
              onSendMessage={handleSendAiMessage}
              onExpandConsole={() => {
                navigate('/daner');
              }}
              glowIntensity={settings.glowIntensity}
            />
          ) : (
            <LeftFeaturesPanel
              onNavigate={navigate}
              activeRoute={route}
            />
          )}
        </div>
      </main>

      {/* BOTTOM STATUS BAR */}
      <footer className="relative z-20 w-full max-w-[1440px] mx-auto px-4 sm:px-8 pb-4 sm:pb-6 pt-3 flex items-center justify-between gap-3">
        {/* Bottom Left: SYSTEM ONLINE (Opens OS Command Center) */}
        <button
          type="button"
          onClick={() => {
            soundEngine.playSelect();
            navigate('/dashboard');
          }}
          title="Enter OMNITRIX Command Center"
          className="omni-capsule inline-flex items-center gap-2.5 px-4 py-2 rounded-full shrink-0 hover:border-[#B7FF00]/65 transition-all cursor-pointer"
        >
          <span
            className="w-2 h-2 rounded-full bg-[#B7FF00] shadow-[0_0_10px_#B7FF00]"
            aria-hidden="true"
          />
          <span className="font-display text-[11px] font-semibold tracking-[0.22em] text-[#E6EFFC] uppercase whitespace-nowrap">
            SYSTEM ONLINE
          </span>
        </button>

        {/* Bottom Center Instruction Rule */}
        <div className="hidden md:flex items-center gap-3 max-w-[540px] flex-1 justify-center">
          <span className="h-[1.5px] w-10 rounded-full bg-[#B7FF00]/85 shadow-[0_0_8px_rgba(183,255,0,0.6)]" />
          <p className="text-[10px] font-display tracking-[0.16em] text-[#C6D6EC] uppercase whitespace-nowrap truncate">
            DRAG ORBITAL RING TO ROTATE · CLICK BOTTOM TRIANGLE TO ENGAGE
          </p>
          <span className="h-[1.5px] w-10 rounded-full bg-[#B7FF00]/85 shadow-[0_0_8px_rgba(183,255,0,0.6)]" />
        </div>

        {/* Bottom Right: Network Connectivity & Power Status */}
        <div className="omni-capsule inline-flex items-center gap-3 px-4 py-2 rounded-full shrink-0">
          <span
            className="inline-flex items-center gap-1.5 text-xs font-mono-tech text-[#B7FF00]"
            title={isOnline ? 'Galactic Network Connected' : 'Offline Mode'}
          >
            {isOnline ? (
              <Wifi className="w-4 h-4 text-[#B7FF00]" />
            ) : (
              <WifiOff className="w-4 h-4 text-rose-400" />
            )}
            <span className="hidden sm:inline text-[11px] text-[#DCE7F9]">
              {isOnline ? 'LINKED' : 'OFFLINE'}
            </span>
          </span>

          <span className="w-[1px] h-4 bg-white/15" aria-hidden="true" />

          <span
            className="inline-flex items-center gap-1.5 text-xs font-mono-tech text-[#B7FF00]"
            title={`Core Power ${batteryLevel}%`}
          >
            {batteryCharging ? (
              <BatteryCharging className="w-4 h-4 text-[#B7FF00]" />
            ) : (
              <Battery className="w-4 h-4 text-[#B7FF00]" />
            )}
            <span className="text-[11px] text-[#DCE7F9]">{batteryLevel}%</span>
          </span>
        </div>
      </footer>

      {/* ACTIVE MODULE WORKSPACE OVERLAY (7 Original Radial Modes Preserved) */}
      {activeSectionMeta && (
        <SectionModalShell
          option={activeSectionMeta}
          onClose={() => setOpenSectionId(null)}
        >
          {openSectionId === 'alien-database' && (
            <AlienDatabaseView
              onStartTransformation={(alienId) => {
                setTransformAlienId(alienId);
                setOpenSectionId('transformations');
              }}
            />
          )}
          {openSectionId === 'transformations' && (
            <TransformationsView initialAlienId={transformAlienId} />
          )}
          {openSectionId === 'omnitrix-ai' && (
            <OmnitrixAiConsoleView
              messages={messages}
              isThinking={isAiThinking}
              onSendMessage={handleSendAiMessage}
              glowIntensity={settings.glowIntensity}
            />
          )}
          {openSectionId === 'dna-scanner' && <DnaScannerView />}
          {openSectionId === 'games' && <GamesView />}
          {openSectionId === 'gallery' && <GalleryView />}
          {openSectionId === 'settings' && (
            <SettingsView
              settings={settings}
              onChange={setSettings}
              onReset={() => setSettings(DEFAULT_SETTINGS)}
            />
          )}
        </SectionModalShell>
      )}
    </div>
  );
}

function RoutedWorkspace() {
  const { route } = useOmnitrixOS();
  return route === '/' ? <OmnitrixRootShell /> : <React.Suspense fallback={<div className="auth-screen auth-loading" role="status"><p>Loading workspace…</p></div>}><LiveWorkspace /></React.Suspense>;
}

export default function App() {
  return (
    <AuthGate>
    <AgentLifecycleProvider>
    <OmnitrixOSProvider>
      <OmniToastProvider>
        <DanerProvider>
          <RoutedWorkspace />
          <ScreenixIndicator />
        </DanerProvider>
      </OmniToastProvider>
    </OmnitrixOSProvider>
    </AgentLifecycleProvider>
    </AuthGate>
  );
}
