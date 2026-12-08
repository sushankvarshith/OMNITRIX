import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Radar, RefreshCw } from 'lucide-react';
import { ALIEN_SPECIES } from '../../data/omnitrixData';
import { soundEngine } from '../../utils/soundEngine';
import { AlienSpeciesGlyph } from '../OmnitrixIcons';

export const DnaScannerView: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [targetIndex, setTargetIndex] = useState<number>(() =>
    Math.floor(Math.random() * ALIEN_SPECIES.length)
  );
  const [scannerFreq, setScannerFreq] = useState<number>(500);
  const [phaseShift, setPhaseShift] = useState<number>(45);
  const [lockedSpeciesId, setLockedSpeciesId] = useState<string | null>(null);

  const targetAlien = ALIEN_SPECIES[targetIndex];

  const matchAccuracy = useMemo(() => {
    const freqDiff = Math.abs(scannerFreq - targetAlien.frequencyHz);
    const freqScore = Math.max(0, 100 - freqDiff / 3.2);
    const phaseDiff = Math.abs(phaseShift - 50);
    const phaseScore = Math.max(0, 100 - phaseDiff * 1.4);
    return Math.round(freqScore * 0.72 + phaseScore * 0.28);
  }, [scannerFreq, phaseShift, targetAlien.frequencyHz]);

  useEffect(() => {
    if (matchAccuracy >= 95 && lockedSpeciesId !== targetAlien.id) {
      setLockedSpeciesId(targetAlien.id);
      soundEngine.playSelect();
    }
  }, [matchAccuracy, lockedSpeciesId, targetAlien.id]);

  // Live spectrograph oscilloscope canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let time = 0;

    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      // Subtle coordinate grid
      ctx.strokeStyle = 'rgba(0, 107, 255, 0.14)';
      ctx.lineWidth = 1;
      for (let x = 0; x < w; x += 36) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y < h; y += 36) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      // Target unknown alien wave (cobalt blue)
      ctx.beginPath();
      ctx.strokeStyle = '#006BFF';
      ctx.lineWidth = 2.4;
      const targetFreqNorm = targetAlien.frequencyHz / 110;
      for (let x = 0; x < w; x++) {
        const y =
          h / 2 +
          Math.sin((x / w) * Math.PI * targetFreqNorm + time * 0.04) * (h * 0.28) +
          Math.cos((x / w) * Math.PI * 3.1 - time * 0.025) * (h * 0.09);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // User tuned scanner wave (acid lime)
      ctx.beginPath();
      ctx.strokeStyle = '#B7FF00';
      ctx.lineWidth = 2.2;
      const scanFreqNorm = scannerFreq / 110;
      const phaseOffset = ((phaseShift - 50) / 50) * Math.PI;
      for (let x = 0; x < w; x++) {
        const y =
          h / 2 +
          Math.sin((x / w) * Math.PI * scanFreqNorm + time * 0.04 + phaseOffset) * (h * 0.28) +
          Math.cos((x / w) * Math.PI * 3.1 - time * 0.025 + phaseOffset * 0.5) * (h * 0.09);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      time += 1;
      animId = requestAnimationFrame(draw);
    };

    draw();
    return () => cancelAnimationFrame(animId);
  }, [scannerFreq, phaseShift, targetAlien.frequencyHz]);

  const sampleNewSignature = () => {
    soundEngine.playScan();
    const nextIdx = (targetIndex + 1 + Math.floor(Math.random() * (ALIEN_SPECIES.length - 1))) % ALIEN_SPECIES.length;
    setTargetIndex(nextIdx);
    setLockedSpeciesId(null);
    setScannerFreq(240 + Math.floor(Math.random() * 680));
    setPhaseShift(20 + Math.floor(Math.random() * 60));
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left: Live Spectrograph & Frequency Sliders */}
      <div className="lg:col-span-7 rounded-2xl border border-[#006BFF]/35 bg-[#050A14]/90 p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display text-sm font-semibold text-white tracking-wider">
              BIO-SIGNATURE SPECTROGRAPH
            </h3>
            <p className="text-xs text-[#9FB3CE] mt-0.5">
              Align the acid-lime scanner wave with the cobalt alien DNA trace (target: 95%+ match).
            </p>
          </div>
          <div className="text-right">
            <span className="font-mono-tech text-xl font-bold text-[#B7FF00]">
              {matchAccuracy}%
            </span>
            <span className="block text-[10px] font-mono-tech text-[#9FB3CE]">SYNC</span>
          </div>
        </div>

        <div className="relative rounded-xl overflow-hidden border border-[#006BFF]/30 bg-[#03060D]">
          <canvas ref={canvasRef} width={620} height={220} className="w-full h-48 sm:h-56 block" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <label htmlFor="dna-freq" className="text-[#9FB3CE]">
                Resonance Frequency
              </label>
              <span className="font-mono-tech text-white">{scannerFreq} Hz</span>
            </div>
            <input
              id="dna-freq"
              type="range"
              min={200}
              max={1020}
              value={scannerFreq}
              onChange={(e) => setScannerFreq(Number(e.target.value))}
              className="w-full accent-[#B7FF00] cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <label htmlFor="dna-phase" className="text-[#9FB3CE]">
                Harmonic Phase
              </label>
              <span className="font-mono-tech text-white">{phaseShift}°</span>
            </div>
            <input
              id="dna-phase"
              type="range"
              min={0}
              max={100}
              value={phaseShift}
              onChange={(e) => setPhaseShift(Number(e.target.value))}
              className="w-full accent-[#006BFF] cursor-pointer"
            />
          </div>
        </div>

        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            onClick={sampleNewSignature}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-[#006BFF]/50 text-xs font-medium text-white hover:border-[#B7FF00] transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Capture New Bio-Sample
          </button>
          <span className="font-mono-tech text-xs text-[#8CA3C4]">
            Target Sample #{targetIndex + 1}
          </span>
        </div>
      </div>

      {/* Right: Identification Result */}
      <div className="lg:col-span-5 rounded-2xl border border-[#006BFF]/35 bg-[#060C18]/85 p-5 flex flex-col items-center justify-center text-center">
        {lockedSpeciesId ? (
          <div className="flex flex-col items-center gap-3">
            <span className="font-mono-tech text-xs text-[#B7FF00]">
              DNA MATCH CONFIRMED
            </span>
            <AlienSpeciesGlyph
              alienId={targetAlien.id}
              color={targetAlien.accentHex}
              className="w-24 h-24 animate-omni-float"
            />
            <h4 className="font-display text-2xl font-bold text-white">{targetAlien.name}</h4>
            <p className="text-xs text-[#9FB3CE]">
              {targetAlien.species} · Homeworld: {targetAlien.homeworld}
            </p>
            <p className="text-xs leading-relaxed text-[#D7E4F8] max-w-xs mt-1">
              {targetAlien.summary}
            </p>
            <span className="mt-2 font-mono-tech text-[11px] text-[#7DB4FF]">
              {targetAlien.dnaCode} · {targetAlien.frequencyHz} Hz
            </span>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 max-w-xs">
            <div className="w-20 h-20 rounded-full border border-dashed border-[#006BFF]/60 flex items-center justify-center text-[#006BFF]">
              <Radar className="w-9 h-9 animate-pulse" />
            </div>
            <h4 className="font-display text-lg font-semibold text-white">
              Unknown Genetic Sample
            </h4>
            <p className="text-xs leading-relaxed text-[#9FB3CE]">
              Adjust the frequency and harmonic phase sliders until synchronization reaches at least 95% to decode the species identity.
            </p>
            <div className="w-full h-2 rounded-full bg-[#0D172B] overflow-hidden mt-2">
              <div
                className="h-full rounded-full transition-all duration-150"
                style={{
                  width: `${matchAccuracy}%`,
                  background: 'linear-gradient(90deg, #006BFF, #B7FF00)',
                }}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
