import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { screenix } from './session';

export default function Optic() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' }); }
    catch { el.textContent = '◎'; return; }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    el.append(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, .1, 20);
    camera.position.z = 5;
    scene.add(new THREE.HemisphereLight(0xe8edf5, 0x245bff, 2.4));
    const light = new THREE.DirectionalLight(0xbbd6ff, 4);
    light.position.set(3, 4, 5); scene.add(light);
    const shell = new THREE.Mesh(new THREE.SphereGeometry(.79, 40, 32), new THREE.MeshStandardMaterial({ color: 0x313c52, metalness: .7, roughness: .27 }));
    scene.add(shell);
    const lens = new THREE.Mesh(new THREE.SphereGeometry(.45, 40, 24), new THREE.MeshStandardMaterial({ color: 0x245bff, emissive: 0x245bff }));
    lens.scale.z = .34; lens.position.z = .7; scene.add(lens);
    const rings = Array.from({ length: 4 }, (_, i) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(.89 + i * .14, i === 2 ? .032 : .015, 8, 96), new THREE.MeshStandardMaterial({ color: i % 2 ? 0xc1d7e3 : 0x245bff, metalness: .6, transparent: true, opacity: .85 }));
      ring.rotation.set(i * .55, i * .65, i); scene.add(ring); return ring;
    });
    const particles = new THREE.BufferGeometry();
    const coords = Array.from({ length: 210 }, (_, i) => Math.sin(i * 51.173 + i % 3) * 1.65);
    particles.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3));
    const dust = new THREE.Points(particles, new THREE.PointsMaterial({ size: .016, color: 0x86b6ed })); scene.add(dust);
    const resize = new ResizeObserver(() => { const w = el.clientWidth, h = el.clientHeight; renderer.setSize(w, h); camera.aspect = w / Math.max(1, h); camera.updateProjectionMatrix(); });
    resize.observe(el);
    const wave = new Uint8Array(128);
    let previous = 0;
    renderer.setAnimationLoop((time: number) => {
      if (document.hidden || time - previous < 32) return;
      const dt = Math.min(.1, (time - previous) / 1000); previous = time;
      const s = screenix.state;
      let amplitude = s.muted ? 0 : screenix.micLevel;
      if (s.speaking && screenix.analyser) {
        screenix.analyser.getByteTimeDomainData(wave);
        amplitude = Math.max(...wave.map(x => Math.abs(x - 128))) / 128;
      }
      lens.material.emissive.setHex(s.phase === 'Error' ? 0xe35a66 : s.phase === 'Reconnecting' ? 0xffbd59 : s.connected ? 0xb5ff39 : 0x245bff);
      lens.material.emissiveIntensity = s.connected ? .7 + amplitude * 3 : .3;
      rings.forEach((ring, i) => { ring.rotation.z += dt * (.1 + i * .08) * (s.analyzing ? 3 : 1); ring.rotation.y += dt * (s.connected ? .22 : .05); });
      dust.rotation.y += dt * .08;
      renderer.render(scene, camera);
    });
    return () => { resize.disconnect(); renderer.setAnimationLoop(null); for (const object of [shell, lens, ...rings, dust]) { object.geometry.dispose(); object.material.dispose(); } renderer.dispose(); renderer.domElement.remove(); };
  }, []);
  return <div className="sx-optic" ref={host} aria-label="SCREENIX optical core" />;
}
