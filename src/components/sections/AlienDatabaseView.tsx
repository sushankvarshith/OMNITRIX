import React, { useMemo, useState } from 'react';
import { Search, Sparkles } from 'lucide-react';
import { ALIEN_SPECIES, type AlienSpecies } from '../../data/omnitrixData';
import { soundEngine } from '../../utils/soundEngine';
import { AlienSpeciesGlyph } from '../OmnitrixIcons';

interface AlienDatabaseViewProps {
  onStartTransformation: (alienId: string) => void;
}

const CATEGORIES = [
  'All',
  'Pyrokinetic',
  'Kinetic',
  'Crystalline',
  'Strength',
  'Techno',
  'Intellect',
  'Spectral',
  'Cosmic',
] as const;

export const AlienDatabaseView: React.FC<AlienDatabaseViewProps> = ({
  onStartTransformation,
}) => {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('All');
  const [selectedAlien, setSelectedAlien] = useState<AlienSpecies>(ALIEN_SPECIES[0]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ALIEN_SPECIES.filter((alien) => {
      const matchesCat = category === 'All' || alien.classification === category;
      const matchesQuery =
        !q ||
        alien.name.toLowerCase().includes(q) ||
        alien.species.toLowerCase().includes(q) ||
        alien.homeworld.toLowerCase().includes(q) ||
        alien.abilities.some((ab) => ab.toLowerCase().includes(q));
      return matchesCat && matchesQuery;
    });
  }, [search, category]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 h-full">
      {/* Left: Search, Category Filters & Species List */}
      <div className="lg:col-span-5 flex flex-col gap-4 min-h-0">
        <div className="relative">
          <Search className="w-4 h-4 text-[#7C95B8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search species, homeworld, or ability..."
            className="w-full h-10 pl-10 pr-4 rounded-xl bg-[#060C18]/90 border border-[#006BFF]/35 text-sm text-white placeholder:text-[#7C95B8] focus:outline-none focus:border-[#B7FF00]/75"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                soundEngine.playTick();
                setCategory(cat);
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                category === cat
                  ? 'bg-[#B7FF00] text-[#030407] font-semibold shadow-[0_0_12px_rgba(183,255,0,0.4)]'
                  : 'bg-[#091224] text-[#9FB3CE] border border-[#006BFF]/25 hover:border-[#006BFF]/60 hover:text-white'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto omni-scroll pr-1 space-y-2 max-h-[380px] lg:max-h-[430px]">
          {filtered.length === 0 ? (
            <div className="p-6 rounded-2xl border border-[#006BFF]/25 bg-[#070E1B]/70 text-center text-sm text-[#9FB3CE]">
              No species match your current filter.
            </div>
          ) : (
            filtered.map((alien) => {
              const active = alien.id === selectedAlien.id;
              return (
                <button
                  key={alien.id}
                  type="button"
                  onClick={() => {
                    soundEngine.playHover();
                    setSelectedAlien(alien);
                  }}
                  className={`w-full flex items-center gap-3.5 p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                    active
                      ? 'bg-[#0C1930]/85 border-[#B7FF00]/70 shadow-[0_0_20px_rgba(183,255,0,0.16)]'
                      : 'bg-[#070D19]/75 border-[#006BFF]/25 hover:border-[#006BFF]/60'
                  }`}
                >
                  <AlienSpeciesGlyph alienId={alien.id} color={alien.accentHex} className="w-11 h-11 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-sm font-semibold text-white truncate">
                        {alien.name}
                      </span>
                      <span className="font-mono-tech text-[10.5px] text-[#9FB3CE] shrink-0">
                        {alien.dnaCode}
                      </span>
                    </div>
                    <p className="text-xs text-[#9FB3CE] mt-0.5 truncate">
                      {alien.species} · {alien.homeworld}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right: Selected Species Dossier */}
      <div className="lg:col-span-7 rounded-2xl border border-[#006BFF]/35 bg-[#060C18]/80 p-5 sm:p-6 flex flex-col justify-between gap-5">
        <div>
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-white/10">
            <div className="flex items-center gap-4">
              <div className="p-2 rounded-2xl bg-[#081224] border border-[#006BFF]/40">
                <AlienSpeciesGlyph
                  alienId={selectedAlien.id}
                  color={selectedAlien.accentHex}
                  className="w-16 h-16"
                />
              </div>
              <div>
                <h3 className="font-display text-2xl font-bold text-white tracking-wide">
                  {selectedAlien.name}
                </h3>
                <p className="text-xs text-[#9FB3CE] mt-1">
                  {selectedAlien.species} · Homeworld: {selectedAlien.homeworld} · {selectedAlien.classification}
                </p>
              </div>
            </div>

            <div className="text-right">
              <span className="block font-mono-tech text-[11px] text-[#B7FF00]">
                {selectedAlien.dnaCode}
              </span>
              <span className="block font-mono-tech text-xs text-[#8DA2C0] mt-0.5">
                Resonance {selectedAlien.frequencyHz} Hz
              </span>
            </div>
          </div>

          <p className="mt-4 text-sm leading-relaxed text-[#D7E4F8]">{selectedAlien.summary}</p>

          {/* Power Matrix */}
          <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
            {(
              [
                ['Combat Power', selectedAlien.stats.power],
                ['Velocity', selectedAlien.stats.speed],
                ['Durability', selectedAlien.stats.durability],
                ['Intelligence', selectedAlien.stats.intelligence],
                ['Energy Output', selectedAlien.stats.energy],
              ] as const
            ).map(([label, val]) => (
              <div key={label}>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-[#9FB3CE]">{label}</span>
                  <span className="font-mono-tech text-white">{val}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-[#0D182C] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${val}%`,
                      background: `linear-gradient(90deg, #006BFF, ${selectedAlien.accentHex})`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="mt-5 pt-4 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <h4 className="text-xs font-display tracking-wider text-[#B7FF00] uppercase mb-2">
                Primary Abilities
              </h4>
              <p className="text-xs leading-relaxed text-[#D7E4F8]">
                {selectedAlien.abilities.join(' · ')}
              </p>
            </div>
            <div>
              <h4 className="text-xs font-display tracking-wider text-[#7DB4FF] uppercase mb-2">
                Known Vulnerability
              </h4>
              <p className="text-xs leading-relaxed text-[#9FB3CE]">{selectedAlien.weakness}</p>
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={() => {
              soundEngine.playSelect();
              onStartTransformation(selectedAlien.id);
            }}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#B7FF00] text-[#030407] font-display text-xs font-bold tracking-wider uppercase shadow-[0_0_24px_rgba(183,255,0,0.45)] hover:bg-[#CAFF4D] transition-all cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            Load Transformation Sequence
          </button>
        </div>
      </div>
    </div>
  );
};
