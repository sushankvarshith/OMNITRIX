import type { OsRoute } from '../types/os';

export type OmnitrixDialId =
  | 'daner'
  | 'delegator'
  | 'deep-research'
  | 'smart-tutor'
  | 'screen-observer'
  | 'call-receiver'
  | 'codepartner'
  | 'my-agents';

export interface OmnitrixDialOption {
  id: OmnitrixDialId;
  label: string;
  shortLabel: string;
  description: string;
  route: OsRoute;
  code: string;
}

export const OMNITRIX_DIAL_OPTIONS: OmnitrixDialOption[] = [
  {
    id: 'delegator',
    label: 'DELEGATOR',
    shortLabel: 'DELEGATOR',
    description: 'One Command. Multiple Agents. Complete Execution.',
    route: '/delegator',
    code: '01',
  },
  {
    id: 'daner',
    label: 'DANER',
    shortLabel: 'DANER',
    description: 'Autonomous action planner & isolated execution core.',
    route: '/daner',
    code: '02',
  },
  {
    id: 'deep-research',
    label: 'RESEARCHIX',
    shortLabel: 'RESEARCHIX',
    description: 'Explore Beyond Answers — evidence-grounded autonomous research.',
    route: '/agents/research',
    code: '03',
  },
  {
    id: 'smart-tutor',
    label: 'Smart Tutor',
    shortLabel: 'SMART TUTOR',
    description: 'Source-grounded study guidance & interactive quizzes.',
    route: '/agents/tutor',
    code: '04',
  },
  {
    id: 'screen-observer',
    label: 'SCREENIX',
    shortLabel: 'SCREENIX',
    description: 'Ask questions aloud about your explicitly shared screen.',
    route: '/agents/observer',
    code: '05',
  },
  {
    id: 'call-receiver',
    label: 'AI Call Receiver',
    shortLabel: 'AI CALL RECEIVER',
    description: 'Voice greeting policy, escalation & call summary.',
    route: '/agents/call-receiver',
    code: '06',
  },
  {
    id: 'codepartner',
    label: 'CODEPARTNER',
    shortLabel: 'CODEPARTNER',
    description: 'Your Code. Your Vision. Your AI Partner.',
    route: '/agents/codepartner',
    code: '07',
  },
  {
    id: 'my-agents',
    label: 'My Agents',
    shortLabel: 'MY AGENTS',
    description: 'Isolated intelligence vault for every agent module.',
    route: '/my-agents',
    code: '08',
  },
];

export type OmnitrixSectionId =
  | 'alien-database'
  | 'transformations'
  | 'omnitrix-ai'
  | 'dna-scanner'
  | 'games'
  | 'gallery'
  | 'settings';

export interface OmnitrixOption {
  id: OmnitrixSectionId;
  label: string;
  shortLabel: string;
  description: string;
  aiPrompt: string;
  code: string;
}

export const OMNITRIX_OPTIONS: OmnitrixOption[] = [
  {
    id: 'alien-database',
    label: 'Alien Database',
    shortLabel: 'DATABASE',
    description: 'Alien species and their abilities.',
    aiPrompt: 'Accessing Codon Stream species archive.',
    code: '01',
  },
  {
    id: 'transformations',
    label: 'Transformations',
    shortLabel: 'TRANSFORM',
    description: 'Explore transformation experiences.',
    aiPrompt: 'DNA reconfiguration chamber calibrated.',
    code: '02',
  },
  {
    id: 'gallery',
    label: 'Gallery',
    shortLabel: 'GALLERY',
    description: 'Explore visual collections.',
    aiPrompt: 'Holographic schematic vault unlocked.',
    code: '03',
  },
  {
    id: 'omnitrix-ai',
    label: 'Omnitrix AI',
    shortLabel: 'OMNITRIX AI',
    description: 'Interact with the intelligent assistant.',
    aiPrompt: 'Holographic neural core standing by.',
    code: '04',
  },
  {
    id: 'settings',
    label: 'Settings',
    shortLabel: 'SETTINGS',
    description: 'Configure the Omnitrix interface.',
    aiPrompt: 'Core calibration parameters accessible.',
    code: '05',
  },
  {
    id: 'games',
    label: 'Games',
    shortLabel: 'MISSION HUB',
    description: 'Interactive alien-themed experiences.',
    aiPrompt: 'Combat reflex & sequence trials loaded.',
    code: '06',
  },
  {
    id: 'dna-scanner',
    label: 'DNA Scanner',
    shortLabel: 'DNA SCAN',
    description: 'Explore alien DNA and scanning.',
    aiPrompt: 'Bio-signature spectrograph ready.',
    code: '07',
  },
];

