import React, { useEffect, useRef } from 'react';

interface AmbientBackdropProps {
  glowIntensity: number;
  reducedMotion: boolean;
}

export const AmbientBackdrop: React.FC<AmbientBackdropProps> = ({
  glowIntensity,
  reducedMotion,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let paused = document.visibilityState === 'hidden';
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const stars = Array.from({ length: 90 }, () => ({
      x: Math.random() * window.innerWidth,
      y: Math.random() * window.innerHeight * 0.78,
      r: 0.4 + Math.random() * 1.1,
      alpha: 0.14 + Math.random() * 0.52,
      blueTint: Math.random() > 0.35,
    }));

    const sporeCount = reducedMotion ? 10 : 34;
    const particles = Array.from({ length: sporeCount }, (_, i) => ({
      x: Math.random() * window.innerWidth,
      y: Math.random() * window.innerHeight,
      r: 0.7 + Math.random() * 1.5,
      vx: (Math.random() - 0.5) * 0.11,
      vy: -0.07 - Math.random() * 0.16,
      isLime: i % 2 === 0,
      alpha: 0.18 + Math.random() * 0.44,
    }));

    const render = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      ctx.clearRect(0, 0, w, h);

      for (const s of stars) {
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fillStyle = s.blueTint
          ? `rgba(175, 215, 255, ${s.alpha})`
          : `rgba(240, 248, 255, ${s.alpha * 0.85})`;
        ctx.fill();
      }

      for (const p of particles) {
        if (!reducedMotion) {
          p.x += p.vx;
          p.y += p.vy;
          if (p.y < -10) {
            p.y = h + 10;
            p.x = Math.random() * w;
          }
          if (p.x < -10) p.x = w + 10;
          if (p.x > w + 10) p.x = -10;
        }
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = p.isLime
          ? `rgba(183, 255, 0, ${p.alpha * glowIntensity})`
          : `rgba(0, 128, 255, ${p.alpha * glowIntensity})`;
        ctx.fill();
      }

      if (!reducedMotion && !paused) {
        animId = requestAnimationFrame(render);
      }
    };
    const onVisibility = () => {
      paused = document.visibilityState === 'hidden';
      cancelAnimationFrame(animId);
      if (!paused && !reducedMotion) render();
    };

    render();
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [glowIntensity, reducedMotion]);

  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden z-0 bg-[#010308]">
      {/* Deep Cosmic Midnight Gradient + Subtle Nebula Atmospheric Lighting */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 80% 60% at 50% 42%, rgba(0, 42, 108, 0.22) 0%, rgba(2, 7, 18, 0.94) 55%, #010205 100%)',
        }}
      />

      {/* Top-Right Atmospheric Planetary Limb Crescent */}
      <div
        className="hidden sm:block absolute -right-[14vw] -top-[28vh] w-[72vw] h-[72vw] max-w-[980px] max-h-[980px] rounded-full"
        style={{
          background:
            'radial-gradient(circle at 36% 72%, rgba(110, 188, 255, 0.18) 0%, rgba(0, 102, 255, 0.14) 20%, rgba(4, 14, 34, 0.65) 48%, #010308 75%)',
          boxShadow:
            'inset 16px -18px 64px rgba(102, 186, 255, 0.22), 0 0 90px rgba(0, 102, 255, 0.12)',
          borderBottom: '1.5px solid rgba(135, 206, 255, 0.32)',
          borderLeft: '1px solid rgba(85, 165, 255, 0.2)',
          opacity: 0.78 * glowIntensity + 0.18,
        }}
      />

      {/* Subtle Left Cosmic Acid-Lime Nebula Haze behind Features Rocks */}
      <div
        className="absolute -left-[8%] bottom-[16%] w-[36vw] h-[36vw] max-w-[460px] max-h-[460px] rounded-full blur-[110px]"
        style={{
          background:
            'radial-gradient(circle, rgba(130, 225, 0, 0.14) 0%, rgba(0, 90, 220, 0.08) 55%, transparent 78%)',
          opacity: glowIntensity,
        }}
      />

      {/* Restrained Tight Core Aura behind Center Dial */}
      <div
        className="absolute left-1/2 top-[46%] -translate-x-1/2 -translate-y-1/2 w-[340px] h-[340px] rounded-full blur-[78px] transition-opacity duration-500"
        style={{
          background:
            'radial-gradient(circle, rgba(0, 107, 255, 0.08) 0%, rgba(183, 255, 0, 0.03) 42%, transparent 72%)',
          opacity: glowIntensity,
        }}
      />

      {/* Starfield & Energy Spores Canvas */}
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />

      {/* Wet Glossy Reflective Obsidian Floor Plane */}
      <div
        className="absolute bottom-0 inset-x-0 h-[25vh] min-h-[168px]"
        style={{
          background:
            'linear-gradient(180deg, transparent 0%, rgba(3, 8, 18, 0.88) 28%, rgba(2, 5, 12, 0.98) 65%, #010205 100%)',
        }}
      >
        {/* Crisp Distant Horizon Line */}
        <div
          className="absolute top-[22%] left-0 right-0 h-[1px]"
          style={{
            background:
              'linear-gradient(90deg, transparent 0%, rgba(75, 155, 255, 0.34) 22%, rgba(183, 255, 0, 0.32) 50%, rgba(75, 155, 255, 0.34) 78%, transparent 100%)',
          }}
        />

        {/* Glossy Floor Mirror Reflections */}
        <div
          className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[170px] h-[110px] blur-[22px]"
          style={{
            background:
              'linear-gradient(180deg, rgba(183, 255, 0, 0.45) 0%, rgba(125, 220, 0, 0.22) 55%, transparent 100%)',
            opacity: glowIntensity,
          }}
        />
        <div
          className="absolute bottom-0 left-[32%] w-[160px] h-[72px] blur-[26px]"
          style={{
            background:
              'radial-gradient(ellipse at center, rgba(0, 115, 255, 0.32) 0%, transparent 74%)',
            opacity: glowIntensity,
          }}
        />
        <div
          className="absolute bottom-0 right-[32%] w-[160px] h-[72px] blur-[26px]"
          style={{
            background:
              'radial-gradient(ellipse at center, rgba(0, 115, 255, 0.32) 0%, transparent 74%)',
            opacity: glowIntensity,
          }}
        />
      </div>

      {/* Left & Right Craggy Obsidian Terrain Silhouettes with Glowing Lime Crystal Shards */}
      <svg
        viewBox="0 0 320 140"
        className="hidden md:block absolute bottom-[8%] left-0 w-[260px] xl:w-[320px] h-auto opacity-95"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="rockGradL" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#1B283C" />
            <stop offset="50%" stopColor="#0A101A" />
            <stop offset="100%" stopColor="#020408" />
          </linearGradient>
        </defs>
        <path
          d="M0 140V32L32 48L58 34L88 62L126 78L165 96L218 112L275 130L310 140H0Z"
          fill="url(#rockGradL)"
        />
        <path
          d="M0 32L32 48L58 34L88 62L126 78"
          fill="none"
          stroke="#4D7AB8"
          strokeOpacity="0.32"
          strokeWidth="1.2"
        />
        <path d="M188 108L198 78L207 95L214 84L222 108Z" fill="#B7FF00" fillOpacity="0.72" />
        <path d="M198 78L203 108L188 108Z" fill="#E6FF99" fillOpacity="0.65" />
      </svg>

      <svg
        viewBox="0 0 320 140"
        className="hidden md:block absolute bottom-[8%] right-0 w-[260px] xl:w-[320px] h-auto opacity-95"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="rockGradR" x1="1" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1B283C" />
            <stop offset="50%" stopColor="#0A101A" />
            <stop offset="100%" stopColor="#020408" />
          </linearGradient>
        </defs>
        <path
          d="M320 140V28L285 45L254 38L224 66L180 86L134 102L76 118L18 140H320Z"
          fill="url(#rockGradR)"
        />
        <path
          d="M320 28L285 45L254 38L224 66L180 86"
          fill="none"
          stroke="#4D7AB8"
          strokeOpacity="0.32"
          strokeWidth="1.2"
        />
        <path d="M110 108L118 76L127 92L135 83L142 108Z" fill="#B7FF00" fillOpacity="0.72" />
        <path d="M118 76L123 108L110 108Z" fill="#E6FF99" fillOpacity="0.65" />
      </svg>

      {/* Stepped Armored Gunmetal Pedestal & Lime Energy Emitter */}
      <div className="absolute bottom-[30px] left-1/2 -translate-x-1/2 w-[min(94vw,760px)] h-[155px] flex items-center justify-center">
        <div
          className="absolute bottom-[6px] w-[92%] h-[90px] rounded-[50%] border border-[#007BFF]/28"
          style={{
            background:
              'radial-gradient(ellipse at center, rgba(0, 56, 138, 0.18) 0%, rgba(3, 6, 14, 0.72) 58%, transparent 82%)',
          }}
        />

        <svg
          viewBox="0 0 720 140"
          className="w-full h-full drop-shadow-[0_18px_36px_rgba(0,0,0,0.95)]"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="pedBaseMetal" x1="60" y1="70" x2="660" y2="70" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#050810" />
              <stop offset="18%" stopColor="#1B283E" />
              <stop offset="40%" stopColor="#0D1422" />
              <stop offset="50%" stopColor="#263854" />
              <stop offset="60%" stopColor="#0D1422" />
              <stop offset="82%" stopColor="#1B283E" />
              <stop offset="100%" stopColor="#050810" />
            </linearGradient>
            <radialGradient id="pedLimePool" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#EEFF99" stopOpacity="0.95" />
              <stop offset="45%" stopColor="#B7FF00" stopOpacity="0.58" />
              <stop offset="82%" stopColor="#2A6B00" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#040812" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="pedBeamUp" x1="360" y1="68" x2="360" y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#B7FF00" stopOpacity="0.52" />
              <stop offset="60%" stopColor="#B7FF00" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#B7FF00" stopOpacity="0" />
            </linearGradient>
          </defs>

          <ellipse cx="360" cy="86" rx="285" ry="38" fill="url(#pedBaseMetal)" stroke="#324B70" strokeWidth="1.5" />
          <g stroke="#04070D" strokeWidth="2.5">
            <line x1="145" y1="64" x2="112" y2="106" />
            <line x1="230" y1="53" x2="210" y2="119" />
            <line x1="360" y1="48" x2="360" y2="124" />
            <line x1="490" y1="53" x2="510" y2="119" />
            <line x1="575" y1="64" x2="608" y2="106" />
          </g>

          <path d="M126 102 Q165 113 204 117" stroke="#0088FF" strokeWidth="4.5" strokeLinecap="round" fill="none" />
          <path d="M516 117 Q555 113 594 102" stroke="#0088FF" strokeWidth="4.5" strokeLinecap="round" fill="none" />

          <rect x="336" y="117" width="48" height="6.5" rx="3.2" fill="#B7FF00" />

          <ellipse cx="360" cy="70" rx="205" ry="26" fill="#09111E" stroke="#4D78B5" strokeWidth="1.4" />
          <ellipse cx="360" cy="68" rx="160" ry="20" fill="#050A14" stroke="#B7FF00" strokeOpacity="0.72" strokeWidth="1.6" />

          <ellipse cx="360" cy="68" rx="135" ry="15" fill="url(#pedLimePool)" />

          <polygon points="315,68 405,68 380,4 340,4" fill="url(#pedBeamUp)" />
        </svg>
      </div>
    </div>
  );
};
