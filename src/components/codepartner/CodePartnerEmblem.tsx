import React from 'react';

export const CodePartnerEmblem: React.FC<{
  size?: 'sm' | 'md' | 'lg';
  active?: boolean;
  busy?: boolean;
  reducedMotion?: boolean;
}> = ({ size = 'md', active = true, busy = false, reducedMotion = false }) => {
  const dim = size === 'sm' ? 'w-9 h-9' : size === 'lg' ? 'w-20 h-20' : 'w-14 h-14';
  const spinSlow = !reducedMotion && active ? 'animate-spin' : '';
  return (
    <div className={`relative ${dim} flex items-center justify-center shrink-0`} aria-hidden="true">
      <div
        className={`absolute inset-0 rounded-full border ${
          active ? 'border-[#245BFF]/60' : 'border-[#252D39]'
        } ${spinSlow}`}
        style={{ animationDuration: busy ? '4s' : '14s' }}
      />
      <div
        className={`absolute inset-1.5 rounded-full border border-dashed ${
          active ? 'border-[#B8FF36]/45' : 'border-[#252D39]/50'
        } ${spinSlow}`}
        style={{ animationDuration: busy ? '2.5s' : '9s', animationDirection: 'reverse' }}
      />
      <div
        className={`relative z-10 w-[64%] h-[64%] rounded-xl flex items-center justify-center border transition-colors ${
          active
            ? 'bg-[#11151D] border-[#245BFF]/70 text-[#B8FF36] shadow-[0_0_18px_rgba(36,91,255,0.28)]'
            : 'bg-[#11151D] border-[#252D39] text-[#8490A3]'
        }`}
      >
        <svg viewBox="0 0 24 24" fill="none" className="w-[58%] h-[58%]">
          <path d="M8.5 7.5L4 12L8.5 16.5" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M15.5 7.5L20 12L15.5 16.5" stroke="#245BFF" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M13.6 5.5L10.4 18.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
        </svg>
      </div>
    </div>
  );
};
