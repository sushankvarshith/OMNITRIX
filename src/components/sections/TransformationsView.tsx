import React, { useEffect, useState } from 'react';
import { RotateCcw, Zap } from 'lucide-react';
import { ALIEN_SPECIES } from '../../data/omnitrixData';
import { soundEngine } from '../../utils/soundEngine';
import { AlienSpeciesGlyph, OmnitrixHourglassIcon } from '../OmnitrixIcons';

interface TransformationsViewProps {
  initialAlienId?: string;
}

type TransformPhase = 'standby' | 'charging' | 'morphing' | 'active';

export const TransformationsView: React.FC<TransformationsViewProps> = ({
  initialAlienId,
}) => {
  const [selectedId, setSelectedId] = useState<string>(
    initialAlienId || ALIEN_SPECIES[0].id
  );
  const [phase, setPhase] = useState<TransformPhase>('standby');
  const [chargeLevel, setChargeLevel] = useState<number>(100);

  const alien = ALIEN_SPECIES.find((a) => a.id === selectedId) ?? ALIEN_SPECIES[0];

  useEffect(() => {
    if (initialAlienId) {
      setSelectedId(initialAlienId);
      setPhase('standby');
    }
  }, [initialAlienId]);

  useEffect(() => {
    if (phase !== 'active') return;
    const interval = window.setInterval(() => {
      setChargeLevel((prev) => {
        if (prev <= 2) {
          setPhase('standby');
          soundEngine.playTick();
          return 100;
        }
        return prev - 2;
      });
    }, 300);
    return () => window.clearInterval(interval);
  }, [phase]);

  const triggerTransformation = () => {
    if (phase === 'charging' || phase === 'morphing') return;
    soundEngine.playTransform();
    setChargeLevel(100);
    setPhase('charging');

    window.setTimeout(() => {
      setPhase('morphing');
    }, 550);

    window.setTimeout(() => {
      setPhase('active');
    }, 1450);
  };

  const resetForm = () => {
    soundEngine.playTick();
    setPhase('standby');
    setChargeLevel(100);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
      {/* Left: Alien Form Selector */}
      <div className="lg:col-span-4 flex flex-col gap-2.5 max-h-[460px] overflow-y-auto omni-scroll pr-1">
        {ALIEN_SPECIES.map((item) => {
          const isCurrent = item.id === selectedId;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                soundEngine.playTick();
                setSelectedId(item.id);
                setPhase('standby');
                setChargeLevel(100);
              }}
              className={`flex items-center gap-3 p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                isCurrent
                  ? 'bg-[#0C1930]/90 border-[#B7FF00]/75 shadow-[0_0_20px_rgba(183,255,0,0.18)]'
                  : 'bg-[#070E1C]/75 border-[#006BFF]/25 hover:border-[#006BFF]/60'
              }`}
            >
              <AlienSpeciesGlyph alienId={item.id} color={item.accentHex} className="w-10 h-10 shrink-0" />
              <div className="min-w-0">
                <div className="font-display text-sm font-semibold text-white truncate">
                  {item.name}
                </div>
                <div className="text-xs text-[#9FB3CE] truncate">{item.species}</div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Right: Transformation Chamber */}
      <div className="lg:col-span-8 rounded-2xl border border-[#006BFF]/40 bg-[#050A14]/90 p-6 flex flex-col items-center justify-between relative overflow-hidden min-h-[420px]">
        {/* Energy pulse background */}
        <div
          className="absolute inset-0 pointer-events-none transition-all duration-700"
          style={{
            background:
              phase === 'morphing'
                ? 'radial-gradient(circle, rgba(183,255,0,0.45) 0%, rgba(0,107,255,0.2) 55%, transparent 80%)'
                : phase === 'active'
                  ? `radial-gradient(circle, ${alien.accentHex}26 0%, rgba(0,107,255,0.12) 55%, transparent 80%)`
                  : 'radial-gradient(circle, rgba(0,107,255,0.15) 0%, transparent 70%)',
          }}
        />

        {/* Top Telemetry */}
        <div className="relative z-10 w-full flex items-center justify-between gap-4">
          <div>
            <span className="font-mono-tech text-xs text-[#B7FF00]">
              {phase === 'standby' && 'CORE STANDBY'}
              {phase === 'charging' && 'BIO-ENERGY SURGE'}
              {phase === 'morphing' && 'RECONFIGURING DNA STRANDS'}
              {phase === 'active' && `ACTIVE FORM: ${alien.name.toUpperCase()}`}
            </span>
          </div>
          <div className="font-mono-tech text-xs text-[#9FB3CE]">
            Stability: {chargeLevel}%
          </div>
        </div>

        {/* Center Morph Visualizer */}
        <div className="relative z-10 my-6 flex flex-col items-center justify-center">
          <div
            className={`relative w-48 h-48 rounded-full flex items-center justify-center border-2 transition-all duration-500 ${
              phase === 'morphing'
                ? 'scale-125 border-[#B7FF00] shadow-[0_0_80px_rgba(183,255,0,0.85)]'
                : phase === 'charging'
                  ? 'scale-110 border-[#006BFF] shadow-[0_0_50px_rgba(0,107,255,0.8)]'
                  : phase === 'active'
                    ? 'scale-105 border-[#B7FF00]/80 shadow-[0_0_45px_rgba(183,255,0,0.4)]'
                    : 'border-[#006BFF]/50 shadow-[0_0_30px_rgba(0,107,255,0.28)]'
            }`}
          >
            <div className="absolute inset-2 rounded-full border border-dashed border-[#006BFF]/50 animate-omni-spin-slow" />
            {phase === 'active' ? (
              <AlienSpeciesGlyph
                alienId={alien.id}
                color={alien.accentHex}
                className="w-32 h-32 animate-omni-float"
              />
            ) : (
              <OmnitrixHourglassIcon
                className={`w-28 h-28 text-[#B7FF00] transition-transform duration-500 ${
                  phase === 'morphing' ? 'rotate-180 scale-110' : ''
                }`}
              />
            )}
          </div>

          <div className="mt-5 text-center max-w-md">
            <h3 className="font-display text-xl font-bold text-white">{alien.name}</h3>
            <p className="text-xs text-[#9FB3CE] mt-1">
              {phase === 'active'
                ? `${alien.species} genome locked. Abilities online: ${alien.abilities.join(', ')}.`
                : `Engage the Omnitrix core to initiate genetic reconfiguration into ${alien.species}.`}
            </p>
          </div>
        </div>

        {/* Bottom Controls */}
        <div className="relative z-10 w-full flex flex-col sm:flex-row items-center justify-between gap-4 pt-3 border-t border-white/10">
          <div className="w-full sm:w-56">
            <div className="h-2 rounded-full bg-[#0C1628] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${chargeLevel}%`,
                  background: chargeLevel < 25 ? '#EF4444' : 'linear-gradient(90deg, #006BFF, #B7FF00)',
                }}
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            {phase === 'active' && (
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-[#006BFF]/50 text-xs font-medium text-white hover:border-[#B7FF00] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Revert Form
              </button>
            )}
            <button
              type="button"
              onClick={triggerTransformation}
              disabled={phase === 'charging' || phase === 'morphing'}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#B7FF00] text-[#030407] font-display text-xs font-bold tracking-wider uppercase shadow-[0_0_25px_rgba(183,255,0,0.5)] hover:bg-[#CAFF4D] disabled:opacity-50 transition-all cursor-pointer"
            >
              <Zap className="w-4 h-4" />
              {phase === 'active' ? 'Re-Transform' : 'Activate Transformation'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
