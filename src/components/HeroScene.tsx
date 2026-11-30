"use client";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

/**
 * HumanInbox hero: a 3D fingerprint "gate".
 *  - ridges are glossy clear-coated tubes laid on a dome (the centre bulges
 *    toward the viewer like a fingertip), lit by three's RoomEnvironment
 *  - light pulses run along each ridge, a scan beam sweeps the print
 *  - envelopes drift in: humans pass and get a yellow seal, bots turn red and dissolve
 *  - UnrealBloom on desktop for the glow; phones skip bloom
 * Everything here ships with three.js (no external assets or licences).
 */

const INK = 0x0d0c09;
const PAPER = 0xf5f2ea;
const YELLOW = 0xfcff52;
const BOT = 0x5b5a57;
const RED = 0xff5a4a;

type Letter = {
  mesh: THREE.Group;
  body: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  seal: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  human: boolean;
  speed: number;
  spin: number;
  state: "in" | "passed" | "dying";
};

type Pulse = { mesh: THREE.Mesh; curve: THREE.CatmullRomCurve3; t: number; speed: number };

/** Soft radial / linear gradient textures drawn on a canvas: no image files needed. */
function radialTexture(inner: string, outer: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grd.addColorStop(0, inner);
  grd.addColorStop(1, outer);
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function beamTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d")!;
  const v = g.createLinearGradient(0, 0, 0, 128);
  v.addColorStop(0, "rgba(252,255,82,0)");
  v.addColorStop(0.44, "rgba(252,255,82,0.28)");
  v.addColorStop(0.5, "rgba(255,255,230,0.95)");
  v.addColorStop(0.56, "rgba(252,255,82,0.28)");
  v.addColorStop(1, "rgba(252,255,82,0)");
  g.fillStyle = v;
  g.fillRect(0, 0, 256, 128);
  // fade the two ends so the beam never shows a hard edge
  g.globalCompositeOperation = "destination-in";
  const h = g.createLinearGradient(0, 0, 256, 0);
  h.addColorStop(0, "rgba(0,0,0,0)");
  h.addColorStop(0.2, "rgba(0,0,0,1)");
  h.addColorStop(0.8, "rgba(0,0,0,1)");
  h.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = h;
  g.fillRect(0, 0, 256, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export default function HeroScene({ variant = "hero" }: { variant?: "hero" | "ambient" }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const small = window.innerWidth < 720;
    const hero = variant === "hero";
    const useBloom = hero && !small;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: !useBloom, alpha: !useBloom, powerPreference: small ? "low-power" : "high-performance" });
    } catch {
      return; // no WebGL: the CSS backdrop is the fallback
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, small ? 1.25 : 1.75));
    renderer.toneMapping = THREE.NeutralToneMapping; // keeps Celo yellow true instead of washing it out
    renderer.toneMappingExposure = 1.0;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(INK, useBloom ? 1 : 0);
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    if (useBloom) scene.background = new THREE.Color(INK);
    scene.fog = new THREE.Fog(INK, 15, 34);

    // Studio reflections from three's built-in RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.65;

    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 60);
    camera.position.set(0, 0, 12);

    scene.add(new THREE.AmbientLight(0xffffff, 0.35));
    const key = new THREE.PointLight(0xffffff, 28, 30);
    key.position.set(2, 3, 6);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xffffff, 1.4);
    rim.position.set(-6, 4, 3);
    scene.add(rim);

    // ── Fingerprint gate ──
    const gate = new THREE.Group();
    gate.position.set(0, hero ? 0.3 : 0, 0);
    const ridgeMat = new THREE.MeshPhysicalMaterial({
      color: YELLOW,
      emissive: 0xd8dc00,
      emissiveIntensity: hero ? 0.18 : 0.08,
      metalness: 0.15,
      roughness: 0.28,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
      transparent: !hero,
      opacity: hero ? 1 : 0.45,
    });

    const rings = 7;
    const rMax = 0.5 + (rings - 1) * 0.4;
    const dome = 1.1; // how far the centre bulges toward the camera
    const curves: THREE.CatmullRomCurve3[] = [];
    const ridgeMeshes: THREE.Mesh[] = [];
    for (let i = 0; i < rings; i++) {
      const r = 0.5 + i * 0.4;
      const open = 0.5 + i * 0.05; // bottom opening, like a fingertip
      const start = -Math.PI / 2 + open;
      const end = Math.PI * 1.5 - open;
      const breakAt = start + ((i * 2.3) % 1) * (end - start) * 0.8 + 0.4;
      const pts: THREE.Vector3[] = [];
      for (let a = start; a <= end; a += 0.03) {
        if (i > 0 && Math.abs(a - breakAt) < 0.15) {
          pts.push(new THREE.Vector3(NaN, NaN, NaN)); // marks a break
          continue;
        }
        const wobble = 1 + Math.sin(a * 3 + i) * 0.025;
        const x = Math.cos(a) * r * wobble;
        const y = Math.sin(a) * r * 1.28 * wobble + r * 0.18;
        const rr = Math.min(1, Math.hypot(x, y / 1.28) / (rMax * 1.05));
        pts.push(new THREE.Vector3(x, y, dome * (1 - rr * rr)));
      }
      // split at breaks into separate segments
      const segs: THREE.Vector3[][] = [[]];
      for (const p of pts) {
        if (Number.isNaN(p.x)) {
          if (segs[segs.length - 1].length) segs.push([]);
        } else segs[segs.length - 1].push(p);
      }
      for (const seg of segs) {
        if (seg.length < 4) continue;
        const curve = new THREE.CatmullRomCurve3(seg);
        curves.push(curve);
        const geo = new THREE.TubeGeometry(curve, Math.max(32, seg.length * 3), 0.085, small ? 8 : 16, false);
        const m = new THREE.Mesh(geo, ridgeMat);
        m.userData.phase = i * 0.6;
        gate.add(m);
        ridgeMeshes.push(m);
        // rounded end caps
        for (const end of [seg[0], seg[seg.length - 1]]) {
          const cap = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 12), ridgeMat);
          cap.position.copy(end);
          m.add(cap);
          cap.position.sub(m.position);
        }
      }
    }

    // glow halo behind the print
    const halo = new THREE.Mesh(
      new THREE.PlaneGeometry(6.5, 7.8),
      new THREE.MeshBasicMaterial({ map: radialTexture("rgba(252,255,82,0.07)", "rgba(252,255,82,0)"), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    halo.position.set(0, 0.35, -0.6);
    gate.add(halo);

    // light pulses travelling along the ridges
    const pulses: Pulse[] = [];
    const pulseGeo = new THREE.SphereGeometry(0.11, 16, 16);
    const pulseMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    const pulseCount = hero ? (small ? 4 : 9) : 0;
    for (let k = 0; k < pulseCount; k++) {
      const curve = curves[Math.floor(Math.random() * curves.length)];
      const mesh = new THREE.Mesh(pulseGeo, pulseMat);
      gate.add(mesh);
      pulses.push({ mesh, curve, t: Math.random(), speed: 0.12 + Math.random() * 0.15 });
    }

    // scan beam sweeping the print
    const beam = new THREE.Mesh(
      new THREE.PlaneGeometry(6.2, 0.7),
      new THREE.MeshBasicMaterial({ map: beamTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: hero ? 0.9 : 0.3 }),
    );
    beam.position.z = dome + 0.25;
    gate.add(beam);

    scene.add(gate);

    // ── Dust ──
    const dustCount = small ? 350 : 800;
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (Math.random() - 0.5) * 36;
      dustPos[i * 3 + 1] = (Math.random() - 0.5) * 22;
      dustPos[i * 3 + 2] = -Math.random() * 18 + 2;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
    const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: PAPER, size: 0.035, transparent: true, opacity: 0.5, depthWrite: false }));
    scene.add(dust);

    // ── Letters ──
    const letters: Letter[] = [];
    const envGeo = new THREE.BoxGeometry(0.9, 0.6, 0.03);
    const flapGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-0.43, 0.28, 0.02),
      new THREE.Vector3(0, -0.02, 0.02),
      new THREE.Vector3(0.43, 0.28, 0.02),
    ]);
    const sealGeo = new THREE.CircleGeometry(0.11, 20);
    const count = hero ? (small ? 14 : 22) : 10;

    function spawn(l: Letter, initial: boolean) {
      l.human = Math.random() > 0.42;
      l.body.material.color.set(l.human ? PAPER : BOT);
      l.body.material.emissive.set(0x000000);
      l.body.material.opacity = 1;
      l.seal.material.opacity = 0;
      l.state = "in";
      l.speed = 0.6 + Math.random() * 0.8;
      l.spin = (Math.random() - 0.5) * 0.8;
      const gx = gate.position.x;
      l.mesh.position.set(initial ? gx - 3 - Math.random() * 14 : gx - 11 - Math.random() * 4, (Math.random() - 0.5) * 7, (Math.random() - 0.5) * 4 - 1);
      l.mesh.rotation.set(Math.random() * 0.6, Math.random() * 0.6, Math.random() * 0.6);
      l.mesh.scale.setScalar(0.7 + Math.random() * 0.5);
    }
    for (let i = 0; i < count; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(envGeo, new THREE.MeshStandardMaterial({ color: 0xd9d5cb, roughness: 0.7, metalness: 0, transparent: true }));
      const flap = new THREE.Line(flapGeo, new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.55 }));
      const seal = new THREE.Mesh(sealGeo, new THREE.MeshBasicMaterial({ color: YELLOW, transparent: true, opacity: 0 }));
      seal.position.set(0, -0.02, 0.025);
      g.add(body, flap, seal);
      scene.add(g);
      const l: Letter = { mesh: g, body, seal, human: true, speed: 1, spin: 0, state: "in" };
      spawn(l, true);
      letters.push(l);
    }

    // ── Post-processing (desktop hero only) ──
    let composer: EffectComposer | null = null;
    let bloom: UnrealBloomPass | null = null;
    if (useBloom) {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.42, 0.3, 0.92); // only the hottest highlights glow
      composer.addPass(bloom);
      composer.addPass(new OutputPass());
    }

    // ── Sizing ──
    function resize() {
      const w = host!.clientWidth;
      const h = host!.clientHeight;
      renderer.setSize(w, h, false);
      composer?.setSize(w, h);
      bloom?.setSize(w, h);
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
      if (hero) {
        const halfW = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z * camera.aspect;
        const wide = w >= 720;
        gate.position.x = wide ? halfW * 0.46 : 0; // right half on desktop, centred on phones
        const fit = wide ? Math.min(1, (halfW * 0.5) / 3.2) : Math.min(1, halfW / 3.4);
        gate.scale.setScalar(Math.max(0.6, fit));
      }
    }
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    const mouse = { x: 0, y: 0 };
    const onMove = (e: PointerEvent) => {
      mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
      mouse.y = (e.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener("pointermove", onMove, { passive: true });

    // ── Loop ──
    const timer = new THREE.Timer();
    timer.connect(document);
    const tmp = new THREE.Vector3();
    let raf = 0;
    let running = true;

    function frame() {
      timer.update();
      const dt = Math.min(timer.getDelta(), 0.05);
      const t = timer.getElapsed();

      // gate: slow turn + pointer tilt shows off the dome and reflections
      gate.rotation.y = Math.sin(t * 0.35) * 0.32 + mouse.x * 0.35;
      gate.rotation.x = Math.sin(t * 0.27) * 0.06 + mouse.y * 0.18;
      ridgeMeshes.forEach((m) => {
        const s = 1 + Math.sin(t * 1.4 - m.userData.phase) * 0.012;
        m.scale.set(s, s, 1);
      });
      ridgeMat.emissiveIntensity = (hero ? 0.16 : 0.08) + Math.sin(t * 1.4) * 0.05;

      // scan beam: up and down over the print
      const span = 3.3;
      beam.position.y = 0.35 + Math.sin(t * 0.9) * span;
      (beam.material as THREE.MeshBasicMaterial).opacity = (hero ? 0.55 : 0.2) * (0.6 + 0.4 * Math.abs(Math.cos(t * 0.9)));

      for (const p of pulses) {
        p.t += dt * p.speed;
        if (p.t > 1) {
          p.t = 0;
          p.curve = curves[Math.floor(Math.random() * curves.length)];
        }
        p.curve.getPointAt(p.t, tmp);
        p.mesh.position.set(tmp.x, tmp.y, tmp.z + 0.02);
        const fade = Math.sin(p.t * Math.PI);
        p.mesh.scale.setScalar(0.4 + fade * 0.8);
      }

      dust.rotation.y = t * 0.01;
      camera.position.x += (mouse.x * 0.8 - camera.position.x) * 0.03;
      camera.position.y += (-mouse.y * 0.5 - camera.position.y) * 0.03;
      camera.lookAt(0, 0, 0);

      for (const l of letters) {
        const p = l.mesh.position;
        if (l.state === "dying") {
          l.body.material.opacity = Math.max(0, l.body.material.opacity - dt * 1.6);
          l.mesh.scale.multiplyScalar(1 - dt * 0.9);
          p.y -= dt * 0.6;
          if (l.body.material.opacity <= 0) spawn(l, false);
          continue;
        }
        p.x += l.speed * dt;
        p.y += Math.sin(t * 0.8 + l.speed * 5) * dt * 0.15;
        l.mesh.rotation.x += l.spin * dt * 0.5;
        l.mesh.rotation.y += l.spin * dt;
        const dx = p.x - gate.position.x;
        const near = Math.abs(dx) < 0.25 && Math.hypot(p.y - gate.position.y, p.z) < 3.4 * gate.scale.x;
        if (l.state === "in" && near) {
          if (l.human) {
            l.state = "passed";
            l.body.material.emissive.set(YELLOW);
            l.body.material.emissiveIntensity = 0.45;
          } else {
            l.state = "dying";
            l.body.material.color.set(RED);
            l.body.material.emissive.set(RED);
            l.body.material.emissiveIntensity = 0.5;
          }
        }
        if (l.state === "passed") {
          l.seal.material.opacity = Math.min(1, l.seal.material.opacity + dt * 2);
          l.body.material.emissiveIntensity = Math.max(0, l.body.material.emissiveIntensity - dt * 0.4);
        }
        if (p.x > gate.position.x + 11) spawn(l, false);
      }

      if (composer) composer.render();
      else renderer.render(scene, camera);
      if (running && !reduced) raf = requestAnimationFrame(frame);
    }
    frame();

    const onVis = () => {
      const visible = document.visibilityState === "visible";
      if (visible && !running && !reduced) {
        running = true;
        timer.reset?.();
        raf = requestAnimationFrame(frame);
      } else if (!visible) {
        running = false;
        cancelAnimationFrame(raf);
      }
    };
    document.addEventListener("visibilitychange", onVis);

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("visibilitychange", onVis);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose?.();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose?.();
      });
      timer.dispose();
      envTex.dispose();
      pmrem.dispose();
      composer?.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [variant]);

  return <div ref={ref} className={`scene scene-${variant}`} aria-hidden="true" />;
}
