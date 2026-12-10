import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RotateCcw } from 'lucide-react';
import type { CallOrbState } from '../../services/callReceiverApi';

export interface OrbAudioEnvelope {
  inbound: number;  // 0..1 normalized
  outbound: number; // 0..1 normalized
}

interface CallReceiverOrb3DProps {
  state: CallOrbState;
  audioRef: React.MutableRefObject<OrbAudioEnvelope>;
  reducedMotion?: boolean;
  sizeClass?: string;
}

const COLOR_COBALT = new THREE.Color(0x2864ff);
const COLOR_LIME = new THREE.Color(0xb6ff38);
const COLOR_AMBER = new THREE.Color(0xff9d00);
const COLOR_DIM_STEEL = new THREE.Color(0x243142);

const GLASS_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewPos;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const GLASS_FRAGMENT = /* glsl */ `
  uniform vec3 uRimColor;
  uniform float uIntensity;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  void main() {
    vec3 vdir = normalize(vViewPos);
    float fresnel = pow(1.0 - max(0.0, dot(vNormal, vdir)), 2.8);
    gl_FragColor = vec4(uRimColor * uIntensity, fresnel * 0.62);
  }
`;

const PARTICLE_VERTEX = /* glsl */ `
  attribute float aPhase;
  uniform float uTime;
  uniform float uSpeed;
  uniform float uConverge;
  uniform float uSpread;
  varying float vAlpha;

  void main() {
    float ang = uTime * uSpeed + aPhase;
    vec3 p = position;
    float c = cos(ang * 0.4);
    float s = sin(ang * 0.4);
    vec3 rotPos = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
    vec3 finalPos = rotPos * mix(uSpread, 0.35, uConverge);
    vec4 mvPos = modelViewMatrix * vec4(finalPos, 1.0);
    gl_PointSize = clamp(2.8 * (6.2 / max(1.0, -mvPos.z)), 1.4, 5.2);
    vAlpha = 0.32 + 0.52 * (0.5 + 0.5 * sin(uTime * 2.5 + aPhase));
    gl_Position = projectionMatrix * mvPos;
  }
`;

const PARTICLE_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;
    float falloff = pow(1.0 - d * 2.0, 2.2);
    gl_FragColor = vec4(uColor, falloff * vAlpha * 0.78);
  }
