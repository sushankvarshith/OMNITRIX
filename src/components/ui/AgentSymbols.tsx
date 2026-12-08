import React from 'react';
import type { AgentSymbolId } from '../../types/os';

export const AgentSymbolVisual: React.FC<{
  symbol: AgentSymbolId;
  size?: 'sm' | 'md' | 'lg';
  animated?: boolean;
}> = ({ symbol, size = 'md', animated = true }) => {
  const dim =
    size === 'sm' ? 'w-10 h-10' : size === 'lg' ? 'w-20 h-20' : 'w-14 h-14';

  return (
    <div
      className={`relative ${dim} rounded-full omni-orb-capsule border border-[#008CFF]/55 flex items-center justify-center shrink-0 overflow-hidden`}
    >
      <div
        className="absolute inset-[2px] rounded-full border border-white/12 pointer-events-none"
        aria-hidden="true"
      />
      <svg
        viewBox="0 0 64 64"
        className={`w-[68%] h-[68%] text-[#B6FF12] drop-shadow-[0_0_8px_rgba(182,255,18,0.6)] ${
          animated ? 'animate-omni-float' : ''
        }`}
        fill="none"
        aria-hidden="true"
      >
        {symbol === 'orbital-research' && (
          <>
            <ellipse cx="32" cy="32" rx="22" ry="9" transform="rotate(-24 32 32)" stroke="#008CFF" strokeWidth="2" />
            <ellipse cx="32" cy="32" rx="22" ry="9" transform="rotate(24 32 32)" stroke="#B6FF12" strokeWidth="1.8" />
            <circle cx="32" cy="32" r="5.5" fill="#B6FF12" />
            <circle cx="15" cy="24" r="2.5" fill="#58DFFF" />
            <circle cx="49" cy="40" r="2.5" fill="#58DFFF" />
          </>
        )}
        {symbol === 'neural-tutor' && (
          <>
            <path d="M14 20 C22 18, 28 20, 32 24 C36 20, 42 18, 50 20 V45 C42 43, 36 45, 32 48 C28 45, 22 43, 14 45 Z" fill="rgba(182,255,18,0.16)" stroke="#B6FF12" strokeWidth="2" strokeLinejoin="round" />
            <path d="M32 24 V48" stroke="#008CFF" strokeWidth="1.8" />
            <circle cx="32" cy="14" r="2.5" fill="#58DFFF" />
            <path d="M22 14 L32 14 L42 14" stroke="#58DFFF" strokeOpacity="0.6" strokeWidth="1.3" />
          </>
        )}
        {symbol === 'optical-sensor' && (
          <>
            <circle cx="32" cy="32" r="21" stroke="#008CFF" strokeWidth="2" />
            <circle cx="32" cy="32" r="13" stroke="#B6FF12" strokeWidth="2" strokeDasharray="8 4" />
            <circle cx="32" cy="32" r="6" fill="#B6FF12" fillOpacity="0.35" stroke="#B6FF12" strokeWidth="1.8" />
            <circle cx="32" cy="32" r="2.4" fill="#F2F6F8" />
          </>
        )}
        {symbol === 'comms-sphere' && (
          <>
            <circle cx="32" cy="32" r="20" stroke="#008CFF" strokeWidth="1.9" fill="rgba(0,140,255,0.12)" />
            <path d="M16 32 H21 L25 22 L30 42 L35 19 L40 39 L43 32 H48" stroke="#B6FF12" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </>
        )}
        {symbol === 'dna-core' && (
          <>
            <path d="M22 12 C22 24, 42 24, 42 36 C42 46, 30 50, 22 52" stroke="#B6FF12" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M42 12 C42 24, 22 24, 22 36 C22 46, 34 50, 42 52" stroke="#008CFF" strokeWidth="2.4" strokeLinecap="round" />
            <line x1="24" y1="20" x2="40" y2="20" stroke="#58DFFF" strokeWidth="1.6" />
            <line x1="25" y1="32" x2="39" y2="32" stroke="#B6FF12" strokeWidth="1.6" />
            <line x1="24" y1="44" x2="40" y2="44" stroke="#58DFFF" strokeWidth="1.6" />
          </>
        )}
        {symbol === 'quantum-shield' && (
          <>
            <path d="M32 10 L50 18 V33 C50 44, 41 51, 32 55 C23 51, 14 44, 14 33 V18 Z" fill="rgba(0,140,255,0.16)" stroke="#008CFF" strokeWidth="2" strokeLinejoin="round" />
            <path d="M25 23 H39 L32 33 L39 43 H25 L32 33 Z" fill="#B6FF12" />
          </>
        )}
      </svg>
    </div>
  );
};
