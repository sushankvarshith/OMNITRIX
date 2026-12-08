import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  OMNITRIX_DIAL_OPTIONS,
  type OmnitrixDialId,
  type OmnitrixDialOption,
} from '../data/omnitrixData';
import { soundEngine } from '../utils/soundEngine';
import { DialOptionIcon } from './OmnitrixIcons';

interface OmnitrixDialProps {
  activeOptionId: OmnitrixDialId;
  onActiveOptionChange: (id: OmnitrixDialId) => void;
  onConfirmOption: (option: OmnitrixDialOption) => void;
  onPrepareOption?: (option: OmnitrixDialOption) => Promise<void>;
  is3DMode: boolean;
  glowIntensity: number;
  sensitivity: number;
  autoSnap: boolean;
  reducedMotion: boolean;
  externalTargetId?: OmnitrixDialId | null;
  onExternalTargetHandled?: () => void;
}

const STEP_DEG = 360 / OMNITRIX_DIAL_OPTIONS.length;
// Offset resting ring by half-step (30deg for 6 orbs) so all 6 capsules frame the wheel cleanly above/beside the 6 o'clock triangle dock
const REST_OFFSET_DEG = STEP_DEG / 2;

function normalizeSigned180(deg: number): number {
  let a = ((deg + 180) % 360 + 360) % 360 - 180;
  if (a === -180) a = 180;
  return a;
}

function getOptionAngleDeg(index: number, rotationDeg: number): number {
  return -90 + REST_OFFSET_DEG + index * STEP_DEG + rotationDeg;
}