`;

const WAVE_BAR_COUNT = 13;

export const CallReceiverOrb3D: React.FC<CallReceiverOrb3DProps> = ({
  state,
  audioRef,
  reducedMotion = false,
  sizeClass = 'w-72 h-72 sm:w-84 sm:h-84 lg:w-[360px] lg:h-[360px]',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<CallOrbState>(state);
  const pointerTargetRef = useRef<{ rx: number; ry: number }>({ rx: 0, ry: 0 });
  const [webglFailed, setWebglFailed] = useState(false);
  const [sysReduced, setSysReduced] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false
  );

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setSysReduced(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const staticFallback = webglFailed || reducedMotion || sysReduced;

  useEffect(() => {
    const container = mountRef.current;
    if (!container || staticFallback) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = container.clientWidth || 340;
    const height = container.clientHeight || 340;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x090d12, 1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090d12);

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 50);
    camera.position.set(0, 0, 5.2);

    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const root = new THREE.Group();
    scene.add(root);

    // Subtle metallic studio lights
    scene.add(new THREE.AmbientLight(0x203048, 0.9));
    const keyLight = new THREE.PointLight(0x2864ff, 2.2, 12);
    keyLight.position.set(2.4, 2.2, 3.2);
    scene.add(keyLight);
    const limeLight = new THREE.PointLight(0xb6ff38, 1.8, 12);
    limeLight.position.set(-2.2, -1.6, 2.8);
    scene.add(limeLight);

    // 1. Dark metallic core sphere
    const coreGeo = new THREE.SphereGeometry(0.88, 40, 40);
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x0d1520,
      metalness: 0.86,
      roughness: 0.24,
      emissive: 0x050910,
      emissiveIntensity: 0.4,
    });
    geometries.push(coreGeo);
    materials.push(coreMat);
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    root.add(coreMesh);

    // 2. Translucent refractive glass shell with Fresnel glow
    const glassGeo = new THREE.SphereGeometry(1.06, 40, 40);
    const glassMat = new THREE.ShaderMaterial({
      vertexShader: GLASS_VERTEX,
      fragmentShader: GLASS_FRAGMENT,
      uniforms: {
        uRimColor: { value: COLOR_LIME.clone() },
        uIntensity: { value: 1.0 },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    geometries.push(glassGeo);
    materials.push(glassMat);
    const glassMesh = new THREE.Mesh(glassGeo, glassMat);
    root.add(glassMesh);

    // 3. Concentric segmented orbital rings (acid-lime inner + cobalt tilted elliptical)
    const innerRingGeo = new THREE.TorusGeometry(1.24, 0.016, 12, 96);
    const innerRingMat = new THREE.MeshBasicMaterial({
      color: 0xb6ff38,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    geometries.push(innerRingGeo);
    materials.push(innerRingMat);
    const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
    root.add(innerRing);

    const orbitRingGeo = new THREE.TorusGeometry(1.42, 0.012, 12, 96);
    const orbitRingMat = new THREE.MeshBasicMaterial({
      color: 0x2864ff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    geometries.push(orbitRingGeo);
    materials.push(orbitRingMat);
    const orbitRing = new THREE.Mesh(orbitRingGeo, orbitRingMat);
    orbitRing.rotation.set(Math.PI * 0.42, 0.12, 0);
    root.add(orbitRing);

    // Segmented outer ring with 60 holographic dial tick marks
    const tickCount = 60;
    const tickPos = new Float32Array(tickCount * 6);
    const tickCol = new Float32Array(tickCount * 6);
    for (let i = 0; i < tickCount; i++) {
      const a = (i / tickCount) * Math.PI * 2;
      const r0 = 1.54;
      const r1 = i % 5 === 0 ? 1.66 : 1.61;
      tickPos[i * 6] = Math.cos(a) * r0;
      tickPos[i * 6 + 1] = Math.sin(a) * r0;
      tickPos[i * 6 + 2] = 0;
      tickPos[i * 6 + 3] = Math.cos(a) * r1;
      tickPos[i * 6 + 4] = Math.sin(a) * r1;
      tickPos[i * 6 + 5] = 0;
      const col = i % 2 === 0 ? COLOR_COBALT : COLOR_LIME;
      tickCol[i * 6] = col.r;
      tickCol[i * 6 + 1] = col.g;
      tickCol[i * 6 + 2] = col.b;
      tickCol[i * 6 + 3] = col.r;
      tickCol[i * 6 + 4] = col.g;
      tickCol[i * 6 + 5] = col.b;
    }
    const tickGeo = new THREE.BufferGeometry();
    tickGeo.setAttribute('position', new THREE.BufferAttribute(tickPos, 3));
    tickGeo.setAttribute('color', new THREE.BufferAttribute(tickCol, 3));
    const tickMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.72 });
    geometries.push(tickGeo);
    materials.push(tickMat);
    const tickRing = new THREE.LineSegments(tickGeo, tickMat);
    root.add(tickRing);

    // 4. Outward pulse wave ring for RINGING state
    const pulseGeo = new THREE.TorusGeometry(1.3, 0.014, 8, 72);
    const pulseMat = new THREE.MeshBasicMaterial({
      color: 0xb6ff38,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    geometries.push(pulseGeo);
    materials.push(pulseMat);
    const pulseRing = new THREE.Mesh(pulseGeo, pulseMat);
    root.add(pulseRing);

    // 5. Equatorial luminous frequency waveform bars matching blueprint center visual
    const waveBars: THREE.Mesh[] = [];
    const waveMats: THREE.MeshBasicMaterial[] = [];
    const barGeo = new THREE.CapsuleGeometry(0.032, 0.34, 4, 8);
    geometries.push(barGeo);
    for (let i = 0; i < WAVE_BAR_COUNT; i++) {
      const midDist = Math.abs(i - (WAVE_BAR_COUNT - 1) / 2);
      const col = i === Math.floor(WAVE_BAR_COUNT / 2) || i % 3 === 0 ? 0x2864ff : 0xb6ff38;
      const mat = new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.92,
      });
      waveMats.push(mat);
      materials.push(mat);
      const bar = new THREE.Mesh(barGeo, mat);
      const x = (i - (WAVE_BAR_COUNT - 1) / 2) * 0.135;
      bar.position.set(x, 0, 1.09);
      bar.userData.baseWeight = Math.max(0.28, 1.0 - midDist * 0.12);
      waveBars.push(bar);
      root.add(bar);
    }

    // 6. Neural particles & inner filaments
    const pCount = 900;
    const pPos = new Float32Array(pCount * 3);
    const pPhase = new Float32Array(pCount);
    for (let i = 0; i < pCount; i++) {
      const r = 0.9 + Math.random() * 0.55;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      pPos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      pPos[i * 3 + 1] = r * Math.sin(ph) * Math.sin(th);
      pPos[i * 3 + 2] = r * Math.cos(ph);
      pPhase[i] = Math.random() * Math.PI * 2;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    pGeo.setAttribute('aPhase', new THREE.BufferAttribute(pPhase, 1));
    const pMat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERTEX,
      fragmentShader: PARTICLE_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uSpeed: { value: 0.5 },
        uConverge: { value: 0 },
        uSpread: { value: 1 },
        uColor: { value: COLOR_COBALT.clone() },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    geometries.push(pGeo);
    materials.push(pMat);
    const particles = new THREE.Points(pGeo, pMat);
    root.add(particles);

    // Visibility & Resize guards
    let visible = true;
    const io = new IntersectionObserver((entries) => {
      visible = entries[0]?.isIntersecting ?? true;
    });
    io.observe(container);
    const onVis = () => {
      visible = !document.hidden;
    };
    document.addEventListener('visibilitychange', onVis);

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth || 340;
      const h = container.clientHeight || 340;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    let animId = 0;
    let smoothIn = 0;
    let smoothOut = 0;
    let converge = 0;
    let completionGlow = 0;
    let prevState: CallOrbState = stateRef.current;
    const t0 = performance.now();

    const animate = () => {
      animId = requestAnimationFrame(animate);
      if (!visible || document.hidden) return;

      const t = (performance.now() - t0) * 0.001;
      const curState = stateRef.current;
      if (curState !== prevState) {
        if (curState === 'COMPLETED') completionGlow = 1.0;
        prevState = curState;
      }
      completionGlow *= 0.94;

      const env = audioRef.current;
      // Smooth attack/release envelope
      const targetIn = curState === 'OFFLINE' ? 0 : env.inbound;
      const targetOut = curState === 'OFFLINE' ? 0 : env.outbound;
      smoothIn += (targetIn - smoothIn) * (targetIn > smoothIn ? 0.36 : 0.14);
      smoothOut += (targetOut - smoothOut) * (targetOut > smoothOut ? 0.36 : 0.14);

      // Parallax interpolation
      root.rotation.x += (pointerTargetRef.current.rx - root.rotation.x) * 0.08;
      root.rotation.y += (pointerTargetRef.current.ry - root.rotation.y) * 0.08;

      let targetRim = COLOR_LIME;
      let targetParticle = COLOR_COBALT;
      let ringSpeed = 0.25;
      let glassIntensity = 0.85;
      let targetConverge = 0;
      let waveScale = 0.45;
      let waveMode: 'inbound' | 'outbound' | 'idle' = 'idle';

      if (curState === 'OFFLINE') {
        targetRim = COLOR_DIM_STEEL;
        targetParticle = COLOR_DIM_STEEL;
        ringSpeed = 0.0;
        glassIntensity = 0.18;
        waveScale = 0.18;
      } else if (curState === 'READY') {
        ringSpeed = 0.18;
        glassIntensity = 0.78 + Math.sin(t * 1.6) * 0.16;
        waveScale = 0.38 + Math.sin(t * 1.6) * 0.08;
      } else if (curState === 'RINGING') {
        ringSpeed = 0.7;
        const pPhaseCycle = (t * 1.4) % 1;
        pulseRing.scale.setScalar(0.88 + pPhaseCycle * 0.55);
        pulseMat.opacity = (1 - pPhaseCycle) * 0.72;
        glassIntensity = 1.05;
        waveScale = 0.45 + Math.sin(t * 8) * 0.15;
      } else if (curState === 'LISTENING') {
        targetRim = COLOR_COBALT;
        targetParticle = COLOR_COBALT;
        ringSpeed = 0.55 + smoothIn * 0.9;
        glassIntensity = 0.9 + smoothIn * 0.65;
        waveMode = 'inbound';
        waveScale = 0.38 + smoothIn * 1.15;
      } else if (curState === 'THINKING') {
        targetRim = COLOR_COBALT;
        targetParticle = COLOR_LIME;
        ringSpeed = 1.65;
        glassIntensity = 1.1 + Math.sin(t * 5) * 0.2;
        waveScale = 0.48;
      } else if (curState === 'SPEAKING') {
        targetRim = COLOR_LIME;
        targetParticle = COLOR_LIME;
        ringSpeed = 0.85 + smoothOut * 1.0;
        glassIntensity = 1.05 + smoothOut * 0.7;
        waveMode = 'outbound';
        waveScale = 0.42 + smoothOut * 1.3;
      } else if (curState === 'REPORTING') {
        targetRim = COLOR_COBALT;
        targetParticle = COLOR_LIME;
        ringSpeed = 1.35;
        targetConverge = 0.85;
        waveScale = 0.3;
      } else if (curState === 'COMPLETED') {
        targetRim = COLOR_LIME;
        ringSpeed = 0.6;
        glassIntensity = 1.2 + completionGlow * 0.7;
        waveScale = 0.6 + completionGlow * 0.35;
      } else if (curState === 'ERROR') {
        targetRim = COLOR_AMBER;
        targetParticle = COLOR_AMBER;
        ringSpeed = 0.15;
        glassIntensity = 0.65 + Math.sin(t * 6) * 0.2;
        waveScale = 0.26;
      }

      if (curState !== 'RINGING') {
        pulseMat.opacity *= 0.85;
      }

      converge += (targetConverge - converge) * 0.08;
      glassMat.uniforms.uRimColor.value.lerp(targetRim, 0.12);
      glassMat.uniforms.uIntensity.value += (glassIntensity - glassMat.uniforms.uIntensity.value) * 0.12;
      innerRingMat.color.lerp(curState === 'ERROR' ? COLOR_AMBER : curState === 'LISTENING' ? COLOR_COBALT : COLOR_LIME, 0.12);
      innerRingMat.opacity = curState === 'OFFLINE' ? 0.22 : 0.85;
      orbitRingMat.opacity = curState === 'OFFLINE' ? 0.16 : 0.82;
      tickMat.opacity = curState === 'OFFLINE' ? 0.18 : 0.72;

      pMat.uniforms.uTime.value = t;
      pMat.uniforms.uSpeed.value = curState === 'OFFLINE' ? 0.0 : ringSpeed * 1.2;
      pMat.uniforms.uConverge.value = converge;
      pMat.uniforms.uSpread.value = 1.0 + smoothIn * 0.18 + smoothOut * 0.18;
      pMat.uniforms.uColor.value.lerp(targetParticle, 0.12);

      if (curState !== 'OFFLINE') {
        innerRing.rotation.z += 0.004 * ringSpeed * 2.2;
        tickRing.rotation.z -= 0.003 * ringSpeed * 2.0;
        orbitRing.rotation.z += 0.006 * ringSpeed * 2.4;
      }

      for (let i = 0; i < WAVE_BAR_COUNT; i++) {
        const bar = waveBars[i];
        const w = Number(bar.userData.baseWeight || 0.5);
        const phaseWave = curState === 'OFFLINE' ? 0 : Math.sin(t * 6.0 + i * 0.65) * 0.25;
        const ampDrive =
          waveMode === 'inbound'
            ? smoothIn
            : waveMode === 'outbound'
              ? smoothOut
              : 0;
        const sy = Math.max(0.18, Math.min(2.1, (waveScale + ampDrive * 1.15) * w + phaseWave * w));
        bar.scale.set(1, sy, 1);
        const col =
          curState === 'ERROR'
            ? COLOR_AMBER
            : curState === 'OFFLINE'
              ? COLOR_DIM_STEEL
              : waveMode === 'inbound'
                ? COLOR_COBALT
                : waveMode === 'outbound'
                  ? COLOR_LIME
                  : i === Math.floor(WAVE_BAR_COUNT / 2) || i % 3 === 0
                    ? COLOR_COBALT
                    : COLOR_LIME;
        waveMats[i].color.lerp(col, 0.2);
      }

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(animId);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      renderer.domElement.remove();
      renderer.dispose();
    };
  }, [audioRef, staticFallback]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (staticFallback) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
    pointerTargetRef.current = { rx: ny * 0.22, ry: nx * 0.28 };
  };

  const resetView = () => {
    pointerTargetRef.current = { rx: 0, ry: 0 };
  };

  if (staticFallback) {
    const isErr = state === 'ERROR';
    const isBlue = state === 'LISTENING' || state === 'THINKING' || state === 'REPORTING';
    const isOff = state === 'OFFLINE';
    const ringHex = isErr ? '#FF9D00' : isBlue ? '#2864FF' : isOff ? '#283039' : '#B6FF38';
    return (
      <div className={`${sizeClass} relative flex items-center justify-center`} role="img" aria-label={`AI Call Receiver state: ${state}`}>
        <svg viewBox="0 0 240 240" className="w-full h-full">
          <circle cx="120" cy="120" r="102" fill="#090D12" stroke="#2864FF" strokeOpacity={isOff ? 0.2 : 0.5} strokeWidth="1.5" strokeDasharray="4 6" />
          <circle cx="120" cy="120" r="84" fill="#111922" stroke={ringHex} strokeWidth="2.5" />
          <ellipse cx="120" cy="120" rx="92" ry="26" fill="none" stroke="#2864FF" strokeOpacity={isOff ? 0.2 : 0.75} strokeWidth="1.4" />
          {[-42, -28, -14, 0, 14, 28, 42].map((dx, idx) => {
            const h = isOff ? 12 : [20, 38, 52, 64, 52, 38, 20][idx];
            return (
              <rect
                key={dx}
                x={120 + dx - 3}
                y={120 - h / 2}
                width="6"
                height={h}
                rx="3"
                fill={idx === 3 || idx % 3 === 0 ? '#2864FF' : ringHex}
              />
            );
          })}
          <text x="120" y="190" textAnchor="middle" fill={ringHex} fontSize="11" fontFamily="monospace" letterSpacing="2">
            {state}
          </text>
        </svg>
      </div>
    );
  }

  return (
    <div
      className={`${sizeClass} relative select-none`}
      onPointerMove={handlePointerMove}
      onPointerLeave={resetView}
    >
      <div
        ref={mountRef}
        className="w-full h-full rounded-full overflow-hidden"
        style={{
          maskImage: 'radial-gradient(circle, rgba(0,0,0,1) 60%, rgba(0,0,0,0) 76%)',
          WebkitMaskImage: 'radial-gradient(circle, rgba(0,0,0,1) 60%, rgba(0,0,0,0) 76%)',
        }}
        role="img"
        aria-label={`Interactive 3D Call Receiver voice orb (${state})`}
      />
      <button
        type="button"
        onClick={resetView}
        title="Reset orb orientation"
        aria-label="Reset 3D orb orientation"
        className="absolute bottom-2 right-2 p-1.5 rounded-lg bg-[#111922]/90 border border-[#283039] text-[#82909F] hover:text-[#B6FF38] hover:border-[#B6FF38]/50 cursor-pointer transition-colors"
      >
        <RotateCcw className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
