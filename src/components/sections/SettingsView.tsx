import React from 'react';
import { RotateCcw } from 'lucide-react';
import { soundEngine } from '../../utils/soundEngine';

export interface OmnitrixSettings {
  soundEnabled: boolean;
  volume: number;
  glowIntensity: number;
  sensitivity: number;
  autoSnap: boolean;
  is3DMode: boolean;
  reducedMotion: boolean;
}

interface SettingsViewProps {
  settings: OmnitrixSettings;
  onChange: (next: OmnitrixSettings) => void;
  onReset: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onChange,
  onReset,
}) => {
  const toggleField = (key: 'soundEnabled' | 'autoSnap' | 'is3DMode' | 'reducedMotion') => {
    soundEngine.playTick();
    onChange({ ...settings, [key]: !settings[key] });
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
      {/* Audio & Tactile Physics */}
      <div className="rounded-2xl border border-[#006BFF]/35 bg-[#060C18]/85 p-5 space-y-5">
        <h3 className="font-display text-sm font-semibold text-white tracking-wider">
          AUDIO & ORBITAL PHYSICS
        </h3>

        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-white">Synthesized Interface Audio</p>
            <p className="text-xs text-[#9FB3CE]">Magnetic detent clicks & transformation chimes</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.soundEnabled}
            onClick={() => toggleField('soundEnabled')}
            className={`w-12 h-6 rounded-full p-0.5 transition-colors cursor-pointer ${
              settings.soundEnabled ? 'bg-[#B7FF00]' : 'bg-[#162238]'
            }`}
          >
            <span
              className={`block w-5 h-5 rounded-full bg-[#030407] transition-transform ${
                settings.soundEnabled ? 'translate-x-6' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <label htmlFor="set-volume" className="text-[#9FB3CE]">
              Master Audio Gain
            </label>
            <span className="font-mono-tech text-white">{Math.round(settings.volume * 100)}%</span>
          </div>
          <input
            id="set-volume"
            type="range"
            min={0.05}
            max={0.8}
            step={0.05}
            value={settings.volume}
            onChange={(e) => onChange({ ...settings, volume: Number(e.target.value) })}
            className="w-full accent-[#B7FF00] cursor-pointer"
          />
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <label htmlFor="set-sens" className="text-[#9FB3CE]">
              Dial Drag Sensitivity
            </label>
            <span className="font-mono-tech text-white">{settings.sensitivity.toFixed(1)}x</span>
          </div>
          <input
            id="set-sens"
            type="range"
            min={0.6}
            max={1.8}
            step={0.1}
            value={settings.sensitivity}
            onChange={(e) => onChange({ ...settings, sensitivity: Number(e.target.value) })}
            className="w-full accent-[#006BFF] cursor-pointer"
          />
        </div>

        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-white">Auto-Snap Orbital Detents</p>
            <p className="text-xs text-[#9FB3CE]">Align closest option to bottom selector on release</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.autoSnap}
            onClick={() => toggleField('autoSnap')}
            className={`w-12 h-6 rounded-full p-0.5 transition-colors cursor-pointer ${
              settings.autoSnap ? 'bg-[#B7FF00]' : 'bg-[#162238]'
            }`}
          >
            <span
              className={`block w-5 h-5 rounded-full bg-[#030407] transition-transform ${
                settings.autoSnap ? 'translate-x-6' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Visual Lighting & Motion */}
      <div className="rounded-2xl border border-[#006BFF]/35 bg-[#060C18]/85 p-5 flex flex-col justify-between space-y-5">
        <div className="space-y-5">
          <h3 className="font-display text-sm font-semibold text-white tracking-wider">
            OPTICS & HOLOGRAPHIC LIGHTING
          </h3>

          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <label htmlFor="set-glow" className="text-[#9FB3CE]">
                Cobalt & Acid-Lime Bloom Intensity
              </label>
              <span className="font-mono-tech text-white">
                {Math.round(settings.glowIntensity * 100)}%
              </span>
            </div>
            <input
              id="set-glow"
              type="range"
              min={0.4}
              max={1.4}
              step={0.05}
              value={settings.glowIntensity}
              onChange={(e) => onChange({ ...settings, glowIntensity: Number(e.target.value) })}
              className="w-full accent-[#B7FF00] cursor-pointer"
            />
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-white">3D Perspective Parallax</p>
              <p className="text-xs text-[#9FB3CE]">Spatial dial tilt responding to pointer motion</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.is3DMode}
              onClick={() => toggleField('is3DMode')}
              className={`w-12 h-6 rounded-full p-0.5 transition-colors cursor-pointer ${
                settings.is3DMode ? 'bg-[#B7FF00]' : 'bg-[#162238]'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-[#030407] transition-transform ${
                  settings.is3DMode ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-white">Reduced Motion Mode</p>
              <p className="text-xs text-[#9FB3CE]">Disable ambient particles and continuous ring spin</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.reducedMotion}
              onClick={() => toggleField('reducedMotion')}
              className={`w-12 h-6 rounded-full p-0.5 transition-colors cursor-pointer ${
                settings.reducedMotion ? 'bg-[#B7FF00]' : 'bg-[#162238]'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-[#030407] transition-transform ${
                  settings.reducedMotion ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            soundEngine.playSelect();
            onReset();
          }}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full border border-[#006BFF]/50 text-xs font-display tracking-wider uppercase text-white hover:border-[#B7FF00] transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Restore Factory Calibration
        </button>
      </div>
    </div>
  );
};
