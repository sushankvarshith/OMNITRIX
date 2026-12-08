import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { DanerCoreState } from '../../types/os';

interface OmniCore3DProps {
  variant: 'reactor' | 'daner' | 'package' | 'capsule';
  danerState?: DanerCoreState;
  sizeClass?: string;
  reducedMotion?: boolean;
}

export const OmniCore3D: React.FC<OmniCore3DProps> = ({
  variant,
  danerState = 'idle',
  sizeClass = 'w-64 h-64',
  reducedMotion = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<DanerCoreState>(danerState);
  const [systemReducedMotion, setSystemReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const staticCore = reducedMotion || systemReducedMotion;
  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setSystemReducedMotion(preference.matches);
    sync();
    preference.addEventListener('change', sync);
    return () => preference.removeEventListener('change', sync);
  }, []);
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    stateRef.current = danerState;
  }, [danerState]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || staticCore) return;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = el.clientWidth || 260;
    const height = el.clientHeight || 260;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
    camera.position.set(0, variant === 'daner' ? 0.5 : 0.4, 5.2);

    const keyLight = new THREE.DirectionalLight(0xd8ecff, 2.2);
    keyLight.position.set(3, 5, 4);
    scene.add(keyLight);

    const rimBlue = new THREE.PointLight(0x008cff, 3.2, 12);
    rimBlue.position.set(-3, 2, 2);
    scene.add(rimBlue);

    const coreLight = new THREE.PointLight(0xb6ff12, 2.8, 10);
    coreLight.position.set(0, 0, 1.5);
    scene.add(coreLight);

    const ambient = new THREE.AmbientLight(0x1b2b44, 1.1);
    scene.add(ambient);

    const group = new THREE.Group();
    scene.add(group);

    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const gunmetalMat = new THREE.MeshStandardMaterial({
      color: 0x162230,
      metalness: 0.88,
      roughness: 0.28,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0x6f8fb3,
      metalness: 0.94,
      roughness: 0.18,
    });
    const blueRingMat = new THREE.MeshStandardMaterial({
      color: 0x008cff,
      emissive: 0x008cff,
      emissiveIntensity: 1.1,
      metalness: 0.4,
      roughness: 0.2,
    });
    const energyMat = new THREE.MeshStandardMaterial({
      color: 0xb6ff12,
      emissive: 0xb6ff12,
      emissiveIntensity: 1.35,
      metalness: 0.2,
      roughness: 0.15,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x0a1c33,
      metalness: 0.1,
      roughness: 0.08,
      transmission: 0.65,
      transparent: true,
      opacity: 0.82,
      clearcoat: 1.0,
    });

    materials.push(gunmetalMat, chromeMat, blueRingMat, energyMat, glassMat);

    const outerTorusGeo = new THREE.TorusGeometry(1.52, 0.12, 20, 64);
    const midTorusGeo = new THREE.TorusGeometry(1.18, 0.055, 16, 56);
    const innerRingGeo = new THREE.TorusGeometry(0.86, 0.032, 16, 48);
    geometries.push(outerTorusGeo, midTorusGeo, innerRingGeo);

    const outerRing = new THREE.Mesh(outerTorusGeo, gunmetalMat);
    const midRing = new THREE.Mesh(midTorusGeo, chromeMat);
    const innerRing = new THREE.Mesh(innerRingGeo, blueRingMat);
    group.add(outerRing, midRing, innerRing);

    let coreMesh: THREE.Mesh;
    if (variant === 'package') {
      const boxGeo = new THREE.BoxGeometry(1.05, 1.05, 1.05);
      const innerOctGeo = new THREE.OctahedronGeometry(0.42, 0);
      geometries.push(boxGeo, innerOctGeo);
      const shell = new THREE.Mesh(boxGeo, glassMat);
      coreMesh = new THREE.Mesh(innerOctGeo, energyMat);
      group.add(shell, coreMesh);
    } else if (variant === 'daner') {
      const octGeo = new THREE.OctahedronGeometry(0.55, 1);
      const domeGeo = new THREE.SphereGeometry(0.82, 28, 28);
      const platGeo = new THREE.CylinderGeometry(1.25, 1.48, 0.16, 40);
      geometries.push(octGeo, domeGeo, platGeo);
      coreMesh = new THREE.Mesh(octGeo, energyMat);
      const glassShell = new THREE.Mesh(domeGeo, glassMat);
      const platform = new THREE.Mesh(platGeo, gunmetalMat);
      platform.position.y = -1.35;
      group.add(coreMesh, glassShell, platform);
    } else {
      const sphereGeo = new THREE.SphereGeometry(0.68, 32, 32);
      const torusKnotGeo = new THREE.OctahedronGeometry(0.45, 0);
      geometries.push(sphereGeo, torusKnotGeo);
      const lens = new THREE.Mesh(sphereGeo, glassMat);
      coreMesh = new THREE.Mesh(torusKnotGeo, energyMat);
      group.add(lens, coreMesh);
    }

    let isVisible = true;
    const io = new IntersectionObserver((entries) => {
      isVisible = entries[0]?.isIntersecting ?? true;
    });
    io.observe(el);

    const ro = new ResizeObserver(() => {
      if (!el || !renderer) return;
      const w = el.clientWidth || 260;
      const h = el.clientHeight || 260;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(el);

    let animId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      animId = requestAnimationFrame(animate);
      if (!isVisible || !renderer) return;

      const t = clock.getElapsedTime();
      const s = stateRef.current;

      // Semantic State Illumination & Motion
      if (variant === 'daner') {
        if (s === 'waiting_approval') {
          energyMat.color.setHex(0xffb547);
          energyMat.emissive.setHex(0xffb547);
          coreLight.color.setHex(0xffb547);
          energyMat.emissiveIntensity = 1.2 + Math.sin(t * 2.5) * 0.2;
        } else if (s === 'failed') {
          energyMat.color.setHex(0xff4545);
          energyMat.emissive.setHex(0xff4545);
          coreLight.color.setHex(0xff4545);
          energyMat.emissiveIntensity = 1.1;
        } else if (s === 'executing' || s === 'planning' || s === 'listening') {
          energyMat.color.setHex(0xb6ff12);
          energyMat.emissive.setHex(0xb6ff12);
          coreLight.color.setHex(0x58dfff);
          energyMat.emissiveIntensity = 1.6 + Math.sin(t * 6) * 0.45;
        } else {
          energyMat.color.setHex(0xb6ff12);
          energyMat.emissive.setHex(0xb6ff12);
          coreLight.color.setHex(0xb6ff12);
          energyMat.emissiveIntensity = 1.15 + Math.sin(t * 1.8) * 0.18;
        }
      }

      const speed =
        s === 'executing' || s === 'planning' ? 1.8 : s === 'understanding' || s === 'listening' ? 1.25 : 0.45;

      outerRing.rotation.z = t * 0.22 * speed;
      outerRing.rotation.x = Math.sin(t * 0.4) * 0.18;
      midRing.rotation.y = t * 0.45 * speed;
      midRing.rotation.x = Math.cos(t * 0.35) * 0.32;
      innerRing.rotation.z = -t * 0.65 * speed;
      coreMesh.rotation.y = t * 0.8 * speed;
      coreMesh.rotation.x = Math.sin(t * 0.5) * 0.25;
      group.position.y = Math.sin(t * 1.6) * 0.06;

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(animId);
      io.disconnect();
      ro.disconnect();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      renderer?.domElement.remove();
      renderer?.dispose();
    };
  }, [variant, staticCore]);

  if (webglFailed || staticCore) {
    return (
      <div className={`${sizeClass} relative flex items-center justify-center`}>
        <div className="w-[78%] h-[78%] rounded-full border-2 border-[#008CFF]/60 bg-[#080C10]/90 flex items-center justify-center shadow-[0_0_28px_rgba(0,140,255,0.28)]">
          <div className="w-[56%] h-[56%] rounded-full border-2 border-[#B6FF12]/70 flex items-center justify-center">
            <div className="w-7 h-7 rotate-45 bg-[#B6FF12]/80 shadow-[0_0_18px_#B6FF12]" />
          </div>
        </div>
      </div>
    );
  }

  return <div ref={containerRef} className={`${sizeClass} relative`} aria-hidden="true" />;
};
