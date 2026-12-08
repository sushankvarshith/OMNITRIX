import React, { useMemo, useState } from 'react';
import {
  Activity,
  AudioLines,
  Bell,
  Box,
  ChevronRight,
  Compass,
  Cpu,
  Database,
  FileText,
  Home,
  LayoutDashboard,
  Link2,
  LineChart,
  Lock,
  MessageSquare,
  MonitorSmartphone,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Search,
  Settings,
  Sparkles,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useOmnitrixOS } from '../../store/useOmnitrixOS';
import type { OsRoute } from '../../types/os';
import { soundEngine } from '../../utils/soundEngine';
import { OmnitrixHourglassIcon } from '../OmnitrixIcons';
import {
  OmniGlassPanel,
  OmniIconButton,
  OmniMetalButton,
  OmniSearch,
  OmniStatusIndicator,
} from '../ui/OmniKit';

export interface SubsystemMeta {
  route: OsRoute;
  label: string;
  shortLabel: string;
  group: 'Core' | 'Intelligence' | 'Operations' | 'System';
  icon: React.ReactNode;
}

export const OS_SUBSYSTEMS: SubsystemMeta[] = [
  { route: '/dashboard', label: 'Command Center', shortLabel: 'Command', group: 'Core', icon: <LayoutDashboard className="w-4 h-4" /> },
  { route: '/daner', label: 'DANER Assistant', shortLabel: 'DANER', group: 'Core', icon: <AudioLines className="w-4 h-4" /> },
  { route: '/chat', label: 'Main Chatbot', shortLabel: 'Chatbot', group: 'Core', icon: <MessageSquare className="w-4 h-4" /> },
  { route: '/studio', label: 'Agent Creation Studio', shortLabel: 'Studio', group: 'Core', icon: <Sparkles className="w-4 h-4" /> },
  { route: '/explore', label: 'Explore Agents', shortLabel: 'Explore', group: 'Intelligence', icon: <Compass className="w-4 h-4" /> },
  { route: '/my-agents', label: 'My Agents Vault', shortLabel: 'My Agents', group: 'Intelligence', icon: <Database className="w-4 h-4" /> },
  { route: '/runtime', label: 'Runtime & Devices', shortLabel: 'Runtime', group: 'Operations', icon: <MonitorSmartphone className="w-4 h-4" /> },
  { route: '/packages', label: 'Package Center', shortLabel: 'Packages', group: 'Operations', icon: <Box className="w-4 h-4" /> },
  { route: '/tasks', label: 'Task Center', shortLabel: 'Tasks', group: 'Operations', icon: <Activity className="w-4 h-4" /> },
  { route: '/integrations', label: 'Integrations', shortLabel: 'Integrations', group: 'System', icon: <Link2 className="w-4 h-4" /> },
  { route: '/knowledge', label: 'Knowledge Vault', shortLabel: 'Knowledge', group: 'System', icon: <FileText className="w-4 h-4" /> },
  { route: '/analytics', label: 'Analytics & Audit', shortLabel: 'Analytics', group: 'System', icon: <LineChart className="w-4 h-4" /> },
  { route: '/settings', label: 'Settings & Security', shortLabel: 'Settings', group: 'System', icon: <Settings className="w-4 h-4" /> },
];

const ROUTE_LABELS: Record<OsRoute, { title: string; parent?: string }> = {
  '/': { title: 'Omnitrix Dial' },
  '/dashboard': { title: 'Command Center' },
  '/daner': { title: 'DANER Action Intelligence' },
  '/chat': { title: 'Main Chatbot' },
  '/studio': { title: 'Agent Creation Studio' },
  '/explore': { title: 'Explore Agents' },
  '/agents/research': { title: 'Deep Research Workspace', parent: 'Explore Agents' },
  '/agents/tutor': { title: 'Smart Tutor Workspace', parent: 'Explore Agents' },
  '/agents/observer': { title: 'Smart Screen Observer', parent: 'Explore Agents' },
  '/agents/call-receiver': { title: 'AI Call Receiver', parent: 'Explore Agents' },
  '/my-agents': { title: 'My Agents Vault' },
  '/runtime': { title: 'Omnitrix Runtime' },
  '/devices': { title: 'Device Center' },
  '/packages': { title: 'Package & Deployment Center' },
  '/tasks': { title: 'Task Execution Monitor' },
  '/integrations': { title: 'Integrations Hub' },
  '/knowledge': { title: 'Knowledge & Files Vault' },
  '/analytics': { title: 'Analytics & Audit' },
  '/settings': { title: 'Settings & Security' },
  '/login': { title: 'Wielder Sign In' },
  '/register': { title: 'Create Identity' },
  '/reset-password': { title: 'Recovery Sequence' },
};

