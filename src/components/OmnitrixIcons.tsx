import React from 'react';
import type { OmnitrixDialId, OmnitrixSectionId } from '../data/omnitrixData';

interface IconProps {
  className?: string;
}

export const OmnitrixHourglassIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="omniHourglassGrad" x1="16" y1="12" x2="48" y2="52" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#DEFF66" />
        <stop offset="50%" stopColor="#B7FF00" />
        <stop offset="100%" stopColor="#6CD900" />
      </linearGradient>
    </defs>
    <circle cx="32" cy="32" r="28" stroke="url(#omniHourglassGrad)" strokeWidth="3.2" opacity="0.95" />
    <path
      d="M15 13H49L34.5 32L49 51H15L29.5 32L15 13Z"
      fill="url(#omniHourglassGrad)"
    />
  </svg>
);

export const TransformationsRingIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 4A8 8 0 0 1 19.6 9.5M20 12A8 8 0 0 1 12 20A8 8 0 0 1 4.4 14.5"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    />
    <path d="M18.5 5.5L20 9.8L15.8 9.2" fill="currentColor" />
    <path d="M5.5 18.5L4 14.2L8.2 14.8" fill="currentColor" />
    <circle cx="12" cy="12" r="2.2" fill="currentColor" />
  </svg>
);

export const AlienHeadIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 2.75C7.3 2.75 4.25 6.3 4.25 10.7C4.25 15.1 7.8 20.5 12 21.25C16.2 20.5 19.75 15.1 19.75 10.7C19.75 6.3 16.7 2.75 12 2.75Z"
      fill="currentColor"
      fillOpacity="0.22"
      stroke="currentColor"
      strokeWidth="1.75"
    />
    <path
      d="M7.1 11.4C7.9 10.4 9.7 10.8 10.5 12.2C9.5 13.1 7.8 12.8 7.1 11.4Z"
      fill="currentColor"
    />
    <path
      d="M16.9 11.4C16.1 10.4 14.3 10.8 13.5 12.2C14.5 13.1 16.2 12.8 16.9 11.4Z"
      fill="currentColor"
    />
  </svg>
);

export const TransformationsIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M12 3L20 7.2L12 11.4L4 7.2L12 3Z" fill="currentColor" />
    <path
      d="M4.5 12L12 16L19.5 12"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M4.5 16.5L12 20.5L19.5 16.5"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const ScanReticleIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M4 8V5.5C4 4.7 4.7 4 5.5 4H8" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
    <path d="M16 4H18.5C19.3 4 20 4.7 20 5.5V8" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
    <path d="M20 16V18.5C20 19.3 19.3 20 18.5 20H16" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
    <path d="M8 20H5.5C4.7 20 4 19.3 4 18.5V16" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
    <circle cx="12" cy="12" r="3" fill="currentColor" />
  </svg>
);

export const TargetMissionIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="7.5" stroke="currentColor" strokeWidth="1.9" />
    <circle cx="12" cy="12" r="2.6" fill="currentColor" />
    <path d="M12 2.5V6M12 18V21.5M2.5 12H6M18 12H21.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
  </svg>
);

export const OmnitrixAiIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 4.5C7.9 4.5 4.8 7.3 4.8 11C4.8 13.4 6.1 15.5 8.1 16.6L7.4 19.6L10.8 17.8C11.2 17.9 11.6 17.9 12 17.9C16.1 17.9 19.2 15.1 19.2 11.2C19.2 7.3 16.1 4.5 12 4.5Z"
      fill="currentColor"
      fillOpacity="0.2"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <circle cx="9.2" cy="11.2" r="1.2" fill="currentColor" />
    <circle cx="12" cy="11.2" r="1.2" fill="currentColor" />
    <circle cx="14.8" cy="11.2" r="1.2" fill="currentColor" />
  </svg>
);

export const DnaHelixIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M7 3.5C7 8.5 17 8.5 17 13.5C17 17 12.5 19 7 20.5"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    />
    <path
      d="M17 3.5C17 8.5 7 8.5 7 13.5C7 17 11.5 19 17 20.5"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    />
    <path d="M8.5 6.5H15.5M9.5 12H14.5M8.5 17.5H15.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
  </svg>
);

export const GamepadNeonIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M6.8 8H17.2C19.2 8 20.8 9.6 21 11.7L21.5 16.2C21.7 17.7 20.5 19 19 19C17.9 19 17 18.4 16.4 17.4L15.3 15.6H8.7L7.6 17.4C7 18.4 6.1 19 5 19C3.5 19 2.3 17.7 2.5 16.2L3 11.7C3.2 9.6 4.8 8 6.8 8Z"
      fill="currentColor"
      fillOpacity="0.2"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <path d="M8 11.5V14.5M6.5 13H9.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="15.5" cy="12" r="1" fill="currentColor" />
    <circle cx="17.5" cy="14" r="1" fill="currentColor" />
  </svg>
);

