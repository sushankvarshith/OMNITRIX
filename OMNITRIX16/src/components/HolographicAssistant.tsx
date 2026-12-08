import React from 'react';

interface HolographicAssistantProps {
  variant?: 'panel' | 'core';
  isThinking?: boolean;
  accentIntensity?: number;
}

export const HolographicAssistant: React.FC<HolographicAssistantProps> = ({
  variant = 'panel',
  isThinking = false,
  accentIntensity = 1,
}) => {
  if (variant === 'core') {
    return (
      <div className="relative flex flex-col items-center justify-center pointer-events-none select-none">
        <div className="relative w-12 h-12 flex items-center justify-center animate-omni-float">
          <div
            className="absolute inset-0 rounded-full blur-md"
            style={{
              background:
                'radial-gradient(circle, rgba(0,115,255,0.45) 0%, rgba(183,255,0,0.28) 55%, transparent 75%)',
              opacity: 0.78 * accentIntensity,
            }}
          />
          <svg
            viewBox="0 0 80 80"
            className="w-11 h-11 relative z-10 drop-shadow-[0_0_8px_rgba(183,255,0,0.75)]"
            fill="none"
            aria-hidden="true"
          >
            <ellipse cx="40" cy="67" rx="22" ry="5" stroke="#B7FF00" strokeWidth="1.5" strokeOpacity="0.85" />
            <path
              d="M40 16L48 22V32L40 37L32 32V22L40 16Z"
              stroke="#D9FF66"
              strokeWidth="1.5"
              fill="rgba(183,255,0,0.14)"
            />
            <path
              d="M27 56L31 41L40 38L49 41L53 56"
              stroke="#33A0FF"
              strokeWidth="1.5"
              fill="rgba(0,115,255,0.16)"
            />
            <circle cx="36.5" cy="25.5" r="1.4" fill="#D9FF66" />
            <circle cx="43.5" cy="25.5" r="1.4" fill="#D9FF66" />
          </svg>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex flex-col items-center justify-center w-full h-60 sm:h-68 overflow-hidden select-none">
      {/* Fine Holographic Telemetry Grid Backdrop */}
      <svg
        viewBox="0 0 280 240"
        className="absolute inset-0 w-full h-full opacity-28 pointer-events-none"
        aria-hidden="true"
      >
        <defs>
          <pattern id="holoFineGrid" width="16" height="16" patternUnits="userSpaceOnUse">
            <path d="M 16 0 L 0 0 0 16" fill="none" stroke="#85E600" strokeWidth="0.55" />
          </pattern>
          <radialGradient id="holoGridMask" cx="50%" cy="48%" r="48%">
            <stop offset="0%" stopColor="#fff" stopOpacity="1" />
            <stop offset="100%" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          <mask id="holoFadeMask">
            <rect width="280" height="240" fill="url(#holoGridMask)" />
          </mask>
        </defs>
        <rect width="280" height="240" fill="url(#holoFineGrid)" mask="url(#holoFadeMask)" />
      </svg>

      {/* Acid-Lime Volumetric Hologram Aura */}
      <div
        className="absolute w-56 h-56 rounded-full blur-3xl transition-opacity duration-500"
        style={{
          background: isThinking
            ? 'radial-gradient(circle, rgba(183,255,0,0.48) 0%, rgba(120,220,0,0.2) 54%, transparent 76%)'
            : 'radial-gradient(circle, rgba(183,255,0,0.34) 0%, rgba(90,190,0,0.12) 56%, transparent 76%)',
          opacity: accentIntensity,
        }}
      />

      {/* Sleek Cybernetic Wireframe Humanoid AI Entity */}
      <div className="relative z-10 animate-omni-float w-full flex justify-center">
        <svg
          viewBox="0 0 260 235"
          className="w-60 h-56 sm:w-68 sm:h-64 drop-shadow-[0_0_22px_rgba(183,255,0,0.75)]"
          fill="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="cyberMeshFill" x1="130" y1="16" x2="130" y2="218" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#F4FFBB" stopOpacity="0.98" />
              <stop offset="52%" stopColor="#B7FF00" stopOpacity="0.78" />
              <stop offset="100%" stopColor="#5EC400" stopOpacity="0.08" />
            </linearGradient>
            <linearGradient id="cyberBodyWash" x1="130" y1="22" x2="130" y2="215" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#C9FF4D" stopOpacity="0.34" />
              <stop offset="65%" stopColor="#8EE600" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#B7FF00" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="cyberRingFlare" x1="18" y1="188" x2="242" y2="152" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#B7FF00" stopOpacity="0" />
              <stop offset="30%" stopColor="#ECFF99" stopOpacity="0.95" />
              <stop offset="72%" stopColor="#B7FF00" stopOpacity="0.8" />
              <stop offset="100%" stopColor="#B7FF00" stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* Sweeping Diagonal Orbital Rings + Lens Flare Nodes */}
          <ellipse
            cx="130"
            cy="170"
            rx="108"
            ry="24"
            transform="rotate(-9 130 170)"
            stroke="url(#cyberRingFlare)"
            strokeWidth="1.9"
          />
          <ellipse
            cx="130"
            cy="178"
            rx="88"
            ry="18"
            transform="rotate(5 130 178)"
            stroke="#DEFF70"
            strokeOpacity="0.72"
            strokeWidth="1.2"
          />
          <ellipse
            cx="130"
            cy="138"
            rx="98"
            ry="17"
            transform="rotate(-7 130 138)"
            stroke="#B7FF00"
            strokeOpacity="0.35"
            strokeWidth="0.9"
            strokeDasharray="6 5"
          />
          {/* Ring Hotspot Star Flares */}
          <circle cx="212" cy="153" r="3" fill="#F6FFCC" />
          <circle cx="52" cy="186" r="2.2" fill="#D9FF66" />

          {/* Anatomical Torso, Deltoids & Arms Silhouette */}
          <path
            d="M44 218 L58 134 C61 114 75 102 95 98 L113 92 V78 H147 V92 L165 98 C185 102 199 114 202 134 L216 218"
            fill="url(#cyberBodyWash)"
            stroke="url(#cyberMeshFill)"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />

          {/* High-Density Anatomical Wireframe Mesh */}
          <g stroke="#CCFF52" strokeOpacity="0.58" strokeWidth="0.88">
            {/* Horizontal pectoral/clavicle/abs latitude arcs */}
            <path d="M84 114 Q130 124 176 114" />
            <path d="M72 136 Q130 148 188 136" />
            <path d="M67 158 Q130 171 193 158" />
            <path d="M63 182 Q130 195 197 182" />
            <path d="M58 202 Q130 214 202 202" />

            {/* Vertical anatomical meridians */}
            <path d="M130 92 V216" />
            <path d="M113 92 L106 140 L110 216" />
            <path d="M147 92 L154 140 L150 216" />
            <path d="M95 98 L83 146 L88 216" />
            <path d="M165 98 L177 146 L172 216" />

            {/* Deltoid & bicep contour seams */}
            <path d="M83 146 L62 216" />
            <path d="M177 146 L198 216" />
            <path d="M72 136 L95 98" />
            <path d="M188 136 L165 98" />
          </g>

          {/* Center Chest Luminous Omnitrix Core Crest */}
          <circle
            cx="130"
            cy="132"
            r="17.5"
            fill="rgba(3, 12, 5, 0.85)"
            stroke="#EBFF99"
            strokeWidth="2"
          />
          <circle cx="130" cy="132" r="13.5" stroke="#B7FF00" strokeOpacity="0.72" strokeWidth="1.1" />
          <path d="M120 121 H140 L132 132 L140 143 H120 L128 132 Z" fill="#E6FF80" />

          {/* Sculpted Cybernetic Humanoid Head & Sensor Ear-Pods */}
          <path
            d="M105 48 C105 26 115 16 130 16 C145 16 155 26 155 48 C155 67 144 82 130 85 C116 82 105 67 105 48 Z"
            fill="rgba(183, 255, 0, 0.2)"
            stroke="#F2FFAA"
            strokeWidth="1.8"
          />
          <ellipse cx="103.5" cy="50" rx="3.8" ry="7.2" fill="rgba(183,255,0,0.36)" stroke="#EBFF99" strokeWidth="1.5" />
          <ellipse cx="156.5" cy="50" rx="3.8" ry="7.2" fill="rgba(183,255,0,0.36)" stroke="#EBFF99" strokeWidth="1.5" />

          {/* Cranial Wireframe Topology */}
          <g stroke="#DEFF75" strokeOpacity="0.56" strokeWidth="0.78">
            <path d="M130 16 V85" />
            <path d="M119 18 Q114 50 121 82" />
            <path d="M141 18 Q146 50 139 82" />
            <path d="M107 35 Q130 30 153 35" />
            <path d="M105 50 Q130 46 155 50" />
            <path d="M109 66 Q130 70 151 66" />
          </g>

          {/* Sharp Luminous Cybernetic Eyes */}
          <path d="M113 46.5 L124 50.5 L114 52 Z" fill="#FFFFFF" />
          <path d="M147 46.5 L136 50.5 L146 52 Z" fill="#FFFFFF" />
          <path d="M124 72 H136" stroke="#EBFF99" strokeWidth="1.2" strokeLinecap="round" />

          {/* Neck Mesh */}
          <path d="M116 81 L113 92 M144 81 L147 92 M122 83 V92 M138 83 V92" stroke="#D4FF66" strokeOpacity="0.7" strokeWidth="1.1" />
        </svg>
      </div>
    </div>
  );
};
