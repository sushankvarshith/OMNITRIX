import React, { useState } from 'react';
import { X, ZoomIn } from 'lucide-react';
import { GALLERY_ITEMS, type GalleryItem } from '../../data/omnitrixData';
import { soundEngine } from '../../utils/soundEngine';

const SchematicIllustration: React.FC<{ type: GalleryItem['schematicType'] }> = ({
  type,
}) => {
  return (
    <div className="w-full h-full flex items-center justify-center bg-[#040811] relative overflow-hidden">
      <div
        className="absolute inset-0 opacity-30"
        style={{
          backgroundImage:
            'radial-gradient(rgba(0,107,255,0.45) 1px, transparent 1px)',
          backgroundSize: '18px 18px',
        }}
      />
      <svg viewBox="0 0 240 160" className="w-4/5 h-4/5 relative z-10" fill="none" aria-hidden="true">
        {type === 'codon-core' && (
          <g>
            <circle cx="120" cy="80" r="58" stroke="#006BFF" strokeWidth="1.8" strokeDasharray="5 4" />
            <circle cx="120" cy="80" r="42" stroke="#B7FF00" strokeWidth="2.4" />
            <circle cx="120" cy="80" r="24" stroke="#6BB2FF" strokeWidth="1.2" />
            <path d="M98 56H142L123 80L142 104H98L117 80L98 56Z" fill="#B7FF00" fillOpacity="0.3" stroke="#B7FF00" strokeWidth="1.6" />
          </g>
        )}
        {type === 'prototype' && (
          <g>
            <rect x="65" y="25" width="110" height="110" rx="55" stroke="#5EA3FF" strokeWidth="2" />
            <circle cx="120" cy="80" r="36" stroke="#B7FF00" strokeWidth="3" />
            <circle cx="120" cy="44" r="5" fill="#B7FF00" />
            <circle cx="120" cy="116" r="5" fill="#B7FF00" />
            <circle cx="84" cy="80" r="5" fill="#B7FF00" />
            <circle cx="156" cy="80" r="5" fill="#B7FF00" />
          </g>
        )}
        {type === 'recalibrated' && (
          <g>
            <circle cx="120" cy="80" r="52" stroke="#006BFF" strokeWidth="2.5" />
            <polygon points="120,38 158,80 120,122 82,80" stroke="#B7FF00" strokeWidth="2" fill="#B7FF00" fillOpacity="0.1" />
            <circle cx="120" cy="80" r="12" fill="#B7FF00" fillOpacity="0.4" stroke="#B7FF00" strokeWidth="1.8" />
          </g>
        )}
        {type === 'orbital-hud' && (
          <g>
            <ellipse cx="120" cy="80" rx="76" ry="30" stroke="#006BFF" strokeWidth="1.5" />
            <ellipse cx="120" cy="80" rx="76" ry="30" stroke="#B7FF00" strokeWidth="1.4" transform="rotate(35 120 80)" />
            <ellipse cx="120" cy="80" rx="76" ry="30" stroke="#6CB2FF" strokeWidth="1.2" transform="rotate(-35 120 80)" />
            <circle cx="120" cy="80" r="10" fill="#B7FF00" />
          </g>
        )}
      </svg>
    </div>
  );
};

export const GalleryView: React.FC = () => {
  const [filter, setFilter] = useState<'All' | GalleryItem['category']>('All');
  const [zoomed, setZoomed] = useState<GalleryItem | null>(null);

  const visibleItems =
    filter === 'All'
      ? GALLERY_ITEMS
      : GALLERY_ITEMS.filter((item) => item.category === filter);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex flex-wrap gap-2">
          {(['All', 'Hardware', 'Schematic', 'Core Evolution'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => {
                soundEngine.playTick();
                setFilter(tab);
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                filter === tab
                  ? 'bg-[#B7FF00] text-[#030407] font-semibold'
                  : 'bg-[#081224] text-[#9FB3CE] border border-[#006BFF]/30 hover:text-white'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
        <span className="font-mono-tech text-xs text-[#8DA2C0]">
          {visibleItems.length} Visual Artifacts
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {visibleItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              soundEngine.playHover();
              setZoomed(item);
            }}
            className="group text-left rounded-2xl border border-[#006BFF]/30 bg-[#060C18]/85 overflow-hidden hover:border-[#B7FF00]/75 transition-all cursor-pointer flex flex-col"
          >
            <div className="relative h-44 w-full overflow-hidden bg-[#040811]">
              {item.imageUrl ? (
                <img
                  src={item.imageUrl}
                  alt={item.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                />
              ) : (
                <SchematicIllustration type={item.schematicType} />
              )}
              <span className="absolute top-3 right-3 w-8 h-8 rounded-full bg-black/70 border border-white/20 flex items-center justify-center text-white opacity-0 group-hover:opacity-100 transition-opacity">
                <ZoomIn className="w-4 h-4" />
              </span>
            </div>

            <div className="p-4 flex-1 flex flex-col justify-between">
              <div>
                <span className="text-[11px] font-mono-tech text-[#B7FF00]">
                  {item.category}
                </span>
                <h3 className="font-display text-sm font-semibold text-white mt-1">
                  {item.title}
                </h3>
                <p className="text-xs text-[#9FB3CE] mt-1 leading-relaxed">
                  {item.description}
                </p>
              </div>
            </div>
          </button>
        ))}
      </div>

      {zoomed && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setZoomed(null)}
        >
          <div
            className="omni-glass-panel max-w-3xl w-full rounded-3xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
              <div>
                <h4 className="font-display text-base font-bold text-white">{zoomed.title}</h4>
                <p className="text-xs text-[#9FB3CE]">{zoomed.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setZoomed(null)}
                aria-label="Close inspection view"
                className="p-2 rounded-full hover:bg-white/10 text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="h-[320px] sm:h-[420px] w-full bg-[#03050A]">
              {zoomed.imageUrl ? (
                <img
                  src={zoomed.imageUrl}
                  alt={zoomed.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              ) : (
                <SchematicIllustration type={zoomed.schematicType} />
              )}
            </div>
            <div className="p-5 text-sm text-[#D7E4F8]">{zoomed.description}</div>
          </div>
        </div>
      )}
    </div>
  );
};
