"use client";
import { useEffect, useRef } from "react";
import * as THREE from "three";

/**
 * The HumanInbox background: a glowing fingerprint "gate" made of arcs,
 * envelopes drifting toward it, and a dust field.
 *  - cream envelopes (humans) pass through the gate and pick up a yellow seal
 *  - grey envelopes (bots) hit the gate, flash red and dissolve
 * Lightweight on purpose: ~40 meshes, one Points cloud, capped DPR,
 * paused when the tab is hidden, a single still frame for reduced motion.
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
  t: number;
};

export default function HeroScene({ variant = "hero" }: { variant?: "hero" | "ambient" }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const small = window.innerWidth < 720;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
    } catch {
      return; // no WebGL: the CSS gradient behind it is the fallback
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, small ? 1.25 : 1.6));
    renderer.setClearColor(INK, 0);
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(INK, 15, 34);
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 60);
    camera.position.set(0, 0, 12);

    scene.add(new THREE.AmbientLight(0xffffff, 1.1));
    const fill = new THREE.DirectionalLight(0xffffff, 0.9);
    fill.position.set(-4, 5, 8);
    scene.add(fill);
    const key = new THREE.PointLight(YELLOW, 40, 30);
    key.position.set(2, 3, 6);
    scene.add(key);

    // ── Fingerprint gate: nested open arcs, each a thin tube ──
    const gate = new THREE.Group();
    const gateX = variant === "hero" && !small ? 3.4 : 0;
    gate.position.set(gateX, variant === "hero" ? 0.3 : 0, 0);
    const arcMat = new THREE.MeshBasicMaterial({ color: YELLOW, transparent: true, opacity: variant === "hero" ? 0.95 : 0.35 });
    const arcs: THREE.Mesh[] = [];
    const rings = 6;
    for (let i = 0; i < rings; i++) {
      const r = 0.55 + i * 0.42;
      // Fingerprint ridges: open at the bottom like a fingertip, each broken
      // at a different spot so it never reads as a target.
      const pts: THREE.Vector3[] = [];
      const open = 0.55 + i * 0.05; // half-width of the bottom opening (radians)
      const start = -Math.PI / 2 + open;
      const end = Math.PI * 1.5 - open;
      const breakAt = start + ((i * 2.3) % 1) * (end - start) * 0.8 + 0.4;
      for (let a = start; a <= end; a += 0.035) {
        if (i > 0 && Math.abs(a - breakAt) < 0.16) continue;
        const wobble = 1 + Math.sin(a * 3 + i) * 0.025;
        pts.push(new THREE.Vector3(Math.cos(a) * r * wobble, Math.sin(a) * r * 1.28 * wobble + r * 0.18, 0));
      }
      // a ridge with a break becomes two segments
      const segs: THREE.Vector3[][] = [[]];
      for (let k = 0; k < pts.length; k++) {
        if (k > 0 && pts[k].distanceTo(pts[k - 1]) > r * 0.1) segs.push([]);
        segs[segs.length - 1].push(pts[k]);
      }
      for (const seg of segs) {
        if (seg.length < 4) continue;
        const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(seg), Math.max(24, seg.length * 2), 0.06, 8, false);
        const m = new THREE.Mesh(geo, arcMat);
        m.userData.phase = i * 0.6;
        gate.add(m);
        arcs.push(m);
      }
    }
    // soft glow disc behind the gate
    const glow = new THREE.Mesh(
      new THREE.CircleGeometry(3.6, 48),
      new THREE.MeshBasicMaterial({ color: YELLOW, transparent: true, opacity: variant === "hero" ? 0.06 : 0.03 }),
    );
    glow.position.z = -0.4;
    gate.add(glow);
    scene.add(gate);

    // ── Dust ──
    const dustCount = small ? 350 : 700;
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (Math.random() - 0.5) * 34;
      dustPos[i * 3 + 1] = (Math.random() - 0.5) * 20;
      dustPos[i * 3 + 2] = -Math.random() * 18 + 2;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
    const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: PAPER, size: 0.035, transparent: true, opacity: 0.55 }));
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
    const count = variant === "hero" ? (small ? 14 : 24) : 10;

    function spawn(l: Letter, initial: boolean) {
      l.human = Math.random() > 0.42;
      l.body.material.color.set(l.human ? PAPER : BOT);
      l.body.material.emissive.set(0x000000);
      l.body.material.opacity = 1;
      l.seal.material.opacity = 0;
      l.state = "in";
      l.t = 0;
      l.speed = 0.6 + Math.random() * 0.8;
      l.spin = (Math.random() - 0.5) * 0.8;
      const side = Math.random() > 0.5 ? 1 : -1;
      l.mesh.position.set(
        initial ? gate.position.x - 3 - Math.random() * 14 : gate.position.x - 11 - Math.random() * 4,
        (Math.random() - 0.5) * 7,
        (Math.random() - 0.5) * 4 * side - 1,
      );
      l.mesh.rotation.set(Math.random() * 0.6, Math.random() * 0.6, Math.random() * 0.6);
      l.mesh.scale.setScalar(0.7 + Math.random() * 0.5);
    }

    for (let i = 0; i < count; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(envGeo, new THREE.MeshStandardMaterial({ color: PAPER, roughness: 0.6, transparent: true }));
      const flap = new THREE.Line(flapGeo, new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.55 }));
      const seal = new THREE.Mesh(sealGeo, new THREE.MeshBasicMaterial({ color: YELLOW, transparent: true, opacity: 0 }));
      seal.position.set(0, -0.02, 0.025);
      g.add(body, flap, seal);
      scene.add(g);
      const l: Letter = { mesh: g, body, seal, human: true, speed: 1, spin: 0, state: "in", t: 0 };
      spawn(l, true);
      letters.push(l);
    }

    // ── Sizing, input, loop ──
    function resize() {
      const w = host!.clientWidth;
      const h = host!.clientHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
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

    const clock = new THREE.Clock();
    let raf = 0;
    let running = true;

    function frame() {
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.elapsedTime;

      // breathing ridges
      arcs.forEach((a, i) => {
        const s = 1 + Math.sin(t * 1.4 - a.userData.phase) * 0.018;
        a.scale.set(s, s, 1);
        a.rotation.z = Math.sin(t * 0.25 + i) * 0.03;
      });
      gate.rotation.y = Math.sin(t * 0.3) * 0.25 + mouse.x * 0.25;
      gate.rotation.x = mouse.y * 0.12;
      (glow.material as THREE.MeshBasicMaterial).opacity = (variant === "hero" ? 0.05 : 0.025) + Math.sin(t * 1.4) * 0.015;

      dust.rotation.y = t * 0.01;
      camera.position.x += (mouse.x * 0.8 - camera.position.x) * 0.03;
      camera.position.y += (-mouse.y * 0.5 - camera.position.y) * 0.03;
      camera.lookAt(gateX * 0.35, 0, 0);

      for (const l of letters) {
        const p = l.mesh.position;
        l.t += dt;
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
        const near = Math.abs(dx) < 0.25 && Math.hypot(p.y - gate.position.y, p.z) < 3.2;
        if (l.state === "in" && near) {
          if (l.human) {
            l.state = "passed";
            l.body.material.emissive.set(YELLOW);
            l.body.material.emissiveIntensity = 0.35;
          } else {
            l.state = "dying";
            l.body.material.color.set(RED);
          }
        }
        if (l.state === "passed") {
          l.seal.material.opacity = Math.min(1, l.seal.material.opacity + dt * 2);
          l.body.material.emissiveIntensity = Math.max(0, l.body.material.emissiveIntensity - dt * 0.4);
        }
        if (p.x > gate.position.x + 10) spawn(l, false);
      }

      renderer.render(scene, camera);
      if (running && !reduced) raf = requestAnimationFrame(frame);
    }
    frame();

    const onVis = () => {
      const visible = document.visibilityState === "visible";
      if (visible && !running && !reduced) {
        running = true;
        clock.getDelta();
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
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [variant]);

  return <div ref={ref} className={`scene scene-${variant}`} aria-hidden="true" />;
}
