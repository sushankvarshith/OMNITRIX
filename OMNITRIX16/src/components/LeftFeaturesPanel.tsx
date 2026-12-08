import React from 'react';
import { Activity, Bot, Package } from 'lucide-react';
import { soundEngine } from '../utils/soundEngine';
import { PulseSystemIcon } from './OmnitrixIcons';
import type { OsRoute } from '../types/os';

interface LeftFeaturesPanelProps {
  onNavigate: (route: OsRoute) => void;
  activeRoute?: OsRoute;
}

export const LeftFeaturesPanel: React.FC<LeftFeaturesPanelProps> = ({
  onNavigate,
  activeRoute = '/',
}) => {
  const items: {
    id: string;
    route: OsRoute;
    title: string;
    description: string;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'my-agents',
      route: '/my-agents',
      title: 'MY AGENTS',
      description: 'Manage, configure & run agents',
      icon: <Bot className="w-5 h-5" />,
    },
    {
      id: 'performance',
      route: '/analytics',
      title: 'PERFORMANCE',
      description: 'Live latency, tokens & audit',
      icon: <Activity className="w-5 h-5" />,
    },
    {
      id: 'command-center',
      route: '/dashboard',
      title: 'COMMAND CENTER',
      description: 'System-wide OS operations',
      icon: <PulseSystemIcon className="w-5 h-5" />,
    },
    {
      id: 'package-deployment',
      route: '/packages',
      title: 'PACKAGE & DEPLOYMENT CENTER',
      description: 'Build & deploy .omniagent bundles',
      icon: <Package className="w-5 h-5" />,
    },
  ];

  return (
    <aside
      aria-label="Omnitrix core features"
      className="omni-glass-panel rounded-[26px] p-5 w-full overflow-hidden"
    >
      {/* Top Edge Specular Glint */}
      <div
        className="absolute top-0 inset-x-6 h-[1.5px] bg-gradient-to-r from-transparent via-[#7AC0FF]/75 to-transparent pointer-events-none"
        aria-hidden="true"
      />

      <div className="mb-4">
        <h2 className="font-display text-xs font-semibold tracking-[0.28em] text-[#F2F6FC] uppercase">
          FEATURES
        </h2>
        <div className="mt-2 w-8 h-[2px] rounded-full bg-[#B7FF00] shadow-[0_0_8px_#B7FF00]" />
      </div>

      <div className="flex flex-col gap-3">
        {items.map((item) => {
          const isActive = activeRoute === item.route;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                soundEngine.playSelect();
                onNavigate(item.route);
              }}
              className={`group relative flex items-center gap-3.5 w-full text-left p-3 rounded-[16px] border transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B7FF00] ${
                isActive
                  ? 'bg-[#09162D]/80 border-[#4A9EFF]/85 shadow-[0_0_22px_rgba(0,115,255,0.28),inset_0_1px_1px_rgba(255,255,255,0.22)]'
                  : 'bg-[#060C18]/72 border-[#0073FF]/38 hover:border-[#4A9EFF]/80 hover:bg-[#0B162C]/85 hover:-translate-y-0.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
              }`}
            >
              {/* Crystal-Glass Circular Icon Capsule */}
              <span
                className={`relative shrink-0 w-11 h-11 rounded-full flex items-center justify-center border transition-all duration-200 ${
                  isActive
                    ? 'omni-orb-capsule-active border-[#B7FF00]/80 text-[#DCFF5C]'
                    : 'omni-orb-capsule border-[#5EA3FF]/55 text-[#B7FF00] group-hover:border-[#B7FF00]/75'
                }`}
              >
                {item.icon}
              </span>

              <span className="min-w-0 flex-1">
                <span className="block font-display text-[11px] font-semibold tracking-[0.09em] leading-[1.25] text-white">
                  {item.title}
                </span>
                <span className="block text-[11px] text-[#A2B6D1] mt-0.5 truncate">
                  {item.description}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </aside>
  );
};