export interface AlienSpecies {
  id: string;
  name: string;
  species: string;
  homeworld: string;
  classification: 'Pyrokinetic' | 'Kinetic' | 'Crystalline' | 'Strength' | 'Techno' | 'Spectral' | 'Intellect' | 'Cosmic';
  dnaCode: string;
  frequencyHz: number;
  summary: string;
  abilities: string[];
  weakness: string;
  stats: {
    power: number;
    speed: number;
    durability: number;
    intelligence: number;
    energy: number;
  };
  accentHex: string;
}

export const ALIEN_SPECIES: AlienSpecies[] = [
  {
    id: 'heatblast',
    name: 'Heatblast',
    species: 'Pyronite',
    homeworld: 'Pyros',
    classification: 'Pyrokinetic',
    dnaCode: 'PYR-001-ALPHA',
    frequencyHz: 432,
    summary:
      'A plasma-based lifeform composed of superheated magma encased in dark volcanic rock, capable of generating and sculpting solar-grade firestorms.',
    abilities: ['Pyrokinesis', 'Thermal Flight', 'Magma Terrakinesis', 'Heat Absorption'],
    weakness: 'Sudden immersion in high-volume water suppresses flame output.',
    stats: { power: 86, speed: 68, durability: 82, intelligence: 64, energy: 95 },
    accentHex: '#FF7A18',
  },
  {
    id: 'xlr8',
    name: 'XLR8',
    species: 'Kineceleran',
    homeworld: 'Kinet',
    classification: 'Kinetic',
    dnaCode: 'KIN-002-VEL',
    frequencyHz: 785,
    summary:
      'An aerodynamic, wheeled velociraptor-like alien engineered for extreme acceleration, capable of exceeding 500 mph and manipulating localized friction.',
    abilities: ['Hyper-Velocity', 'Friction Manipulation', 'Vortex Generation', 'Retractable Visor'],
    weakness: 'Magnetic fields and adhesive surfaces disrupt wheel traction.',
    stats: { power: 62, speed: 99, durability: 58, intelligence: 72, energy: 74 },
    accentHex: '#006BFF',
  },
  {
    id: 'diamondhead',
    name: 'Diamondhead',
    species: 'Petrosapien',
    homeworld: 'Petropia',
    classification: 'Crystalline',
    dnaCode: 'PET-003-CRYS',
    frequencyHz: 518,
    summary:
      'Silicon-based living crystal organism whose body refracts directed energy beams and reshapes limbs into razor-sharp constructs and shields.',
    abilities: ['Crystallokinesis', 'Energy Refraction', 'Diamond Armor', 'Crystal Projectiles'],
    weakness: 'High-amplitude sonic resonance can fracture crystalline matrices.',
    stats: { power: 84, speed: 56, durability: 96, intelligence: 70, energy: 78 },
    accentHex: '#38BDF8',
  },
  {
    id: 'four-arms',
    name: 'Four Arms',
    species: 'Tetramand',
    homeworld: 'Khoros',
    classification: 'Strength',
    dnaCode: 'TET-004-FOR',
    frequencyHz: 294,
    summary:
      'Twelve-foot armored warrior boasting four muscular arms, dense plated skin, and shockwave-producing clap impacts.',
    abilities: ['Titan Strength', 'Sonic Clap Shockwave', 'Seismic Leap', 'Combat Reflexes'],
    weakness: 'Large frame reduces agility inside tight, confined corridors.',
    stats: { power: 97, speed: 54, durability: 92, intelligence: 58, energy: 45 },
    accentHex: '#EF4444',
  },
  {
    id: 'upgrade',
    name: 'Upgrade',
    species: 'Galvanic Mechamorph',
    homeworld: 'Galvan B',
    classification: 'Techno',
    dnaCode: 'GME-005-SYN',
    frequencyHz: 640,
    summary:
      'Nanotechnological liquid-metal entity that merges seamlessly with machinery, upgrading ordinary hardware into hyper-advanced alien weaponry.',
    abilities: ['Technopathy', 'Bio-Mechanical Fusion', 'Optic Plasma Beam', 'Liquid Morphing'],
    weakness: 'High-voltage electrical surges and EMP discharges destabilize nanites.',
    stats: { power: 74, speed: 70, durability: 80, intelligence: 88, energy: 89 },
    accentHex: '#B7FF00',
  },
  {
    id: 'grey-matter',
    name: 'Grey Matter',
    species: 'Galvan',
    homeworld: 'Galvan Prime',
    classification: 'Intellect',
    dnaCode: 'GAL-006-INT',
    frequencyHz: 912,
    summary:
      'Five-inch amphibious genius possessing hyper-analytical cognition, capable of reverse-engineering interstellar technology on sight.',
    abilities: ['Hyper-Intelligence', 'Micro-Infiltration', 'Wall Adhesion', 'Technical Mastery'],
    weakness: 'Minimal physical strength makes direct close-quarters combat hazardous.',
    stats: { power: 18, speed: 62, durability: 25, intelligence: 100, energy: 40 },
    accentHex: '#A3E635',
  },
  {
    id: 'ghostfreak',
    name: 'Ghostfreak',
    species: 'Ectonurite',
    homeworld: 'Anur Phaetos',
    classification: 'Spectral',
    dnaCode: 'ECT-007-PHM',
    frequencyHz: 360,
    summary:
      'Trans-dimensional phantom organism whose consciousness exists across every strand of its DNA, enabling phase-shifting and possession.',
    abilities: ['Intangibility', 'Invisibility', 'Possession', 'Telekinesis'],
    weakness: 'Direct unfiltered solar radiation burns through outer protective skin.',
    stats: { power: 78, speed: 77, durability: 75, intelligence: 81, energy: 85 },
    accentHex: '#818CF8',
  },
  {
    id: 'feedback',
    name: 'Feedback',
    species: 'Conductoid',
    homeworld: 'Teslavorr Nebula',
    classification: 'Techno',
    dnaCode: 'CND-008-ARC',
    frequencyHz: 845,
    summary:
      'Bio-electric conductor alien equipped with cranial antennae and tail plugs that siphon, store, and redirect massive plasma discharges.',
    abilities: ['Energy Absorption', 'Electrokinesis', 'Radio-Wave Sensing', 'Arc Propulsion'],
    weakness: 'Requires external energy sources when internal capacitor reserves deplete.',
    stats: { power: 82, speed: 80, durability: 72, intelligence: 73, energy: 98 },
    accentHex: '#006BFF',
  },
  {
    id: 'alien-x',
    name: 'Alien X',
    species: 'Celestialsapien',
    homeworld: 'Forge of Creation',
    classification: 'Cosmic',
    dnaCode: 'CEL-010-OMN',
    frequencyHz: 999,
    summary:
      'Omnipotent starfield entity housing dual internal voices of Bellicus and Serena; consensus unlocks unrestricted spacetime alteration.',
    abilities: ['Reality Warping', 'Spacetime Control', 'Invulnerability', 'Cosmic Regeneration'],
    weakness: 'Requires unanimous internal consensus before executing physical action.',
    stats: { power: 100, speed: 95, durability: 100, intelligence: 96, energy: 100 },
    accentHex: '#E2E8F0',
  },
];