interface OmnitrixWorkspaceShellProps {
  soundEnabled: boolean;
  onToggleSound: () => void;
  contextTitle?: string;
  contextContent?: React.ReactNode;
  children: React.ReactNode;
}

export const OmnitrixWorkspaceShell: React.FC<OmnitrixWorkspaceShellProps> = ({
  soundEnabled,
  onToggleSound,
  contextTitle = 'System Inspector',
  contextContent,
  children,
}) => {
  const {
    route,
    selectedAgentId,
    navigate,
    geminiConfigured,
    executionMode,
    setExecutionMode,
    tasks,
    devices,
    agents,
    auditEvents,
    identity,
    signOut,
  } = useOmnitrixOS();

  const [railExpanded, setRailExpanded] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [miniDialOpen, setMiniDialOpen] = useState(false);

  const meta = ROUTE_LABELS[route] ?? { title: 'Workspace' };
  const activeTaskCount = tasks.filter((t) => t.status === 'Active' || t.status === 'Queued').length;
  const pendingApprovals = tasks.filter((t) => t.status === 'Awaiting Approval').length;
  const connectedLocalDevices = devices.filter((d) => d.online && d.isDemoNode).length;

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return { subsystems: OS_SUBSYSTEMS.slice(0, 6), agents: agents.slice(0, 3) };
    return {
      subsystems: OS_SUBSYSTEMS.filter((s) => s.label.toLowerCase().includes(q)),
      agents: agents.filter(
        (a) => a.name.toLowerCase().includes(q) || a.description.toLowerCase().includes(q)
      ),
    };
  }, [agents, searchQuery]);

  return (
    <div className="min-h-screen w-full bg-[#030506] text-[#F2F6F8] flex flex-col">
      {/* Ambient subtle depth glow (95% obsidian/gunmetal discipline) */}
      <div
        className="fixed inset-0 pointer-events-none z-0"
        style={{
          background:
            'radial-gradient(ellipse 70% 45% at 50% 0%, rgba(0, 140, 255, 0.08) 0%, rgba(3, 5, 6, 0.96) 62%, #030506 100%)',
        }}
        aria-hidden="true"
      />

      {/* TOP SYSTEM BAR */}
      <header className="sticky top-0 z-40 px-3 sm:px-5 pt-3">
        <div className="omni-capsule rounded-2xl px-3.5 py-2 flex items-center justify-between gap-3">
          {/* Left Brand + Home Dial Return + Breadcrumb */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                soundEngine.playSelect();
                navigate('/');
              }}
              title="Return to Main Omnitrix Radial Interface"
              className="flex items-center gap-2.5 pr-2.5 border-r border-white/12 cursor-pointer hover:opacity-90 shrink-0"
            >
              <span className="w-8 h-8 rounded-full bg-[#081018] border border-[#B6FF12]/70 flex items-center justify-center text-[#B6FF12] shadow-[0_0_12px_rgba(182,255,18,0.3)]">
                <OmnitrixHourglassIcon className="w-4 h-4" />
              </span>
              <span className="hidden sm:block text-left leading-none">
                <span className="block font-display text-xs font-bold tracking-[0.2em] text-[#F2F6F8]">
                  OMNITRIX
                </span>
                <span className="block font-mono-tech text-[9px] text-[#94A4AE] mt-0.5">
                  OS SHELL
                </span>
              </span>
            </button>

            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs min-w-0">
              <button
                type="button"
                onClick={() => navigate('/dashboard')}
                className="text-[#94A4AE] hover:text-[#F2F6F8] whitespace-nowrap cursor-pointer hidden md:inline"
              >
                Core
              </button>
              {meta.parent && (
                <>
                  <ChevronRight className="w-3.5 h-3.5 text-[#94A4AE] hidden md:inline shrink-0" />
                  <button
                    type="button"
                    onClick={() => navigate('/explore')}
                    className="text-[#94A4AE] hover:text-[#F2F6F8] whitespace-nowrap cursor-pointer hidden md:inline"
                  >
                    {meta.parent}
                  </button>
                </>
              )}
              <ChevronRight className="w-3.5 h-3.5 text-[#94A4AE] hidden md:inline shrink-0" />
              <span className="font-display text-xs font-semibold tracking-wider text-[#B6FF12] truncate">
                {meta.title}
                {selectedAgentId ? ` · ${selectedAgentId}` : ''}
              </span>
            </nav>
          </div>

          {/* Right Controls: Status, Global Search, Notifications, Audio, Profile */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden xl:flex items-center gap-2">
              <OmniStatusIndicator
                label={
                  geminiConfigured === null
                    ? 'Checking Core'
                    : geminiConfigured
                      ? 'Gemini Core Connected'
                      : 'Core Config Needed'
                }
                tone={geminiConfigured ? 'green' : geminiConfigured === false ? 'amber' : 'blue'}
              />
            </div>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="hidden sm:inline-flex items-center gap-2 h-8 px-3 rounded-xl bg-[#080C10]/90 border border-white/12 text-xs text-[#94A4AE] hover:text-[#F2F6F8] hover:border-[#008CFF]/55 cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Quick Jump</span>
            </button>

            <OmniIconButton
              label="Notifications & Approvals"
              active={notifOpen || pendingApprovals > 0}
              onClick={() => setNotifOpen((v) => !v)}
            >
              <Bell className="w-4 h-4" />
            </OmniIconButton>

            <OmniIconButton
              label={soundEnabled ? 'Mute Audio' : 'Enable Audio'}
              active={soundEnabled}
              onClick={onToggleSound}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </OmniIconButton>

            <button
              type="button"
              onClick={() => navigate(identity.authenticated ? '/settings' : '/login')}
              className="inline-flex items-center gap-2 h-9 px-3 rounded-xl bg-[#101820]/90 border border-white/12 hover:border-[#008CFF]/60 text-xs cursor-pointer"
            >
              <User className="w-3.5 h-3.5 text-[#58DFFF]" />
              <span className="hidden md:inline max-w-[110px] truncate text-[#F2F6F8]">
                {identity.authenticated ? identity.name : 'Sign In'}
              </span>
            </button>
          </div>
        </div>

        {/* Notifications Popover */}
        {notifOpen && (
          <OmniGlassPanel className="absolute right-5 top-16 w-80 p-4 z-50">
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <span className="font-display text-xs font-semibold tracking-wider text-[#F2F6F8]">
                SYSTEM ALERTS
              </span>
              <button
                type="button"
                onClick={() => setNotifOpen(false)}
                className="text-[#94A4AE] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="mt-3 space-y-2 max-h-60 overflow-y-auto omni-scroll text-xs">
              {pendingApprovals > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen(false);
                    navigate('/daner');
                  }}
                  className="w-full text-left p-2.5 rounded-xl bg-[#241907] border border-[#FFB547]/45 text-[#FFE0A6] cursor-pointer"
                >
                  {pendingApprovals} task waiting for authorization in DANER.
                </button>
              )}
              {auditEvents.slice(0, 5).map((ev) => (
                <div key={ev.id} className="p-2.5 rounded-xl bg-[#080C10]/80 border border-white/8">
                  <div className="flex items-center justify-between text-[10px] font-mono-tech text-[#94A4AE]">
                    <span>{ev.category}</span>
                    <span>{new Date(ev.timestamp).toLocaleTimeString()}</span>
                  </div>
                  <p className="text-[#F2F6F8] mt-1">{ev.summary}</p>
                </div>
              ))}
            </div>
          </OmniGlassPanel>
        )}
      </header>

      {/* BODY SHELL: Left Navigation Rail + Main Workspace + Collapsible Context Inspector */}
      <div className="relative z-10 flex-1 flex gap-3 px-3 sm:px-5 py-3 min-h-0">
        {/* LEFT NAVIGATION RAIL */}
        <aside
          aria-label="Subsystem rail"
          className={`hidden md:flex flex-col justify-between omni-glass-panel rounded-2xl p-2 transition-all duration-200 shrink-0 ${
            railExpanded ? 'w-56' : 'w-[60px]'
          }`}
        >
          <div className="space-y-1.5 overflow-y-auto omni-scroll pr-0.5">
            <button
              type="button"
              onClick={() => {
                soundEngine.playTick();
                navigate('/');
              }}
              title="Omnitrix Main Dial"
              className="w-full h-10 rounded-xl flex items-center gap-3 px-2.5 bg-[#0A1422] border border-[#008CFF]/35 text-[#58DFFF] hover:border-[#B6FF12] cursor-pointer"
            >
              <Home className="w-4 h-4 shrink-0" />
              {railExpanded && (
                <span className="text-xs font-medium whitespace-nowrap">Main Dial Home</span>
              )}
            </button>

            <div className="my-2 border-t border-white/10" />

            {OS_SUBSYSTEMS.map((sub) => {
              const active =
                route === sub.route ||
                (sub.route === '/explore' && route.startsWith('/agents/')) ||
                (sub.route === '/runtime' && route === '/devices');
              return (
                <button
                  key={sub.route}
                  type="button"
                  onClick={() => {
                    soundEngine.playTick();
                    navigate(sub.route);
                  }}
                  title={sub.label}
                  className={`w-full h-10 rounded-xl flex items-center gap-3 px-2.5 border transition-all cursor-pointer ${
                    active
                      ? 'bg-[#102024] border-[#B6FF12]/65 text-[#B6FF12] shadow-[0_0_12px_rgba(182,255,18,0.18)]'
                      : 'bg-transparent border-transparent text-[#94A4AE] hover:text-[#F2F6F8] hover:bg-[#101820]'
                  }`}
                >
                  <span className="shrink-0">{sub.icon}</span>
                  {railExpanded && (
                    <span className="text-xs font-medium truncate">{sub.label}</span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="pt-2 border-t border-white/10 flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => setMiniDialOpen((v) => !v)}
              title="Mini Omnitrix Quick Switcher"
              className="w-full h-9 rounded-xl flex items-center gap-3 px-2.5 text-[#B6FF12] hover:bg-[#101820] cursor-pointer"
            >
              <Cpu className="w-4 h-4 shrink-0" />
              {railExpanded && <span className="text-xs truncate">Mini Core Switch</span>}
            </button>
            <button
              type="button"
              onClick={() => setRailExpanded((v) => !v)}
              title={railExpanded ? 'Collapse rail' : 'Expand rail'}
              className="w-full h-9 rounded-xl flex items-center gap-3 px-2.5 text-[#94A4AE] hover:text-white hover:bg-[#101820] cursor-pointer"
            >
              {railExpanded ? (
                <>
                  <PanelLeftClose className="w-4 h-4 shrink-0" />
                  <span className="text-xs">Collapse</span>
                </>
              ) : (
                <PanelLeftOpen className="w-4 h-4 shrink-0" />
              )}
            </button>
          </div>
        </aside>

        {/* MAIN WORKSPACE CONTENT */}
        <main className="flex-1 min-w-0 flex flex-col gap-4 pb-2">{children}</main>

        {/* COLLAPSIBLE RIGHT CONTEXT INSPECTOR */}
        {inspectorOpen ? (
          <aside
            aria-label="Context inspector"
            className="hidden xl:flex flex-col w-72 shrink-0 omni-glass-panel rounded-2xl p-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <span className="font-display text-[11px] font-semibold tracking-[0.18em] text-[#F2F6F8] uppercase">
                {contextTitle}
              </span>
              <button
                type="button"
                onClick={() => setInspectorOpen(false)}
                aria-label="Collapse context inspector"
                className="p-1 text-[#94A4AE] hover:text-white cursor-pointer"
              >
                <PanelRightClose className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-3 flex-1 overflow-y-auto omni-scroll space-y-3 text-xs">
              {contextContent || (
                <>
                  <div className="p-3 rounded-xl bg-[#080C10]/85 border border-white/10 space-y-2">
                    <p className="font-mono-tech text-[10px] text-[#94A4AE] uppercase">
                      Session Mode
                    </p>
                    <p className="text-[#F2F6F8] font-medium">
                      Live Gemini Core + Demo Workspace
                    </p>
                    <p className="text-[11px] text-[#94A4AE] leading-relaxed">
                      AI synthesis, agent generation, vision analysis, and packaging execute live. Unpaired desktop runtime actions remain sandboxed.
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-[#080C10]/85 border border-white/10 space-y-2">
                    <p className="font-mono-tech text-[10px] text-[#94A4AE] uppercase">
                      Active Execution Target
                    </p>
                    <p className="text-[#B6FF12] font-mono-tech">
                      {executionMode.toUpperCase()} MODE
                    </p>
                    <p className="text-[11px] text-[#94A4AE]">
                      {connectedLocalDevices > 0
                        ? `${connectedLocalDevices} local node linked`
                        : 'No external desktop daemon paired'}
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-[#080C10]/85 border border-white/10 space-y-2">
                    <p className="font-mono-tech text-[10px] text-[#94A4AE] uppercase">
                      Identity & Access
                    </p>
                    <div className="flex items-center justify-between">
                      <span className="text-[#94A4AE]">Operator</span>
                      <span className="text-[#F2F6F8]">{identity.name}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[#94A4AE]">Session</span>
                      <span className="font-mono-tech text-[#B6FF12]">
                        {identity.sessionState}
                      </span>
                    </div>
                    {identity.authenticated ? (
                      <OmniMetalButton
                        size="sm"
                        variant="gunmetal"
                        className="w-full mt-1"
                        onClick={() => {
                          signOut();
                          navigate('/login');
                        }}
                      >
                        <Lock className="w-3 h-3" /> Lock Session
                      </OmniMetalButton>
                    ) : (
                      <OmniMetalButton
                        size="sm"
                        variant="lime"
                        className="w-full mt-1"
                        onClick={() => navigate('/login')}
                      >
                        Authenticate
                      </OmniMetalButton>
                    )}
                  </div>
                </>
              )}
            </div>
          </aside>
        ) : (
          <div className="hidden xl:flex flex-col pt-2">
            <OmniIconButton
              label="Open Context Inspector"
              onClick={() => setInspectorOpen(true)}
            >
              <PanelRightOpen className="w-4 h-4" />
            </OmniIconButton>
          </div>
        )}
      </div>

      {/* MOBILE SUBSYSTEM SCROLL STRIP */}
      <div className="md:hidden px-3 pb-2 overflow-x-auto flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="px-3 py-1.5 rounded-xl bg-[#0B1626] border border-[#008CFF]/45 text-xs text-[#58DFFF] whitespace-nowrap shrink-0"
        >
          Main Dial
        </button>
        {OS_SUBSYSTEMS.map((sub) => (
          <button
            key={sub.route}
            type="button"
            onClick={() => navigate(sub.route)}
            className={`px-3 py-1.5 rounded-xl border text-xs whitespace-nowrap shrink-0 ${
              route === sub.route
                ? 'bg-[#122014] border-[#B6FF12]/65 text-[#B6FF12]'
                : 'bg-[#080C10] border-white/12 text-[#94A4AE]'
            }`}
          >
            {sub.shortLabel}
          </button>
        ))}
      </div>

      {/* BOTTOM SYSTEM DOCK */}
      <footer className="sticky bottom-0 z-30 px-3 sm:px-5 pb-3">
        <div className="omni-capsule rounded-2xl px-4 py-2 flex flex-wrap items-center justify-between gap-3 text-[11px] font-mono-tech">
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5 text-[#F2F6F8]">
              <span
                className={`w-2 h-2 rounded-full ${
                  geminiConfigured ? 'bg-[#A6FF36]' : 'bg-[#FFB547]'
                }`}
              />
              {geminiConfigured ? 'CORE LINKED' : 'SANDBOX'}
            </span>
            <button
              type="button"
              onClick={() => navigate('/tasks')}
              className="text-[#94A4AE] hover:text-[#B6FF12] cursor-pointer"
            >
              ACTIVE TASKS: <span className="text-[#F2F6F8]">{activeTaskCount}</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/runtime')}
              className="hidden sm:inline text-[#94A4AE] hover:text-[#58DFFF] cursor-pointer"
            >
              RUNTIME:{' '}
              <span className="text-[#F2F6F8]">
                {connectedLocalDevices > 0 ? `${connectedLocalDevices} Paired` : 'Cloud Only'}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-1 bg-[#080C10] p-0.5 rounded-lg border border-white/10">
              {(['cloud', 'local', 'hybrid'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setExecutionMode(m)}
                  className={`px-2 py-0.5 rounded-md text-[10px] uppercase cursor-pointer transition-colors ${
                    executionMode === m
                      ? 'bg-[#18232B] text-[#B6FF12]'
                      : 'text-[#94A4AE] hover:text-white'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => navigate('/tasks')}
              className={`px-2.5 py-0.5 rounded-lg border cursor-pointer ${
                pendingApprovals > 0
                  ? 'border-[#FFB547]/60 text-[#FFB547] bg-[#241906]'
                  : 'border-white/10 text-[#94A4AE]'
              }`}
            >
              APPROVALS: {pendingApprovals}
            </button>
          </div>
        </div>
      </footer>

      {/* MINIATURE PERSISTENT OMNITRIX QUICK-SWITCHER MODAL */}
      {miniDialOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          onClick={() => setMiniDialOpen(false)}
        >
          <OmniGlassPanel
            accent="lime"
            className="w-full max-w-md p-6 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <span className="font-display text-xs tracking-[0.2em] text-[#B6FF12]">
                OMNITRIX CORE MATRIX
              </span>
              <button
                type="button"
                onClick={() => setMiniDialOpen(false)}
                className="text-[#94A4AE] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {OS_SUBSYSTEMS.slice(0, 8).map((sub) => (
                <button
                  key={sub.route}
                  type="button"
                  onClick={() => {
                    soundEngine.playSelect();
                    setMiniDialOpen(false);
                    navigate(sub.route);
                  }}
                  className={`flex items-center gap-2.5 p-3 rounded-xl border text-left text-xs cursor-pointer transition-all ${
                    route === sub.route
                      ? 'bg-[#102016] border-[#B6FF12]/70 text-[#B6FF12]'
                      : 'bg-[#080C10]/85 border-white/12 text-[#F2F6F8] hover:border-[#008CFF]'
                  }`}
                >
                  <span className="text-[#B6FF12]">{sub.icon}</span>
                  <span className="truncate">{sub.shortLabel}</span>
                </button>
              ))}
            </div>
            <div className="mt-4 pt-3 border-t border-white/10">
              <OmniMetalButton
                variant="cobalt"
                className="w-full"
                onClick={() => {
                  setMiniDialOpen(false);
                  navigate('/');
                }}
              >
                <Home className="w-3.5 h-3.5" /> Return to Full Radial Omnitrix Dial
              </OmniMetalButton>
            </div>
          </OmniGlassPanel>
        </div>
      )}

      {/* GLOBAL QUICK JUMP SEARCH */}
      {searchOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[75] flex items-start justify-center pt-20 p-4 bg-black/75 backdrop-blur-sm"
          onClick={() => setSearchOpen(false)}
        >
          <OmniGlassPanel
            className="w-full max-w-lg p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <OmniSearch
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder="Jump to subsystem or agent..."
                className="flex-1"
              />
              <OmniMetalButton size="sm" onClick={() => setSearchOpen(false)}>
                Close
              </OmniMetalButton>
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto omni-scroll text-xs">
              <p className="font-mono-tech text-[10px] text-[#94A4AE] uppercase px-1">
                Subsystems
              </p>
              {searchResults.subsystems.map((s) => (
                <button
                  key={s.route}
                  type="button"
                  onClick={() => {
                    navigate(s.route);
                    setSearchOpen(false);
                  }}
                  className="w-full flex items-center justify-between p-2.5 rounded-xl bg-[#080C10]/80 border border-white/8 hover:border-[#008CFF] cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 text-[#F2F6F8]">
                    <span className="text-[#B6FF12]">{s.icon}</span>
                    {s.label}
                  </span>
                  <span className="font-mono-tech text-[10px] text-[#94A4AE]">{s.route}</span>
                </button>
              ))}
              {searchResults.agents.length > 0 && (
                <>
                  <p className="font-mono-tech text-[10px] text-[#94A4AE] uppercase px-1 pt-2">
                    Saved Agents
                  </p>
                  {searchResults.agents.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        if (a.workspaceRoute) {
                          navigate(a.workspaceRoute);
                        } else {
                          navigate('/my-agents', { agentId: a.id });
                        }
                        setSearchOpen(false);
                      }}
                      className="w-full flex items-center justify-between p-2.5 rounded-xl bg-[#080C10]/80 border border-white/8 hover:border-[#B6FF12] cursor-pointer"
                    >
                      <span className="text-[#F2F6F8]">{a.name}</span>
                      <span className="font-mono-tech text-[10px] text-[#B6FF12]">{a.status}</span>
                    </button>
                  ))}
                </>
              )}
            </div>
          </OmniGlassPanel>
        </div>
      )}
    </div>
  );
};
