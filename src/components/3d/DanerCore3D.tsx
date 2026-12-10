import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { DanerAudioMetrics } from '../../utils/danerAudio';

export type DanerVisualState =
  | 'deactivated'
  | 'activating'
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'executing'
  | 'speaking'
  | 'completed'
  | 'error'
  | 'awaiting_approval';

interface DanerCore3DProps {
  visualState: DanerVisualState;
  audioMetricsRef: React.MutableRefObject<DanerAudioMetrics>;
  sizeClass?: string;
  reducedMotion?: boolean;
}

const PARTICLE_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aLayer;
  uniform float uTime;
  uniform float uAmp;
  uniform float uHigh;
  uniform float uWaveFreq;
  uniform float uExpand;
  uniform float uActive;
  varying float vAlpha;
  varying float vLayer;

  void main() {
    vLayer = aLayer;
    vec3 dir = normalize(position);
    float dist = length(position);
    float wave = sin(dist * uWaveFreq - uTime * 3.0 + aPhase) * (0.03 + uAmp * 0.14 + uHigh * 0.06);
    float radial = mix(0.38, 1.0 + uExpand + uAmp * 0.24, uActive);
    vec3 pos = position * radial + dir * wave;
    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_PointSize = clamp(aSize * (16.0 / max(1.0, -mvPos.z)) * (0.55 + uActive * 0.55 + uAmp * 0.4), 1.5, 7.5);
    vAlpha = uActive * (0.28 + 0.52 * (0.5 + 0.5 * sin(uTime * 2.2 + aPhase)));
    gl_Position = projectionMatrix * mvPos;
  }
`;

const PARTICLE_FRAGMENT = /* glsl */ `
  uniform vec3 uColorInner;
  uniform vec3 uColorOuter;
  varying float vAlpha;
  varying float vLayer;

  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;
    float glow = pow(1.0 - d * 2.0, 2.2);
    vec3 col = mix(uColorInner, uColorOuter, vLayer);
    gl_FragColor = vec4(col, glow * vAlpha * 0.65);
  }