export const GalleryLensIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect
      x="3.5"
      y="5"
      width="17"
      height="14"
      rx="2.6"
      fill="currentColor"
      fillOpacity="0.16"
      stroke="currentColor"
      strokeWidth="1.85"
    />
    <circle cx="8.5" cy="9.5" r="1.4" fill="currentColor" />
    <path
      d="M5.5 17L10 12.2L13.2 15.2L15.5 13L18.5 17H5.5Z"
      fill="currentColor"
      fillOpacity="0.88"
    />
  </svg>
);

export const SettingsGearIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 15.2A3.2 3.2 0 1 0 12 8.8A3.2 3.2 0 0 0 12 15.2Z"
      stroke="currentColor"
      strokeWidth="1.9"
    />
    <path
      d="M19.4 13.5C19.5 13 19.5 12.5 19.5 12C19.5 11.5 19.5 11 19.4 10.5L21.3 9L19.5 5.9L17.2 6.8C16.4 6.2 15.6 5.7 14.7 5.4L14.3 3H10.7L10.3 5.4C9.4 5.7 8.6 6.2 7.8 6.8L5.5 5.9L3.7 9L5.6 10.5C5.5 11 5.5 11.5 5.5 12C5.5 12.5 5.5 13 5.6 13.5L3.7 15L5.5 18.1L7.8 17.2C8.6 17.8 9.4 18.3 10.3 18.6L10.7 21H14.3L14.7 18.6C15.6 18.3 16.4 17.8 17.2 17.2L19.5 18.1L21.3 15L19.4 13.5Z"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
  </svg>
);

export const Cube3DIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 3L20 7.5V16.5L12 21L4 16.5V7.5L12 3Z"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      fill="currentColor"
      fillOpacity="0.14"
    />
    <path d="M12 12L20 7.5M12 12V21M12 12L4 7.5" stroke="currentColor" strokeWidth="1.7" />
  </svg>
);

export const PulseSystemIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M3 12H6.5L9.2 5.5L12.6 18.5L15.6 10.2L17.5 12H21"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const DanerCoreIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M4 12H6.5L8.6 7L11 17L13.5 5L15.8 15L17.6 12H20"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="12" cy="12" r="9.2" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.4" strokeDasharray="3 2.5" />
  </svg>
);

export const OrbitalResearchIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="11" cy="11" r="6.5" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.9" />
    <path d="M16 16L20.5 20.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    <circle cx="11" cy="11" r="2.2" fill="currentColor" />
  </svg>
);

export const SmartTutorIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 4L21 8.5L12 13L3 8.5L12 4Z"
      fill="currentColor"
      fillOpacity="0.22"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <path
      d="M6.5 11V16.2C6.5 17.8 9 19.2 12 19.2C15 19.2 17.5 17.8 17.5 16.2V11"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
    <path d="M20 9.5V15.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export const CallReceiverIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M6.6 4.5H9.6L11 8.5L9 10.2C9.9 12.1 11.4 13.6 13.3 14.5L15 12.5L19 13.9V16.9C19 18 18.1 19 16.9 19C10.5 18.6 5.4 13.5 5 7.1C5 5.9 5.5 4.5 6.6 4.5Z"
      fill="currentColor"
      fillOpacity="0.22"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <path d="M14.5 5.5C16.8 6 18 7.2 18.5 9.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
  </svg>
);

export const CodePartnerDialIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M8.5 7.5L4 12L8.5 16.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M15.5 7.5L20 12L15.5 16.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M13.5 5.5L10.5 18.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
  </svg>
);

export const MyAgentsVaultIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect
      x="4.5"
      y="6.5"
      width="15"
      height="12"
      rx="3"
      fill="currentColor"
      fillOpacity="0.18"
      stroke="currentColor"
      strokeWidth="1.85"
    />
    <path d="M12 3.5V6.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="9.2" cy="12" r="1.4" fill="currentColor" />
    <circle cx="14.8" cy="12" r="1.4" fill="currentColor" />
    <path d="M9.5 15.5H14.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

export const DialOptionIcon: React.FC<{ id: OmnitrixDialId; className?: string }> = ({
  id,
  className = 'w-6 h-6',
}) => {
  switch (id) {
    case 'delegator':
      return <DelegatorNetworkIcon className={className} />;
    case 'daner':
      return <DanerCoreIcon className={className} />;
    case 'deep-research':
      return <OrbitalResearchIcon className={className} />;
    case 'smart-tutor':
      return <SmartTutorIcon className={className} />;
    case 'screen-observer':
      return <ScanReticleIcon className={className} />;
    case 'call-receiver':
      return <CallReceiverIcon className={className} />;
    case 'codepartner':
      return <CodePartnerDialIcon className={className} />;
    case 'my-agents':
      return <MyAgentsVaultIcon className={className} />;
  }
};

const DelegatorNetworkIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="3" fill="currentColor" fillOpacity=".25" stroke="currentColor" strokeWidth="1.8" />
    <circle cx="5" cy="6" r="2" fill="currentColor" fillOpacity=".2" stroke="currentColor" strokeWidth="1.5" />
    <circle cx="19" cy="6" r="2" fill="currentColor" fillOpacity=".2" stroke="currentColor" strokeWidth="1.5" />
    <circle cx="5" cy="18" r="2" fill="currentColor" fillOpacity=".2" stroke="currentColor" strokeWidth="1.5" />
    <circle cx="19" cy="18" r="2" fill="currentColor" fillOpacity=".2" stroke="currentColor" strokeWidth="1.5" />
    <path d="M7 7.5L10 10M17 7.5L14 10M7 16.5L10 14M17 16.5L14 14" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);

export const OptionIcon: React.FC<{ id: OmnitrixSectionId; className?: string }> = ({
  id,
  className = 'w-6 h-6',
}) => {
  switch (id) {
    case 'alien-database':
      return <AlienHeadIcon className={className} />;
    case 'transformations':
      return <TransformationsIcon className={className} />;
    case 'omnitrix-ai':
      return <ScanReticleIcon className={className} />;
    case 'dna-scanner':
      return <DnaHelixIcon className={className} />;
    case 'games':
      return <TransformationsRingIcon className={className} />;
    case 'gallery':
      return <GalleryLensIcon className={className} />;
    case 'settings':
      return <SettingsGearIcon className={className} />;
  }
};

export const AlienSpeciesGlyph: React.FC<{
  alienId: string;
  color: string;
  className?: string;
}> = ({ alienId, color, className = 'w-14 h-14' }) => {
  return (
    <svg viewBox="0 0 80 80" fill="none" className={className} aria-hidden="true">
      <circle cx="40" cy="40" r="36" stroke={color} strokeOpacity="0.35" strokeWidth="1.5" strokeDasharray="4 4" />
      <circle cx="40" cy="40" r="28" fill={color} fillOpacity="0.08" stroke={color} strokeOpacity="0.55" strokeWidth="1.5" />
      {alienId === 'heatblast' && (
        <path
          d="M40 16C46 25 53 31 53 42C53 50 47 57 40 57C33 57 27 50 27 42C27 34 32 29 35 24C37 28 38 30 40 16Z"
          fill={color}
          fillOpacity="0.28"
          stroke={color}
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      )}
      {alienId === 'xlr8' && (
        <path
          d="M22 44L46 24L41 38H58L34 58L39 44H22Z"
          fill={color}
          fillOpacity="0.3"
          stroke={color}
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      )}
      {alienId === 'diamondhead' && (
        <path
          d="M40 17L57 36L40 62L23 36L40 17Z"
          fill={color}
          fillOpacity="0.26"
          stroke={color}
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      )}
      {alienId === 'four-arms' && (
        <g stroke={color} strokeWidth="2.5" strokeLinecap="round">
          <path d="M40 22V58" />
          <path d="M24 30L40 38L56 30" />
          <path d="M22 45L40 48L58 45" />
          <circle cx="40" cy="24" r="5" fill={color} fillOpacity="0.3" />
        </g>
      )}
      {alienId === 'upgrade' && (
        <g stroke={color} strokeWidth="2.2">
          <circle cx="40" cy="40" r="14" strokeDasharray="5 3" />
          <circle cx="40" cy="40" r="6" fill={color} fillOpacity="0.4" />
          <path d="M40 18V26M40 54V62M18 40H26M54 40H62" strokeLinecap="round" />
        </g>
      )}
      {alienId === 'grey-matter' && (
        <g stroke={color} strokeWidth="2.1">
          <ellipse cx="40" cy="39" rx="18" ry="13" fill={color} fillOpacity="0.18" />
          <rect x="29" y="36" width="8" height="5" rx="2" fill={color} />
          <rect x="43" y="36" width="8" height="5" rx="2" fill={color} />
        </g>
      )}
      {alienId === 'ghostfreak' && (
        <path
          d="M27 56V36C27 27.5 32.8 21 40 21C47.2 21 53 27.5 53 36V56L46.5 51L40 57L33.5 51L27 56Z"
          fill={color}
          fillOpacity="0.24"
          stroke={color}
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      )}
      {alienId === 'feedback' && (
        <g stroke={color} strokeWidth="2.3" strokeLinecap="round">
          <path d="M28 24C30 33 34 36 40 36C46 36 50 33 52 24" />
          <circle cx="40" cy="44" r="9" fill={color} fillOpacity="0.28" />
          <circle cx="36" cy="44" r="1.5" fill="#fff" stroke="none" />
          <circle cx="44" cy="44" r="1.5" fill="#fff" stroke="none" />
        </g>
      )}
      {alienId === 'alien-x' && (
        <g>
          <path
            d="M40 17L45 35L63 40L45 45L40 63L35 45L17 40L35 35L40 17Z"
            fill={color}
            fillOpacity="0.25"
            stroke={color}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <circle cx="33" cy="33" r="1.5" fill="#fff" />
          <circle cx="49" cy="31" r="1.2" fill="#fff" />
          <circle cx="46" cy="50" r="1.5" fill="#fff" />
        </g>
      )}
    </svg>
  );
};