function getClosestOptionIndex(rotationDeg: number): number {
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < OMNITRIX_DIAL_OPTIONS.length; i++) {
    const angle = getOptionAngleDeg(i, rotationDeg);
    const dist = Math.abs(normalizeSigned180(angle - 90));
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export const OmnitrixDial: React.FC<OmnitrixDialProps> = ({
  activeOptionId,
  onActiveOptionChange,
  onConfirmOption,
  onPrepareOption,
  is3DMode,
  glowIntensity,
  sensitivity,
  autoSnap,
  reducedMotion,
  externalTargetId,
  onExternalTargetHandled,
}) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [dialSize, setDialSize] = useState<number>(494);
  const [rotation, setRotation] = useState<number>(0);
  const rotationRef = useRef<number>(0);
  const [hasInteracted, setHasInteracted] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [tilt, setTilt] = useState<{ rx: number; ry: number }>({ rx: 0, ry: 0 });

  const [confirmStage, setConfirmStage] = useState<
    'idle' | 'preparing' | 'glow' | 'detach' | 'expand' | 'flash'
  >('idle');
  const [launchingId, setLaunchingId] = useState<OmnitrixDialId | null>(null);
  const [launchError, setLaunchError] = useState('');
  const launchLock = useRef(false);
  const mounted = useRef(true);
  const launchTimers = useRef<number[]>([]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; launchTimers.current.forEach(clearTimeout); };
  }, []);
  const scheduleLaunch = (callback: () => void, delay: number) => {
    launchTimers.current.push(window.setTimeout(() => { if (mounted.current) callback(); }, delay));
  };

  const animFrameRef = useRef<number | null>(null);
  const lastClosestIdxRef = useRef<number>(0);
  const targetLockRef = useRef<OmnitrixDialId | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    lastAngle: number;
    startX: number;
    startY: number;
    movedPx: number;
    velocity: number;
    lastTime: number;
  }>({
    active: false,
    pointerId: null,
    lastAngle: 0,
    startX: 0,
    startY: 0,
    movedPx: 0,
    velocity: 0,
    lastTime: 0,
  });

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0) {
        setDialSize(rect.width);
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const stopAnimation = useCallback(() => {
    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
  }, []);

  const updateRotation = useCallback(
    (nextRot: number) => {
      rotationRef.current = nextRot;
      setRotation(nextRot);
      if (targetLockRef.current !== null) return;
      const closestIdx = getClosestOptionIndex(nextRot);
      if (closestIdx !== lastClosestIdxRef.current) {
        lastClosestIdxRef.current = closestIdx;
        soundEngine.playTick();
        onActiveOptionChange(OMNITRIX_DIAL_OPTIONS[closestIdx].id);
      }
    },
    [onActiveOptionChange]
  );

  const animateRotationTo = useCallback(
    (targetRot: number, durationMs = 460, onDone?: () => void) => {
      stopAnimation();
      const startRot = rotationRef.current;
      const diff = targetRot - startRot;
      if (Math.abs(diff) < 0.05 || reducedMotion) {
        updateRotation(targetRot);
        onDone?.();
        return;
      }
      const startTime = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - startTime) / durationMs);
        const eased = 1 - Math.pow(1 - t, 4);
        updateRotation(startRot + diff * eased);
        if (t < 1) {
          animFrameRef.current = requestAnimationFrame(tick);
        } else {
          animFrameRef.current = null;
          onDone?.();
        }
      };
      animFrameRef.current = requestAnimationFrame(tick);
    },
    [reducedMotion, stopAnimation, updateRotation]
  );

  const rotateToOption = useCallback(
    (id: OmnitrixDialId) => {
      if (launchLock.current) return;
      const idx = OMNITRIX_DIAL_OPTIONS.findIndex((o) => o.id === id);
      if (idx === -1) return;
      setHasInteracted(true);
      targetLockRef.current = id;
      lastClosestIdxRef.current = idx;
      onActiveOptionChange(id);
      const currentAngle = getOptionAngleDeg(idx, rotationRef.current);
      const deltaToBottom = normalizeSigned180(90 - currentAngle);
      animateRotationTo(rotationRef.current + deltaToBottom, 460, () => {
        targetLockRef.current = null;
        lastClosestIdxRef.current = idx;
        onActiveOptionChange(id);
      });
    },
    [animateRotationTo, onActiveOptionChange]
  );

  useEffect(() => {
    if (externalTargetId) {
      rotateToOption(externalTargetId);
      onExternalTargetHandled?.();
    }
  }, [externalTargetId, onExternalTargetHandled, rotateToOption]);

  const confirmActiveSelection = useCallback(
    async (forcedId?: OmnitrixDialId) => {
      if (confirmStage !== 'idle' || launchLock.current) return;
      launchLock.current = true;
      launchTimers.current.forEach(clearTimeout);
      launchTimers.current = [];
      stopAnimation();
      const targetId = forcedId ?? targetLockRef.current ?? activeOptionId;
      targetLockRef.current = null;
      const targetOption =
        OMNITRIX_DIAL_OPTIONS.find((o) => o.id === targetId) ?? OMNITRIX_DIAL_OPTIONS[0];
      setHasInteracted(true);
      onActiveOptionChange(targetOption.id);
      setLaunchingId(targetOption.id);
      setLaunchError('');
      setConfirmStage('preparing');
      try {
        await onPrepareOption?.(targetOption);
      } catch (error) {
        if (mounted.current) {
          setLaunchError(error instanceof Error ? error.message : 'Unable to activate agent. Please try again.');
          setConfirmStage('idle'); setLaunchingId(null); launchLock.current = false;
        }
        return;
      }
      if (!mounted.current) return;
      setConfirmStage('glow');
      soundEngine.playSelect();

      if (reducedMotion) {
        scheduleLaunch(() => {
          setConfirmStage('flash');
        }, 60);
        scheduleLaunch(() => {
          onConfirmOption(targetOption);
          setConfirmStage('idle');
          setLaunchingId(null);
          launchLock.current = false;
        }, 160);
        return;
      }

      scheduleLaunch(() => {
        setConfirmStage('detach');
      }, 140);

      scheduleLaunch(() => {
        setConfirmStage('expand');
      }, 420);

      scheduleLaunch(() => {
        setConfirmStage('flash');
      }, 670);

      scheduleLaunch(() => {
        onConfirmOption(targetOption);
        scheduleLaunch(() => {
          setConfirmStage('idle');
          setLaunchingId(null);
          launchLock.current = false;
        }, 140);
      }, 950);
    },
    [activeOptionId, confirmStage, onActiveOptionChange, onConfirmOption, onPrepareOption, reducedMotion, stopAnimation]
  );

  const startInertiaAndSnap = useCallback(
    (initialVelDegPerMs: number) => {
      stopAnimation();
      let vel = Math.max(-0.9, Math.min(0.9, initialVelDegPerMs));
      let lastT = performance.now();

      const step = (now: number) => {
        const dt = Math.min(32, now - lastT);
        lastT = now;

        if (Math.abs(vel) > 0.025) {
          updateRotation(rotationRef.current + vel * dt);
          vel *= Math.pow(0.92, dt / 16);
          animFrameRef.current = requestAnimationFrame(step);
        } else if (autoSnap) {
          const closestIdx = getClosestOptionIndex(rotationRef.current);
          const curAngle = getOptionAngleDeg(closestIdx, rotationRef.current);
          const snapDelta = normalizeSigned180(90 - curAngle);
          animateRotationTo(rotationRef.current + snapDelta, 320);
        } else {
          animFrameRef.current = null;
        }
      };

      if (Math.abs(vel) > 0.04) {
        animFrameRef.current = requestAnimationFrame(step);
      } else if (autoSnap) {
        const closestIdx = getClosestOptionIndex(rotationRef.current);
        const curAngle = getOptionAngleDeg(closestIdx, rotationRef.current);
        const snapDelta = normalizeSigned180(90 - curAngle);
        animateRotationTo(rotationRef.current + snapDelta, 280);
      }
    },
    [animateRotationTo, autoSnap, stopAnimation, updateRotation]
  );

  const getPointerAngleFromCenter = (clientX: number, clientY: number): number => {
    const el = wrapperRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (confirmStage !== 'idle') return;
    // Capturing a capsule's pointer on the ring retargets its click away from
    // the button. Keep capsule/confirm clicks native; drag on the ring itself.
    if ((e.target as HTMLElement).closest('button')) {
      dragStateRef.current.movedPx = 0;
      return;
    }

    targetLockRef.current = null;
    stopAnimation();
    const angle = getPointerAngleFromCenter(e.clientX, e.clientY);
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      lastAngle: angle,
      startX: e.clientX,
      startY: e.clientY,
      movedPx: 0,
      velocity: 0,
      lastTime: performance.now(),
    };
    setIsDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture error
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (is3DMode && !reducedMotion && wrapperRef.current && !dragStateRef.current.active) {
      const rect = wrapperRef.current.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
      setTilt({ rx: -ny * 6.5, ry: nx * 6.5 });
    }

    const ds = dragStateRef.current;
    if (!ds.active || ds.pointerId !== e.pointerId) return;

    const now = performance.now();
    const dt = Math.max(1, now - ds.lastTime);
    const distFromStart = Math.hypot(e.clientX - ds.startX, e.clientY - ds.startY);
    ds.movedPx = Math.max(ds.movedPx, distFromStart);

    if (ds.movedPx > 4) {
      setHasInteracted(true);
    }

    const angle = getPointerAngleFromCenter(e.clientX, e.clientY);
    const delta = normalizeSigned180(angle - ds.lastAngle) * sensitivity;
    ds.lastAngle = angle;
    ds.lastTime = now;

    const instVel = delta / dt;
    ds.velocity = ds.velocity * 0.65 + instVel * 0.35;

    updateRotation(rotationRef.current + delta);
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    const ds = dragStateRef.current;
    if (!ds.active || ds.pointerId !== e.pointerId) return;
    ds.active = false;
    ds.pointerId = null;
    setIsDragging(false);

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    if (ds.movedPx >= 6) {
      startInertiaAndSnap(ds.velocity);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (confirmStage !== 'idle') return;
    setHasInteracted(true);
    const dir = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    const stepSign = dir > 0 ? 1 : -1;
    stopAnimation();
    const nextIdx =
      (OMNITRIX_DIAL_OPTIONS.findIndex((o) => o.id === activeOptionId) +
        stepSign +
        OMNITRIX_DIAL_OPTIONS.length) %
      OMNITRIX_DIAL_OPTIONS.length;
    rotateToOption(OMNITRIX_DIAL_OPTIONS[nextIdx].id);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (confirmStage !== 'idle') return;
    if ((e.key === 'Enter' || e.key === ' ') && (e.target as HTMLElement).closest('button')) return;
    const idx = OMNITRIX_DIAL_OPTIONS.findIndex((o) => o.id === activeOptionId);
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      rotateToOption(OMNITRIX_DIAL_OPTIONS[(idx + 1) % OMNITRIX_DIAL_OPTIONS.length].id);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      rotateToOption(
        OMNITRIX_DIAL_OPTIONS[(idx - 1 + OMNITRIX_DIAL_OPTIONS.length) % OMNITRIX_DIAL_OPTIONS.length].id
      );
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      confirmActiveSelection();
    }
  };

  useEffect(() => () => stopAnimation(), [stopAnimation]);

  const activeOption: OmnitrixDialOption = useMemo(
    () => OMNITRIX_DIAL_OPTIONS.find((o) => o.id === activeOptionId) ?? OMNITRIX_DIAL_OPTIONS[0],
    [activeOptionId]
  );

  const orbitRadius = dialSize * 0.42;
  const capsuleSize = Math.max(48, Math.min(70, dialSize * 0.145));
  const coreDiameter = dialSize * 0.62;

  return (
    <div className="relative flex flex-col items-center justify-center select-none">
      {confirmStage === 'preparing' && <p role="status" className="absolute -top-8 z-50 rounded-xl bg-[#07111F] border border-[#B7FF00]/40 px-4 py-2 text-xs text-[#B7FF00]">{launchingId === 'my-agents' ? 'Opening' : 'Activating'} {OMNITRIX_DIAL_OPTIONS.find(o => o.id === launchingId)?.label}…</p>}
      {launchError && <p role="alert" className="absolute -top-12 z-50 max-w-sm rounded-xl bg-[#2b1419] border border-rose-400/40 px-4 py-2 text-xs text-rose-200">{launchError}</p>}
      {/* Omnitrix Peak Brightness Transformation Flash Overlay */}
      {confirmStage === 'flash' && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-[120] pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at center, #FFFFFF 0%, #F2FFB8 32%, #B7FF00 70%, rgba(183, 255, 0, 0.72) 100%)',
            animation: reducedMotion
              ? 'fadeIn 0.14s ease-out forwards'
              : 'omni-flash-surge 0.28s cubic-bezier(0.16, 1, 0.3, 1) forwards',
          }}
        />
      )}

      {/* Main Interactive Radial Dial */}
      <div
        ref={wrapperRef}
        role="group"
        aria-busy={confirmStage !== 'idle'}
        aria-label="Omnitrix radial selection wheel. Use the arrow keys to rotate and Enter to open the selected workspace."
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUpOrCancel}
        onPointerCancel={handlePointerUpOrCancel}
        onPointerLeave={() => setTilt({ rx: 0, ry: 0 })}
        onWheel={handleWheel}
        onKeyDown={handleKeyDown}
        style={{
          touchAction: 'none',
          transform: is3DMode
            ? `perspective(1200px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`
            : 'none',
          transition: isDragging ? 'none' : 'transform 320ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
        className={`relative w-[min(86vw,356px)] h-[min(86vw,356px)] sm:w-[436px] sm:h-[436px] lg:w-[500px] lg:h-[500px] flex items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[#B7FF00]/70 ${
          isDragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        {/* Crisp Dashed Electric-Blue Orbital Path + Cardinal Bridge Connectors */}
        <svg
          viewBox="0 0 500 500"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          <circle
            cx="250"
            cy="250"
            r="210"
            fill="none"
            stroke="#008CFF"
            strokeOpacity={0.58 * glowIntensity}
            strokeWidth="1.4"
            strokeDasharray="6 6"
          />
          <line x1="40" y1="250" x2="96" y2="250" stroke="#B7FF00" strokeOpacity="0.55" strokeWidth="1.8" />
          <line x1="404" y1="250" x2="460" y2="250" stroke="#B7FF00" strokeOpacity="0.55" strokeWidth="1.8" />
          <line x1="250" y1="40" x2="250" y2="96" stroke="#008CFF" strokeOpacity="0.45" strokeWidth="1.2" />
        </svg>

        {/* Hyper-Realistic Multi-Layered 3D Omnitrix Watch Core */}
        <div
          className="relative rounded-full flex items-center justify-center transition-all duration-300"
          style={{
            width: coreDiameter,
            height: coreDiameter,
            transform:
              confirmStage === 'flash'
                ? 'scale(1.68)'
                : confirmStage === 'expand'
                  ? 'scale(1.38)'
                  : confirmStage === 'detach'
                    ? 'scale(1.06)'
                    : 'scale(1)',
            filter:
              confirmStage === 'flash'
                ? 'brightness(2.8)'
                : confirmStage === 'expand'
                  ? 'brightness(1.75)'
                  : confirmStage === 'detach'
                    ? 'brightness(1.24)'
                    : 'brightness(1)',
            boxShadow:
              confirmStage === 'flash'
                ? '0 0 140px #FFFFFF, 0 0 180px rgba(183, 255, 0, 0.98)'
                : confirmStage === 'expand'
                  ? '0 0 88px rgba(183, 255, 0, 0.85), 0 0 130px rgba(0, 107, 255, 0.5)'
                  : `0 0 24px rgba(0, 115, 255, ${0.22 * glowIntensity}), 0 28px 65px rgba(0, 0, 0, 0.98)`,
          }}
        >
          {/* Confirmation Expansion Shockwaves */}
          {(confirmStage === 'expand' || confirmStage === 'flash') && (
            <>
              <span
                className="absolute inset-0 rounded-full border-2 border-[#B7FF00]"
                style={{ animation: 'omni-ripple 0.6s cubic-bezier(0.16, 1, 0.3, 1) forwards' }}
              />
              <span
                className="absolute inset-0 rounded-full border-2 border-[#FFFFFF]"
                style={{ animation: 'omni-ripple 0.72s 0.06s cubic-bezier(0.16, 1, 0.3, 1) forwards' }}
              />
            </>
          )}

          {/* Outer Machined Titanium Bevel Ring */}
          <div
            className="absolute inset-0 rounded-full p-[6px]"
            style={{
              background:
                'conic-gradient(from 215deg, #050810 0%, #2c405e 12%, #638bc2 18%, #101929 30%, #03060c 46%, #0077ff 56%, #050810 66%, #31486b 78%, #5e84ba 84%, #111a2b 93%, #050810 100%)',
              boxShadow:
                'inset 0 2px 5px rgba(175, 215, 255, 0.35), inset 0 -6px 16px rgba(0, 0, 0, 0.98)',
            }}
          >
            <div className="w-full h-full rounded-full bg-[#03060C] relative overflow-hidden">
              {/* Rotating Armored Dial Bezel with 4 Glowing Lime Wedges & Electric-Blue Arcs */}
              <div
                className="absolute inset-0 rounded-full pointer-events-none"
                style={{
                  transform: `rotate(${rotation}deg)`,
                  transition: isDragging ? 'none' : 'transform 80ms linear',
                }}
              >
                <svg viewBox="0 0 320 320" className="w-full h-full" aria-hidden="true">
                  <defs>
                    <radialGradient id="bezelTitanium" cx="50%" cy="50%" r="50%">
                      <stop offset="68%" stopColor="#04070D" />
                      <stop offset="81%" stopColor="#162236" />
                      <stop offset="92%" stopColor="#09101C" />
                      <stop offset="100%" stopColor="#354C70" />
                    </radialGradient>
                    <linearGradient id="limeSegmentGrad" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#EBFF99" />
                      <stop offset="50%" stopColor="#B7FF00" />
                      <stop offset="100%" stopColor="#5EC400" />
                    </linearGradient>
                    <linearGradient id="clampDarkMetal" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#3F587D" />
                      <stop offset="50%" stopColor="#172236" />
                      <stop offset="100%" stopColor="#050810" />
                    </linearGradient>
                  </defs>

                  <circle cx="160" cy="160" r="149" fill="none" stroke="url(#bezelTitanium)" strokeWidth="36" />

                  {Array.from({ length: 48 }).map((_, i) => (
                    <line
                      key={i}
                      x1="160"
                      y1="3"
                      x2="160"
                      y2={i % 4 === 0 ? '13' : '8'}
                      stroke="#5C7FB3"
                      strokeOpacity={i % 4 === 0 ? '0.7' : '0.32'}
                      strokeWidth={i % 4 === 0 ? '1.6' : '1'}
                      transform={`rotate(${i * 7.5} 160 160)`}
                    />
                  ))}

                  {[42, 138, 222, 318].map((deg) => (
                    <g key={deg} transform={`rotate(${deg} 160 160)`}>
                      <path
                        d="M137 10 H183 L177 25 H143 Z"
                        fill="url(#clampDarkMetal)"
                        stroke="#5778A8"
                        strokeWidth="1.2"
                      />
                      <rect
                        x="146"
                        y="13"
                        width="28"
                        height="8"
                        rx="2.5"
                        fill="url(#limeSegmentGrad)"
                      />
                    </g>
                  ))}

                  {[0, 90, 180, 270].map((deg) => (
                    <g key={deg} transform={`rotate(${deg} 160 160)`}>
                      <rect
                        x="152"
                        y="4"
                        width="16"
                        height="6"
                        rx="2"
                        fill={deg === 90 || deg === 270 ? '#B7FF00' : '#0088FF'}
                        opacity="0.92"
                      />
                    </g>
                  ))}

                  <circle
                    cx="160"
                    cy="160"
                    r="131"
                    fill="none"
                    stroke="#0084FF"
                    strokeWidth="2.2"
                    strokeOpacity={0.85 * glowIntensity}
                    strokeDasharray="82 122"
                    strokeDashoffset="18"
                  />
                  <circle
                    cx="160"
                    cy="160"
                    r="127"
                    fill="none"
                    stroke="#75BAFF"
                    strokeWidth="0.9"
                    strokeOpacity={0.45 * glowIntensity}
                  />
                </svg>
              </div>

              {/* Recessed Smoked-Sapphire Dome Display */}
              <div
                className="absolute inset-[27px] rounded-full overflow-hidden flex flex-col items-center justify-center text-center px-4"
                style={{
                  background:
                    'radial-gradient(circle at 50% 35%, rgba(16, 40, 82, 0.65) 0%, rgba(5, 11, 24, 0.94) 54%, #02050A 100%)',
                  boxShadow:
                    'inset 0 8px 26px rgba(0, 0, 0, 0.96), inset 0 1.5px 4px rgba(155, 205, 255, 0.32)',
                }}
              >
                <svg
                  viewBox="0 0 260 260"
                  className="absolute inset-0 w-full h-full pointer-events-none"
                  aria-hidden="true"
                >
                  <circle cx="130" cy="130" r="123" fill="none" stroke="#1E314F" strokeWidth="2.5" />
                  <circle
                    cx="130"
                    cy="130"
                    r="116"
                    fill="none"
                    stroke="#0084FF"
                    strokeOpacity="0.48"
                    strokeWidth="1.2"
                    strokeDasharray="55 75"
                    strokeDashoffset="22"
                  />
                  <path d="M28 58 Q62 130 28 202" fill="none" stroke="#2B4266" strokeWidth="2" />
                  <path d="M232 58 Q198 130 232 202" fill="none" stroke="#2B4266" strokeWidth="2" />
                </svg>

                <div
                  className="absolute top-[5%] left-[14%] w-[62%] h-[28%] rounded-[50%] pointer-events-none"
                  style={{
                    background:
                      'linear-gradient(180deg, rgba(185, 225, 255, 0.24) 0%, rgba(120, 185, 255, 0.05) 55%, rgba(120, 185, 255, 0) 100%)',
                    transform: 'rotate(-14deg)',
                  }}
                />

                <div className="relative z-10 -mt-1 mb-1.5 flex items-center justify-center">
                  <svg
                    viewBox="0 0 120 76"
                    className="w-[74px] h-[48px] sm:w-[88px] sm:h-[56px] drop-shadow-[0_0_16px_rgba(183,255,0,0.82)]"
                    aria-hidden="true"
                  >
                    <defs>
                      <linearGradient id="centerXGrad" x1="20" y1="6" x2="100" y2="70" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="#ECFF99" />
                        <stop offset="48%" stopColor="#B7FF00" />
                        <stop offset="100%" stopColor="#65D000" />
                      </linearGradient>
                    </defs>
                    <path
                      d="M14 6 H45 L60 27 L75 6 H106 L74 38 L106 70 H75 L60 49 L45 70 H14 L46 38 Z"
                      fill="url(#centerXGrad)"
                    />
                  </svg>
                </div>

                <p className="relative z-10 font-display text-lg sm:text-xl font-bold italic tracking-[0.14em] text-[#F5F8FD] leading-none drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]">
                  PICK
                </p>
                <p className="relative z-10 font-display text-[9px] sm:text-[10px] font-medium tracking-[0.26em] text-[#DCE6F5] mt-1.5 uppercase">
                  WHAT YOU WANT
                </p>

                <button
                  type="button"
                  data-confirm-trigger="true"
                  onClick={(e) => {
                    e.stopPropagation();
                    confirmActiveSelection();
                  }}
                  className="relative z-10 mt-3 inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#040B16]/90 border border-[#B7FF00]/75 shadow-[0_0_16px_rgba(183,255,0,0.28)] hover:border-[#D4FF4D] hover:scale-105 transition-all cursor-pointer max-w-[90%]"
                >
                  <span className="w-2 h-2 shrink-0 rounded-full bg-[#B7FF00] shadow-[0_0_8px_#B7FF00]" />
                  <span className="font-display text-[9.5px] sm:text-[10.5px] font-semibold tracking-[0.12em] text-[#E6F4FF] uppercase truncate">
                    {activeOption.label}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Six Floating 3D Smoked-Crystal Orbital Capsules */}
        {OMNITRIX_DIAL_OPTIONS.map((option, index) => {
          const angleDeg = getOptionAngleDeg(index, rotation);
          const angleRad = (angleDeg * Math.PI) / 180;
          const x = Math.cos(angleRad) * orbitRadius;
          const y = Math.sin(angleRad) * orbitRadius;

          const distFromBottom = Math.abs(normalizeSigned180(angleDeg - 90));
          const isAlignedBottom = distFromBottom < STEP_DEG * 0.45;
          const isTopHighlight = !hasInteracted && option.id === 'daner';
          const isHighlighted = isAlignedBottom || isTopHighlight || option.id === activeOptionId;

          const isLaunchingThis =
            launchingId === option.id &&
            (confirmStage === 'detach' || confirmStage === 'expand' || confirmStage === 'flash');
          const isGlowingThis = launchingId === option.id && confirmStage === 'glow';

          const tx = isLaunchingThis ? 0 : x;
          const ty = isLaunchingThis ? 0 : y;

          return (
            <button
              key={option.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (dragStateRef.current.movedPx >= 6) return;
                if (isAlignedBottom || option.id === activeOptionId) {
                  confirmActiveSelection(option.id);
                } else {
                  soundEngine.playHover();
                  rotateToOption(option.id);
                }
              }}
              aria-label={`${option.label}: ${option.description}${
                isAlignedBottom ? ' (Aligned — click to engage)' : ''
              }`}
              style={{
                width: capsuleSize,
                height: capsuleSize,
                transform: `translate3d(${tx}px, ${ty}px, 0) scale(${
                  isLaunchingThis
                    ? confirmStage === 'expand' || confirmStage === 'flash'
                      ? 0.35
                      : 1.32
                    : isGlowingThis
                      ? 1.24
                      : isHighlighted
                        ? 1.14
                        : 1
                })`,
                opacity:
                  isLaunchingThis && (confirmStage === 'expand' || confirmStage === 'flash')
                    ? 0
                    : 1,
                transition: isDragging
                  ? 'box-shadow 180ms ease, border-color 180ms ease'
                  : 'transform 420ms cubic-bezier(0.16, 1, 0.3, 1), opacity 320ms ease, box-shadow 220ms ease',
              }}
              className={`group absolute left-1/2 top-1/2 -ml-[calc(var(--cap)/2)] -mt-[calc(var(--cap)/2)] rounded-full flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B7FF00] ${
                isHighlighted || isGlowingThis || isLaunchingThis
                  ? 'omni-orb-capsule-active border-[1.5px] border-[#B7FF00]/85 z-30'
                  : 'omni-orb-capsule border-[1.25px] border-[#4A95FF]/65 hover:border-[#B7FF00]/85 z-20'
              }`}
            >
              <span
                className="absolute inset-[2.5px] rounded-full border border-[#B0D4FF]/22 pointer-events-none"
                aria-hidden="true"
              />
              <span
                className="absolute top-[4px] left-[18%] w-[48%] h-[18%] rounded-[50%] pointer-events-none"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(205, 235, 255, 0.34) 0%, rgba(205, 235, 255, 0) 100%)',
                }}
                aria-hidden="true"
              />

              <DialOptionIcon
                id={option.id}
                className={`w-[45%] h-[45%] relative z-10 transition-all duration-200 ${
                  isHighlighted || isGlowingThis || isLaunchingThis
                    ? 'text-[#DCFF5C] drop-shadow-[0_0_10px_rgba(183,255,0,0.95)]'
                    : 'text-[#B7FF00]/95 group-hover:text-[#DCFF5C] drop-shadow-[0_0_7px_rgba(183,255,0,0.65)]'
                }`}
              />

              <span className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-md bg-[#040914]/95 border border-[#007BFF]/55 text-[10px] font-display tracking-wider text-white whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity duration-150 shadow-lg">
                {option.shortLabel}
              </span>
            </button>
          );
        })}

        {/* Fixed Bottom Triangular Crystal Selector Dock (Resting cleanly at 6 o'clock on the Orbit) */}
        <button
          type="button"
          data-confirm-trigger="true"
          onClick={(e) => {
            e.stopPropagation();
            confirmActiveSelection();
          }}
          aria-label={`Confirm and open ${activeOption.label}`}
          style={{
            top: `calc(50% + ${orbitRadius}px - ${capsuleSize * 0.56}px)`,
          }}
          className="group absolute left-1/2 -translate-x-1/2 z-40 flex flex-col items-center cursor-pointer focus-visible:outline-none"
        >
          <div
            style={{ width: capsuleSize * 1.12, height: capsuleSize * 1.12 }}
            className="relative rounded-full omni-orb-capsule-active border-[1.5px] border-[#B7FF00]/75 flex items-center justify-center group-hover:scale-110 group-active:scale-95 transition-transform duration-150"
          >
            <span
              className="absolute inset-[2.5px] rounded-full border border-[#C6FF70]/25 pointer-events-none"
              aria-hidden="true"
            />
            <span
              className="absolute top-[5px] left-[20%] w-[48%] h-[18%] rounded-[50%] pointer-events-none"
              style={{
                background:
                  'linear-gradient(180deg, rgba(220, 255, 195, 0.34) 0%, rgba(220, 255, 195, 0) 100%)',
              }}
            />
            <svg
              viewBox="0 0 28 24"
              className="w-[46%] h-[46%] text-[#B7FF00] drop-shadow-[0_0_12px_rgba(183,255,0,0.95)]"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M14 2L26 22H2L14 2Z" />
            </svg>
          </div>
        </button>
      </div>

      <style>{`
        .omni-orb-capsule, .omni-orb-capsule-active {
          --cap: ${capsuleSize}px;
        }
      `}</style>
    </div>
  );
};