export interface GalleryItem {
  id: string;
  title: string;
  category: 'Hardware' | 'Schematic' | 'Core Evolution';
  subtitle: string;
  description: string;
  imageUrl?: string;
  schematicType?: 'prototype' | 'recalibrated' | 'codon-core' | 'orbital-hud';
}

export const GALLERY_ITEMS: GalleryItem[] = [
  {
    id: 'nextgen-blueprint',
    title: 'Omnitrix Next-Gen Core',
    category: 'Hardware',
    subtitle: 'Full Holographic Console Render',
    description:
      'Primary cobalt-and-lime dual-glass architecture pairing seven orbital selection capsules with a central holographic AI core.',
    imageUrl: '/assets/aistudio/image_7534faf7.png',
  },
  {
    id: 'nextgen-mk1-render',
    title: 'Omnitrix Studio Prototype',
    category: 'Hardware',
    subtitle: 'Obsidian Pedestal Concept',
    description:
      'Studio concept study exploring luminous cyan-blue glass refraction and stepped dark gunmetal pedestal geometry.',
    imageUrl: '/assets/aistudio/a4753e30-5a7c-4f72-b16d-5eb0c49367cf_4d745800.png',
  },
  {
    id: 'codon-dial-schematic',
    title: 'Codon Stream Dial Matrix',
    category: 'Schematic',
    subtitle: 'Radial Bezel & Detent Geometry',
    description:
      'Precision concentric titanium-glass rings engineered for 360-degree magnetic induction and zero-friction holographic projection.',
    schematicType: 'codon-core',
  },
  {
    id: 'prototype-mk1',
    title: 'Prototype Mk.I Containment',
    category: 'Core Evolution',
    subtitle: 'Original Galvanic Wrist Chassis',
    description:
      'First-generation Omnitrix containment housing built by Azmuth to archive 1,000,912 sentient galactic DNA samples.',
    schematicType: 'prototype',
  },
  {
    id: 'recalibrated-mk2',
    title: 'Recalibrated Bio-Link',
    category: 'Core Evolution',
    subtitle: 'Streamlined Hologram Matrix',
    description:
      'Auto-recalibrated slim chassis introducing direct three-dimensional holographic projection and rapid playlist cycling.',
    schematicType: 'recalibrated',
  },
  {
    id: 'orbital-hud-spec',
    title: 'Orbital HUD Telemetry Grid',
    category: 'Schematic',
    subtitle: 'Spatial Interface Projection',
    description:
      'Real-time spatial coordinate mapping linking DNA waveform alignment with biometric safety limiters.',
    schematicType: 'orbital-hud',
  },
];