`;

function createRadialGlowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 1, 128, 128, 128);
    grad.addColorStop(0, 'rgba(255, 248, 210, 0.95)');
    grad.addColorStop(0.16, 'rgba(255, 195, 75, 0.65)');
    grad.addColorStop(0.4, 'rgba(255, 130, 0, 0.22)');
    grad.addColorStop(0.75, 'rgba(255, 75, 0, 0.05)');
    grad.addColorStop(1, 'rgba(255, 50, 0, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export const DanerCore3D: React.FC<DanerCore3DProps> = ({
  visualState,
  audioMetricsRef,
  sizeClass = 'w-72 h-72 sm:w-88 sm:h-88 lg:w-[400px] lg:h-[400px]',
  reducedMotion = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<DanerVisualState>(visualState);
  const [webglFailed, setWebglFailed] = useState(false);
  const [sysReduced, setSysReduced] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false
  );

  useEffect(() => {
    stateRef.current = visualState;
  }, [visualState]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setSysReduced(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const staticMode = reducedMotion || sysReduced;

  useEffect(() => {
    const el = containerRef.current;
    if (!el || staticMode) return;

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

    const width = el.clientWidth || 360;
    const height = el.clientHeight || 360;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height);
    renderer.setClearColor(0x030508, 1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x030508);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(0, 0, 5.1);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const glowTex = createRadialGlowTexture();

    // 1. Luminous Central Nucleus + Additive Volumetric Corona Sprites
    const nucleusGeo = new THREE.SphereGeometry(0.18, 32, 32);
    const nucleusMat = new THREE.MeshBasicMaterial({ color: 0xfff5cc });
    geometries.push(nucleusGeo);
    materials.push(nucleusMat);
    const nucleusMesh = new THREE.Mesh(nucleusGeo, nucleusMat);
    rootGroup.add(nucleusMesh);

    const coreHaloMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xffb347,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    materials.push(coreHaloMat);
    const coreHalo = new THREE.Sprite(coreHaloMat);
    coreHalo.scale.set(0.72, 0.72, 1);
    rootGroup.add(coreHalo);

    const outerHaloMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xff6f00,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    materials.push(outerHaloMat);
    const outerHalo = new THREE.Sprite(outerHaloMat);
    outerHalo.scale.set(1.9, 1.9, 1);
    rootGroup.add(outerHalo);

    // 2. Geodesic Neural Energy Lattice
    const neuralGeo = new THREE.IcosahedronGeometry(1.0, 2);
    const neuralWire = new THREE.WireframeGeometry(neuralGeo);
    const neuralMat = new THREE.LineBasicMaterial({
      color: 0xff9d00,
      transparent: true,
      opacity: 0.56,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    geometries.push(neuralGeo, neuralWire);
    materials.push(neuralMat);
    const neuralMesh = new THREE.LineSegments(neuralWire, neuralMat);
    rootGroup.add(neuralMesh);

    const innerWebGeo = new THREE.IcosahedronGeometry(0.66, 1);
    const innerWebWire = new THREE.WireframeGeometry(innerWebGeo);
    const innerWebMat = new THREE.LineBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.64,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    geometries.push(innerWebGeo, innerWebWire);
    materials.push(innerWebMat);
    const innerWebMesh = new THREE.LineSegments(innerWebWire, innerWebMat);
    rootGroup.add(innerWebMesh);

    // 3. GPU Spherical Particle Field (crisp golden/amber embers)
    const particleCount = width < 260 || (navigator.hardwareConcurrency || 8) <= 4 ? 1400 : 2500;
    const pPositions = new Float32Array(particleCount * 3);
    const pSizes = new Float32Array(particleCount);
    const pPhases = new Float32Array(particleCount);
    const pLayers = new Float32Array(particleCount);

    for (let i = 0; i < particleCount; i++) {
      const layer = Math.random();
      const radius = 0.78 + layer * 0.95;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      pPositions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
      pPositions[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
      pPositions[i * 3 + 2] = radius * Math.cos(phi);
      pSizes[i] = 1.2 + Math.random() * 2.4;
      pPhases[i] = Math.random() * Math.PI * 2;
      pLayers[i] = layer;
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    pGeo.setAttribute('aSize', new THREE.BufferAttribute(pSizes, 1));
    pGeo.setAttribute('aPhase', new THREE.BufferAttribute(pPhases, 1));
    pGeo.setAttribute('aLayer', new THREE.BufferAttribute(pLayers, 1));

    const pMat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERTEX,
      fragmentShader: PARTICLE_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uAmp: { value: 0 },
        uHigh: { value: 0 },
        uWaveFreq: { value: 4.5 },
        uExpand: { value: 0 },
        uActive: { value: 1 },
        uColorInner: { value: new THREE.Color(0xffe082) },
        uColorOuter: { value: new THREE.Color(0xff6b00) },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    geometries.push(pGeo);
    materials.push(pMat);
    const particles = new THREE.Points(pGeo, pMat);
    rootGroup.add(particles);

    // 4. Independent 3D Orbital Energy Rings (crisp inner filament + glowing aura sheath)
    const ringConfigs = [
      { r: 1.24, tube: 0.022, color: 0xffa726, tilt: [0.55, 0.28, 0.1] },
      { r: 1.42, tube: 0.015, color: 0xffd166, tilt: [-0.72, 0.45, 0.35] },
      { r: 1.08, tube: 0.017, color: 0xff7b00, tilt: [1.15, -0.45, 0.2] },
      { r: 1.56, tube: 0.009, color: 0x38bdf8, tilt: [0.22, 0.92, -0.5] },
    ];
    const orbitalRings: THREE.Mesh[] = [];
    const ringMaterials: THREE.MeshBasicMaterial[] = [];

    for (const cfg of ringConfigs) {
      const rGeo = new THREE.TorusGeometry(cfg.r, cfg.tube, 12, 96);
      const rMat = new THREE.MeshBasicMaterial({
        color: cfg.color,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      geometries.push(rGeo);
      materials.push(rMat);
      ringMaterials.push(rMat);
      const mesh = new THREE.Mesh(rGeo, rMat);
      mesh.rotation.set(cfg.tilt[0], cfg.tilt[1], cfg.tilt[2]);
      orbitalRings.push(mesh);
      rootGroup.add(mesh);
    }

    // 5. Crisp Radial Energy Beams emerging from the core
    const beamCount = 28;
    const beamPositions = new Float32Array(beamCount * 6);
    const beamDirs: THREE.Vector3[] = [];
    for (let i = 0; i < beamCount; i++) {
      const theta = (i / beamCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.22;
      const phi = Math.acos(2 * Math.random() - 1);
      const dir = new THREE.Vector3(
        Math.sin(phi) * Math.cos(theta),
        Math.sin(phi) * Math.sin(theta),
        Math.cos(phi)
      ).normalize();
      beamDirs.push(dir);
      beamPositions[i * 6] = dir.x * 0.2;
      beamPositions[i * 6 + 1] = dir.y * 0.2;
      beamPositions[i * 6 + 2] = dir.z * 0.2;
      beamPositions[i * 6 + 3] = dir.x * 1.58;
      beamPositions[i * 6 + 4] = dir.y * 1.58;
      beamPositions[i * 6 + 5] = dir.z * 1.58;
    }
    const beamGeo = new THREE.BufferGeometry();
    const beamAttr = new THREE.BufferAttribute(beamPositions, 3);
    beamGeo.setAttribute('position', beamAttr);
    const beamMat = new THREE.LineBasicMaterial({
      color: 0xffaa2b,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    geometries.push(beamGeo);
    materials.push(beamMat);
    const beams = new THREE.LineSegments(beamGeo, beamMat);
    rootGroup.add(beams);

    let isVisible = true;
    const io = new IntersectionObserver((entries) => {
      isVisible = entries[0]?.isIntersecting ?? true;
    });
    io.observe(el);

    const onVisibility = () => {
      isVisible = !document.hidden;
    };
    document.addEventListener('visibilitychange', onVisibility);

    const ro = new ResizeObserver(() => {
      if (!el) return;
      const w = el.clientWidth || 360;
      const h = el.clientHeight || 360;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(el);

    let animId = 0;
    let activeLerp = stateRef.current === 'deactivated' ? 0.14 : 1.0;
    let expandPulse = 0;
    let lastState: DanerVisualState = stateRef.current;
    const startMs = performance.now();

    const colorAmber = new THREE.Color(0xff9d00);
    const colorOrange = new THREE.Color(0xff6b00);
    const colorGold = new THREE.Color(0xffd166);
    const colorWhiteGold = new THREE.Color(0xfff5cc);
    const colorDimAmber = new THREE.Color(0x523107);
    const colorCyan = new THREE.Color(0x38bdf8);
    const colorSuccess = new THREE.Color(0x4ade80);
    const colorError = new THREE.Color(0xf87171);

    const animate = () => {
      animId = requestAnimationFrame(animate);
      if (!isVisible || document.hidden) return;

      const t = (performance.now() - startMs) * 0.001;
      const s = stateRef.current;
      const audio = audioMetricsRef.current;

      if (s !== lastState) {
        if (s === 'completed') expandPulse = 0.35;
        lastState = s;
      }
      expandPulse *= 0.92;

      const targetActive = s === 'deactivated' ? 0.14 : s === 'activating' ? 0.85 : 1.0;
      activeLerp += (targetActive - activeLerp) * 0.08;

      const amp = s === 'deactivated' ? 0 : audio.amplitude;
      const bass = s === 'deactivated' ? 0 : audio.bass;
      const high = s === 'deactivated' ? 0 : audio.high;

      let primaryCol = colorAmber;
      let outerSparkCol = colorOrange;
      let secondaryCol = colorGold;
      let speed = 0.48;
      let beamLenBase = 1.54;
      let targetHaloOpacity = 0.92;
      let targetOuterHalo = 0.32;
      let targetNucCol = colorWhiteGold;

      if (s === 'deactivated') {
        speed = 0.06;
        neuralMat.opacity = 0.16;
        innerWebMat.opacity = 0.12;
        beamMat.opacity = 0.1;
        targetHaloOpacity = 0.22;
        targetOuterHalo = 0.08;
        targetNucCol = colorDimAmber;
        ringMaterials[0].opacity = 0.2;
        ringMaterials[1].opacity = 0.16;
        ringMaterials[2].opacity = 0.16;
      } else if (s === 'activating') {
        speed = 1.35;
        neuralMat.opacity = 0.62;
        innerWebMat.opacity = 0.72;
        beamMat.opacity = 0.72;
        beamLenBase = 1.72;
        targetHaloOpacity = 0.98;
        targetOuterHalo = 0.4;
        ringMaterials[0].opacity = 0.88;
        ringMaterials[1].opacity = 0.78;
        ringMaterials[2].opacity = 0.74;
      } else if (s === 'listening') {
        speed = 0.85 + amp * 1.4;
        neuralMat.opacity = 0.54 + amp * 0.3;
        innerWebMat.opacity = 0.64 + amp * 0.28;
        beamMat.opacity = 0.58 + amp * 0.35;
        beamLenBase = 1.54 + amp * 0.62;
        targetHaloOpacity = 0.9 + amp * 0.1;
        targetOuterHalo = 0.32 + amp * 0.18;
        ringMaterials[0].opacity = 0.86;
        ringMaterials[1].opacity = 0.75;
        ringMaterials[2].opacity = 0.7;
      } else if (s === 'thinking') {
        secondaryCol = colorCyan;
        speed = 1.6;
        neuralMat.opacity = 0.68;
        innerWebMat.opacity = 0.78;
        beamMat.opacity = 0.6;
        beamLenBase = 1.42;
        targetHaloOpacity = 0.95;
        targetOuterHalo = 0.36;
        ringMaterials[0].opacity = 0.88;
        ringMaterials[1].opacity = 0.78;
        ringMaterials[2].opacity = 0.72;
      } else if (s === 'executing' || s === 'awaiting_approval') {
        speed = 1.85;
        neuralMat.opacity = 0.66;
        innerWebMat.opacity = 0.74;
        beamMat.opacity = 0.76;
        beamLenBase = 1.74;
        targetHaloOpacity = 0.98;
        targetOuterHalo = 0.42;
        ringMaterials[0].opacity = 0.92;
        ringMaterials[1].opacity = 0.82;
        ringMaterials[2].opacity = 0.78;
      } else if (s === 'speaking') {
        speed = 1.1 + amp * 1.4;
        neuralMat.opacity = 0.58 + amp * 0.28;
        innerWebMat.opacity = 0.68 + amp * 0.26;
        beamMat.opacity = 0.65 + amp * 0.3;
        beamLenBase = 1.62 + amp * 0.65;
        targetHaloOpacity = 0.92 + amp * 0.08;
        targetOuterHalo = 0.36 + amp * 0.2;
        ringMaterials[0].opacity = 0.9;
        ringMaterials[1].opacity = 0.8;
        ringMaterials[2].opacity = 0.75;
      } else if (s === 'completed') {
        primaryCol = colorSuccess;
        outerSparkCol = colorGold;
        speed = 1.05;
        neuralMat.opacity = 0.58;
        innerWebMat.opacity = 0.68;
        beamMat.opacity = 0.7;
        ringMaterials[0].opacity = 0.86;
        ringMaterials[1].opacity = 0.74;
        ringMaterials[2].opacity = 0.7;
      } else if (s === 'error') {
        primaryCol = colorError;
        outerSparkCol = colorAmber;
        speed = 0.65;
        neuralMat.opacity = 0.58;
        innerWebMat.opacity = 0.52;
        beamMat.opacity = 0.54;
        ringMaterials[0].opacity = 0.78;
        ringMaterials[1].opacity = 0.64;
        ringMaterials[2].opacity = 0.58;
      } else {
        speed = 0.44;
        neuralMat.opacity = 0.52;
        innerWebMat.opacity = 0.6;
        beamMat.opacity = 0.58;
        ringMaterials[0].opacity = 0.84;
        ringMaterials[1].opacity = 0.72;
        ringMaterials[2].opacity = 0.68;
      }

      neuralMat.color.lerp(primaryCol, 0.12);
      innerWebMat.color.lerp(secondaryCol, 0.12);
      coreHaloMat.color.lerp(primaryCol, 0.12);
      outerHaloMat.color.lerp(outerSparkCol, 0.12);
      coreHaloMat.opacity += (targetHaloOpacity - coreHaloMat.opacity) * 0.1;
      outerHaloMat.opacity += (targetOuterHalo - outerHaloMat.opacity) * 0.1;
      nucleusMat.color.lerp(targetNucCol, 0.12);
      pMat.uniforms.uColorOuter.value.lerp(outerSparkCol, 0.12);
      pMat.uniforms.uColorInner.value.lerp(colorGold, 0.12);

      pMat.uniforms.uTime.value = t;
      pMat.uniforms.uAmp.value = amp;
      pMat.uniforms.uHigh.value = high;
      pMat.uniforms.uWaveFreq.value = s === 'thinking' ? 7.0 : 4.2 + amp * 3.0;
      pMat.uniforms.uExpand.value = expandPulse;
      pMat.uniforms.uActive.value = activeLerp;

      const nucScale =
        s === 'deactivated'
          ? 0.56
          : 1.0 + Math.sin(t * 2.4) * 0.04 + amp * 0.24 + bass * 0.1 + expandPulse * 0.25;
      nucleusMesh.scale.setScalar(nucScale);
      coreHalo.scale.setScalar(nucScale * (s === 'deactivated' ? 0.45 : 0.74 + amp * 0.25));
      outerHalo.scale.setScalar(nucScale * (s === 'deactivated' ? 1.0 : 1.85 + amp * 0.45));

      neuralMesh.rotation.y = t * 0.22 * speed;
      neuralMesh.rotation.x = Math.sin(t * 0.3) * 0.24;
      innerWebMesh.rotation.y = -t * 0.38 * speed;
      innerWebMesh.rotation.z = t * 0.19 * speed;
      particles.rotation.y = t * 0.14 * speed;
      particles.rotation.z = Math.cos(t * 0.2) * 0.1;

      orbitalRings[0].rotation.z = t * 0.48 * speed;
      orbitalRings[0].rotation.x += 0.002 * speed;
      orbitalRings[1].rotation.y = -t * 0.62 * speed;
      orbitalRings[2].rotation.x = t * 0.55 * speed;
      orbitalRings[3].rotation.z = -t * 0.35 * speed;
      ringMaterials[3].opacity = s === 'thinking' ? 0.68 : 0.18;

      const arr = beamAttr.array as Float32Array;
      for (let i = 0; i < beamCount; i++) {
        const dir = beamDirs[i];
        const pulse = Math.sin(t * 3.6 + i * 0.9) * 0.18 + amp * 0.55 + expandPulse * 0.55;
        const len = s === 'deactivated' ? 0.55 : beamLenBase + pulse;
        arr[i * 6 + 3] = dir.x * len;
        arr[i * 6 + 4] = dir.y * len;
        arr[i * 6 + 5] = dir.z * len;
      }
      beamAttr.needsUpdate = true;
      beams.rotation.y = t * 0.18 * speed;

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(animId);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      glowTex.dispose();
      renderer.domElement.remove();
      renderer.dispose();
    };
  }, [audioMetricsRef, staticMode]);

  if (webglFailed || staticMode) {
    const isOff = visualState === 'deactivated';
    return (
      <div className={`${sizeClass} relative flex items-center justify-center`} aria-hidden="true">
        <div
          className={`w-[78%] h-[78%] rounded-full border-2 flex items-center justify-center transition-all duration-300 ${
            isOff
              ? 'border-[#263344] bg-[#080C12] opacity-45'
              : 'border-[#FF9D00]/70 bg-[#080C12]/95 shadow-[0_0_48px_rgba(255,157,0,0.35)]'
          }`}
        >
          <div className="w-[56%] h-[56%] rounded-full border border-[#FFD166]/65 flex items-center justify-center">
            <div
              className={`w-9 h-9 rounded-full ${
                isOff ? 'bg-[#94A3B8]/40' : 'bg-[#FFF3B8] shadow-[0_0_24px_#FF9D00]'
              }`}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`${sizeClass} relative rounded-full overflow-hidden`}
      style={{
        maskImage: 'radial-gradient(circle, rgba(0,0,0,1) 56%, rgba(0,0,0,0) 74%)',
        WebkitMaskImage: 'radial-gradient(circle, rgba(0,0,0,1) 56%, rgba(0,0,0,0) 74%)',
      }}
      aria-hidden="true"
    />
  );
};
