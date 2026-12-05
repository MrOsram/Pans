"use client";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { dayFactor, localToWorld, type Item, type Layout, type Theme } from "@/lib/shared/world";

export interface EnvSettings {
  hour: number;
  light: number; // 0.4 – 1.6
  effects: number; // 0 – 1
  animate: boolean;
  tier: "low" | "medium" | "high";
}

const rng = (seed: number) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, repeat?: [number, number]) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d")!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (repeat) t.repeat.set(...repeat);
  return t;
}
const shade = (hex: string, f: number) => { const c = new THREE.Color(hex); c.multiplyScalar(f); return `#${c.getHexString()}`; };

function floorTexture(theme: Theme, hx: number, hz: number) {
  const base = theme.floorColor;
  const R = rng(7);
  if (theme.floor === "wood") return canvasTex(512, 512, (g, w, h) => {
    const plank = w / 6;
    g.fillStyle = shade(base, 0.7); g.fillRect(0, 0, w, h);
    for (let i = 0; i < 6; i++) {
      for (let j = -1; j < 4; j++) {
        g.fillStyle = shade(base, 0.82 + R() * 0.38);
        g.fillRect(i * plank, j * (h / 3) + ((i % 2) * h) / 6, plank - 1.5, h / 3 - 1.5);
      }
    }
    for (let k = 0; k < 600; k++) { g.strokeStyle = `rgba(0,0,0,${0.04 + R() * 0.06})`; g.beginPath(); const x = R() * w, y = R() * h; g.moveTo(x, y); g.lineTo(x + (R() - 0.5) * 4, y + 20 + R() * 40); g.stroke(); }
  }, [hx / 2.2, hz / 2.2]);
  if (theme.floor === "stone") return canvasTex(512, 512, (g, w, h) => {
    const n = 4;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { g.fillStyle = shade(base, 0.88 + R() * 0.24); g.fillRect((i * w) / n + 2, (j * h) / n + 2, w / n - 4, h / n - 4); }
    for (let k = 0; k < 2200; k++) { g.fillStyle = `rgba(${R() > 0.5 ? 255 : 0},${R() > 0.5 ? 255 : 0},${R() > 0.5 ? 255 : 0},0.035)`; g.fillRect(R() * w, R() * h, 2, 2); }
  }, [hx / 2.4, hz / 2.4]);
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let k = 0; k < 9000; k++) { g.fillStyle = `rgba(${R() > 0.5 ? 255 : 0},${R() > 0.5 ? 255 : 0},${R() > 0.5 ? 255 : 0},0.06)`; g.fillRect(R() * w, R() * h, 1.5, 1.5); }
  }, [hx / 1.6, hz / 1.6]);
}

function wallTexture(color: string) {
  const R = rng(3);
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = color; g.fillRect(0, 0, w, h);
    for (let k = 0; k < 5000; k++) { g.fillStyle = `rgba(${R() > 0.5 ? 255 : 0},${R() > 0.5 ? 255 : 0},${R() > 0.5 ? 255 : 0},0.03)`; g.fillRect(R() * w, R() * h, 3, 3); }
  }, [6, 2]);
}

function outsideTexture(theme: Theme, v: number) {
  const R = rng(100 + v);
  return canvasTex(256, 384, (g, w, h) => {
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, theme.skyTop); sky.addColorStop(0.8, theme.skyBottom);
    g.fillStyle = sky; g.fillRect(0, 0, w, h);
    if (theme.weather === "stars") {
      for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(255,255,255,${0.3 + R() * 0.7})`; g.fillRect(R() * w, R() * h * 0.75, R() > 0.9 ? 2 : 1, R() > 0.9 ? 2 : 1); }
      g.fillStyle = "#f3f0dc"; g.beginPath(); g.arc(w * 0.72, h * 0.2, 14, 0, 7); g.fill();
      g.fillStyle = "rgba(10,14,30,0.9)"; g.beginPath(); g.arc(w * 0.72 + 6, h * 0.2 - 3, 12, 0, 7); g.fill();
    } else {
      for (let i = 0; i < 5; i++) { g.fillStyle = theme.weather === "rain" ? "rgba(200,210,220,0.18)" : "rgba(255,255,255,0.32)"; const cx = R() * w, cy = h * (0.1 + R() * 0.35); for (let k = 0; k < 5; k++) { g.beginPath(); g.ellipse(cx + k * 14 - 28, cy + (k % 2) * 4, 30, 11, 0, 0, 7); g.fill(); } }
    }
    // distant silhouette
    const base = h * 0.78;
    if (theme.weather === "fireflies" || v === 2) {
      for (let i = 0; i < 26; i++) { g.fillStyle = shade("#2f5a3d", 0.7 + R() * 0.7); g.beginPath(); g.arc(R() * w, base + R() * 24, 22 + R() * 30, 0, 7); g.fill(); }
    } else {
      let x = 0;
      while (x < w) { const bw = 14 + R() * 26, bh = 28 + R() * 90; g.fillStyle = theme.weather === "stars" ? "#0a0d18" : theme.weather === "rain" ? "#485361" : shade("#6c7a8c", 0.7 + R() * 0.3); g.fillRect(x, base - bh, bw, bh + h); if (theme.weather === "stars" || theme.weather === "rain") for (let q = 0; q < 6; q++) { g.fillStyle = `rgba(255,214,140,${0.3 + R() * 0.5})`; g.fillRect(x + 3 + R() * (bw - 6), base - bh + 6 + R() * (bh - 10), 3, 3); } x += bw + 2; }
    }
    g.fillStyle = theme.weather === "stars" ? "#070a14" : shade("#3f5748", 0.9); g.fillRect(0, h * 0.9, w, h * 0.1);
  });
}

function rainTexture() {
  const R = rng(55);
  const t = canvasTex(128, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) { const x = R() * w, y = R() * h, l = 16 + R() * 26; g.strokeStyle = `rgba(210,225,245,${0.18 + R() * 0.35})`; g.lineWidth = 1 + R(); g.beginPath(); g.moveTo(x, y); g.lineTo(x - 2, y + l); g.stroke(); }
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(220,235,255,${0.12 + R() * 0.2})`; g.beginPath(); g.arc(R() * w, R() * h, 1 + R() * 2, 0, 7); g.fill(); }
  });
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function rugTexture(color: string) {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = color; g.fillRect(0, 0, w, h);
    g.strokeStyle = shade(color, 1.6); g.lineWidth = 6; g.strokeRect(14, 14, w - 28, h - 28);
    g.strokeStyle = shade(color, 0.6); g.lineWidth = 3; g.strokeRect(28, 28, w - 56, h - 56);
    g.fillStyle = shade(color, 1.35);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) { g.save(); g.translate(48 + i * 40, 48 + j * 40); g.rotate(Math.PI / 4); g.fillRect(-7, -7, 14, 14); g.restore(); }
  });
}

/* ───────── small primitives ───────── */
type V3 = [number, number, number];
function B({ p, s, c, r = 0.8, m = 0, cast = false, e, ei = 1, rot, recv = true }: { p: V3; s: V3; c: string; r?: number; m?: number; cast?: boolean; e?: string; ei?: number; rot?: V3; recv?: boolean }) {
  return (
    <mesh position={p} rotation={rot} castShadow={cast} receiveShadow={recv}>
      <boxGeometry args={s} />
      <meshStandardMaterial color={c} roughness={r} metalness={m} emissive={e ?? "#000"} emissiveIntensity={e ? ei : 0} />
    </mesh>
  );
}
function Cyl({ p, rt, rb, h, c, r = 0.8, seg = 14, cast = false, e, open, rot }: { p: V3; rt: number; rb: number; h: number; c: string; r?: number; seg?: number; cast?: boolean; e?: string; open?: boolean; rot?: V3 }) {
  return (
    <mesh position={p} rotation={rot} castShadow={cast} receiveShadow>
      <cylinderGeometry args={[rt, rb, h, seg, 1, open]} />
      <meshStandardMaterial color={c} roughness={r} emissive={e ?? "#000"} emissiveIntensity={e ? 1.2 : 0} side={open ? THREE.DoubleSide : THREE.FrontSide} />
    </mesh>
  );
}

const BOOK_COLORS = ["#7a2e2e", "#2e4a6b", "#3b5c3a", "#8a6a2a", "#4a3a6b", "#6b3a4a", "#c9bda0", "#2a3b4f", "#8b5a2b", "#5b6f78", "#a0452f", "#d7cfb8"];

/* ───────── furniture ───────── */
function ShelfFrame({ it, wood }: { it: Item; wood: string }) {
  const rows = Math.max(3, Math.floor(it.h / 0.42));
  const gap = it.h / rows;
  return (
    <group position={[it.x, 0, it.z]} rotation={[0, it.ry, 0]}>
      <B p={[0, it.h / 2, -it.d / 2 + 0.015]} s={[it.w, it.h, 0.03]} c={shade(wood, 0.7)} />
      <B p={[it.w / 2 - 0.025, it.h / 2, 0]} s={[0.05, it.h, it.d]} c={wood} />
      <B p={[-it.w / 2 + 0.025, it.h / 2, 0]} s={[0.05, it.h, it.d]} c={wood} />
      <B p={[0, it.h + 0.02, 0.02]} s={[it.w + 0.06, 0.05, it.d + 0.06]} c={shade(wood, 1.1)} />
      {Array.from({ length: rows }, (_, i) => <B key={i} p={[0, i * gap + 0.02, 0]} s={[it.w - 0.04, 0.035, it.d - 0.02]} c={wood} />)}
    </group>
  );
}

function Books({ shelves, density }: { shelves: Item[]; density: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const data = useMemo(() => {
    const out: { m: THREE.Matrix4; c: THREE.Color }[] = [];
    const dummy = new THREE.Object3D();
    for (const it of shelves) {
      const R = rng(hash(`${it.x}|${it.z}`));
      const rows = Math.max(3, Math.floor(it.h / 0.42));
      const gap = it.h / rows;
      for (let row = 0; row < rows; row++) {
        let x = -it.w / 2 + 0.07;
        while (x < it.w / 2 - 0.1) {
          const bw = 0.025 + R() * 0.035;
          if (R() > density) { x += bw + 0.01 + R() * 0.12; continue; }
          const bh = Math.min(gap - 0.06, 0.2 + R() * 0.15);
          const bd = it.d * (0.5 + R() * 0.2);
          const tilt = R() > 0.97 ? (R() - 0.5) * 0.4 : 0;
          const lp = { x: x + bw / 2, z: -it.d / 2 + 0.03 + bd / 2 };
          const w = localToWorld(it.x, it.z, it.ry, lp.x, lp.z);
          dummy.position.set(w.x, row * gap + 0.04 + (bh / 2) * Math.cos(tilt), w.z);
          dummy.rotation.set(0, it.ry, tilt);
          dummy.scale.set(bw, bh, bd);
          dummy.updateMatrix();
          out.push({ m: dummy.matrix.clone(), c: new THREE.Color(BOOK_COLORS[Math.floor(R() * BOOK_COLORS.length)]).multiplyScalar(0.75 + R() * 0.4) });
          x += bw + 0.002;
        }
      }
    }
    return out;
  }, [shelves, density]);
  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    data.forEach((d, i) => { mesh.setMatrixAt(i, d.m); mesh.setColorAt(i, d.c); });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [data]);
  if (!data.length) return null;
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, data.length]} receiveShadow frustumCulled>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial roughness={0.78} />
    </instancedMesh>
  );
}

function Desk({ it }: { it: Item }) {
  const wood = it.c ?? "#7b5a3c";
  const R = rng(hash(`${it.x}:${it.z}`));
  const stuff = useMemo(() => Array.from({ length: 4 }, () => ({ x: (R() - 0.5) * (it.w - 0.7), z: (R() - 0.5) * (it.d - 0.4), k: Math.floor(R() * 3), r: R() * 3, c: BOOK_COLORS[Math.floor(R() * BOOK_COLORS.length)] })), []); // eslint-disable-line react-hooks/exhaustive-deps
  const y = it.h;
  return (
    <group position={[it.x, 0, it.z]} rotation={[0, it.ry, 0]}>
      <B p={[0, y - 0.025, 0]} s={[it.w, 0.05, it.d]} c={wood} cast r={0.55} />
      <B p={[0, y - 0.1, 0]} s={[it.w - 0.2, 0.08, it.d - 0.2]} c={shade(wood, 0.75)} />
      {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b], i) => <B key={i} p={[(a * (it.w - 0.12)) / 2, (y - 0.05) / 2, (b * (it.d - 0.12)) / 2]} s={[0.07, y - 0.05, 0.07]} c={shade(wood, 0.8)} cast />)}
      {stuff.map((s, i) => s.k === 0 ? <B key={i} p={[s.x, y + 0.03, s.z]} s={[0.22, 0.05, 0.3]} c={s.c} rot={[0, s.r, 0]} cast />
        : s.k === 1 ? <group key={i} position={[s.x, y, s.z]} rotation={[0, s.r, 0]}><B p={[0, 0.02, 0]} s={[0.2, 0.03, 0.26]} c="#e9e4d6" /><B p={[0, 0.045, 0]} s={[0.2, 0.02, 0.26]} c={s.c} /></group>
        : <Cyl key={i} p={[s.x, y + 0.05, s.z]} rt={0.04} rb={0.035} h={0.1} c="#d8d2c4" seg={10} />)}
      {it.v === 1 && <Lamp p={[-it.w / 2 + 0.3, y, -it.d / 2 + 0.28]} />}
      {it.v === 1 && it.w > 2.6 && <Lamp p={[it.w / 2 - 0.3, y, -it.d / 2 + 0.28]} />}
    </group>
  );
}

function Lamp({ p, color = "#ffcf8a" }: { p: V3; color?: string }) {
  return (
    <group position={p}>
      <Cyl p={[0, 0.015, 0]} rt={0.09} rb={0.1} h={0.03} c="#2a2f38" seg={16} />
      <Cyl p={[0, 0.2, 0]} rt={0.01} rb={0.01} h={0.4} c="#c2a15a" seg={6} />
      <mesh position={[0, 0.42, 0]} castShadow>
        <coneGeometry args={[0.13, 0.15, 16, 1, true]} />
        <meshStandardMaterial color="#2f6b50" side={THREE.DoubleSide} emissive={color} emissiveIntensity={0.9} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.37, 0]}><sphereGeometry args={[0.035, 8, 8]} /><meshBasicMaterial color={color} /></mesh>
    </group>
  );
}

function Chair({ it }: { it: Item }) {
  const wood = "#6b4a30";
  return (
    <group position={[it.x, 0, it.z]} rotation={[0, it.ry, 0]}>
      <B p={[0, 0.45, 0]} s={[0.46, 0.05, 0.46]} c={wood} cast />
      <B p={[0, 0.48, 0]} s={[0.4, 0.04, 0.4]} c="#3a4a63" r={0.95} />
      <B p={[0, 0.74, -0.215]} s={[0.46, 0.5, 0.045]} c={wood} cast />
      <B p={[0, 0.74, -0.19]} s={[0.38, 0.4, 0.03]} c="#3a4a63" r={0.95} />
      {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b], i) => <B key={i} p={[a * 0.2, 0.22, b * 0.2]} s={[0.04, 0.44, 0.04]} c={shade(wood, 0.8)} />)}
    </group>
  );
}

function Plant({ it }: { it: Item }) {
  const R = rng(hash(`${it.x}${it.z}`) + (it.v ?? 0));
  const leaves = useMemo(() => Array.from({ length: 9 }, () => ({ x: (R() - 0.5) * 0.5, y: 0.35 + R() * it.h * 0.7, z: (R() - 0.5) * 0.5, s: 0.16 + R() * 0.16, g: 0.7 + R() * 0.7 })), []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <group position={[it.x, 0, it.z]}>
      <Cyl p={[0, 0.2, 0]} rt={0.24} rb={0.17} h={0.4} c="#a4553a" cast seg={14} />
      <Cyl p={[0, 0.39, 0]} rt={0.21} rb={0.21} h={0.03} c="#3a2a1d" seg={14} />
      <Cyl p={[0, 0.35 + it.h * 0.25, 0]} rt={0.015} rb={0.025} h={it.h * 0.5} c="#4a6b3a" seg={5} />
      {leaves.map((l, i) => <mesh key={i} position={[l.x, l.y, l.z]} scale={[1, 0.8, 1]} castShadow><icosahedronGeometry args={[l.s, 1]} /><meshStandardMaterial color={shade("#3f7a47", l.g)} roughness={0.8} flatShading /></mesh>)}
    </group>
  );
}

function Tree({ it, animate }: { it: Item; animate: boolean }) {
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => { if (animate && g.current) { g.current.rotation.z = Math.sin(clock.elapsedTime * 0.6 + it.x) * 0.012; g.current.rotation.x = Math.cos(clock.elapsedTime * 0.5 + it.z) * 0.01; } });
  const R = rng(hash(`${it.x}t${it.z}`));
  const blobs = useMemo(() => Array.from({ length: 7 }, (_, i) => ({ x: (R() - 0.5) * 1.6, y: it.h * (0.55 + R() * 0.5), z: (R() - 0.5) * 1.6, s: 0.7 + R() * 0.55 + (i === 0 ? 0.3 : 0), g: 0.65 + R() * 0.6 })), []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <group position={[it.x, 0, it.z]}>
      <Cyl p={[0, 0.02, 0]} rt={1.05} rb={1.15} h={0.06} c="#3e2f22" seg={20} />
      <group ref={g}>
        <Cyl p={[0, it.h * 0.4, 0]} rt={0.1} rb={0.2} h={it.h * 0.8} c="#5a4130" cast seg={8} />
        {blobs.map((b, i) => <mesh key={i} position={[b.x, b.y, b.z]} castShadow><icosahedronGeometry args={[b.s, 1]} /><meshStandardMaterial color={shade("#3c7f4a", b.g)} roughness={0.85} flatShading /></mesh>)}
      </group>
    </group>
  );
}

function Sofa({ it }: { it: Item }) {
  const col = it.c ?? "#3b4a63";
  return (
    <group position={[it.x, 0, it.z]} rotation={[0, it.ry, 0]}>
      <B p={[0, 0.2, 0]} s={[it.w, 0.3, 0.95]} c={shade(col, 0.8)} cast r={0.95} />
      <B p={[0, 0.5, -0.38]} s={[it.w, 0.55, 0.22]} c={col} cast r={0.95} />
      <B p={[it.w / 2 - 0.1, 0.38, 0]} s={[0.2, 0.3, 0.95]} c={col} cast r={0.95} />
      <B p={[-it.w / 2 + 0.1, 0.38, 0]} s={[0.2, 0.3, 0.95]} c={col} cast r={0.95} />
      {Array.from({ length: Math.max(1, Math.round(it.w / 1.1)) }, (_, i) => { const n = Math.max(1, Math.round(it.w / 1.1)); return <B key={i} p={[(i - (n - 1) / 2) * (it.w / n), 0.42, 0.05]} s={[it.w / n - 0.34, 0.14, 0.7]} c={shade(col, 1.15)} r={1} />; })}
      {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b], i) => <B key={i} p={[a * (it.w / 2 - 0.08), 0.03, b * 0.4]} s={[0.06, 0.06, 0.06]} c="#2a2018" />)}
    </group>
  );
}

function Bed({ it }: { it: Item }) {
  return (
    <group position={[it.x, 0, it.z]} rotation={[0, it.ry, 0]}>
      <B p={[0, 0.2, 0]} s={[it.w, 0.25, it.d]} c="#5a3d2a" cast />
      <B p={[0, 0.42, 0.05]} s={[it.w - 0.1, 0.22, it.d - 0.15]} c="#e6e0d2" r={1} cast />
      <B p={[0, 0.56, 0.5]} s={[it.w - 0.08, 0.05, it.d * 0.6]} c="#4a5d7a" r={1} />
      <B p={[-0.5, 0.58, -it.d / 2 + 0.4]} s={[0.7, 0.14, 0.4]} c="#f1ece0" r={1} />
      <B p={[0.5, 0.58, -it.d / 2 + 0.4]} s={[0.7, 0.14, 0.4]} c="#f1ece0" r={1} />
      <B p={[0, 0.7, -it.d / 2 - 0.02]} s={[it.w + 0.1, 1.0, 0.1]} c="#4a3322" cast />
    </group>
  );
}

function Fireplace({ it, animate, boost }: { it: Item; animate: boolean; boost: number }) {
  const fire = useRef<THREE.Group>(null);
  const light = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const f = animate ? 0.75 + Math.sin(t * 9) * 0.12 + Math.sin(t * 23) * 0.08 + Math.sin(t * 3.1) * 0.05 : 0.8;
    if (fire.current) fire.current.scale.set(1, f, 1);
    if (light.current) light.current.intensity = 5.5 * f * boost;
  });
  return (
    <group position={[it.x, 0, it.z]} rotation={[0, it.ry, 0]}>
      <B p={[0, it.h / 2, 0]} s={[it.w, it.h, it.d]} c="#6b6258" r={0.95} cast />
      <B p={[0, 0.5, 0.2]} s={[it.w * 0.55, 0.85, it.d]} c="#120c0a" r={1} />
      <B p={[0, it.h + 0.04, 0.05]} s={[it.w + 0.3, 0.1, it.d + 0.2]} c="#4a3a2c" />
      <group ref={fire} position={[0, 0.2, 0.42]}>
        {[[-0.25, 0.3, 0.28], [0, 0.4, 0.4], [0.25, 0.28, 0.3]].map(([x, y, s], i) => <mesh key={i} position={[x, y / 2, 0]}><coneGeometry args={[s * 0.45, y, 6]} /><meshBasicMaterial color={i === 1 ? "#ffd070" : "#ff8a3a"} transparent opacity={0.92} /></mesh>)}
      </group>
      <B p={[0, 0.13, 0.4]} s={[it.w * 0.45, 0.08, 0.2]} c="#3a2a1d" />
      <pointLight ref={light} position={[0, 0.7, 1.2]} color="#ff9a4a" intensity={5} distance={9} decay={1.6} />
    </group>
  );
}

function Pond({ it, animate }: { it: Item; animate: boolean }) {
  const water = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => { if (animate && water.current) (water.current.material as THREE.MeshStandardMaterial).opacity = 0.78 + Math.sin(clock.elapsedTime * 0.8) * 0.04; });
  const stones = useMemo(() => Array.from({ length: 22 }, (_, i) => { const a = (i / 22) * Math.PI * 2; return { x: Math.cos(a) * (it.w / 2 + 0.05), z: Math.sin(a) * (it.d / 2 + 0.05), s: 0.2 + ((i * 7) % 5) * 0.04 }; }), [it]);
  return (
    <group position={[it.x, 0, it.z]}>
      <mesh position={[0, 0.02, 0]} scale={[it.w / 2, 1, it.d / 2]}><cylinderGeometry args={[1, 1, 0.04, 36]} /><meshStandardMaterial color="#1b2a2f" roughness={1} /></mesh>
      <mesh ref={water} position={[0, 0.13, 0]} scale={[it.w / 2, 1, it.d / 2]} receiveShadow><cylinderGeometry args={[1, 1, 0.02, 36]} /><meshStandardMaterial color="#3d7f93" transparent opacity={0.8} roughness={0.08} metalness={0.35} /></mesh>
      {stones.map((s, i) => <mesh key={i} position={[s.x, 0.12, s.z]} scale={[1, 0.7, 1]} castShadow><dodecahedronGeometry args={[s.s, 0]} /><meshStandardMaterial color="#7b7f77" roughness={1} flatShading /></mesh>)}
      {[[-1, 0.4], [1.2, -0.6], [0.2, 1.0]].map(([x, z], i) => <Cyl key={i} p={[x, 0.15, z]} rt={0.28} rb={0.28} h={0.012} c="#4c8a52" seg={14} />)}
    </group>
  );
}

function WindowPane({ it, tex, rain, day, animate }: { it: Item; tex: THREE.Texture; rain?: THREE.Texture; day: number; animate: boolean }) {
  const frame = "#2c2118";
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  useFrame((_, dt) => { if (rain && animate) rain.offset.y -= dt * 0.9; });
  useEffect(() => { mat.current?.color.setScalar(0.18 + day * 0.82); }, [day]);
  const w = it.w, h = it.h, y = (it.y ?? 1) + h / 2;
  const arch = it.v === 1 || it.v === 2;
  return (
    <group position={[it.x, 0, it.z]} rotation={[0, it.ry, 0]}>
      <mesh position={[0, y, 0.012]}><planeGeometry args={[w, h]} /><meshBasicMaterial ref={mat} map={tex} toneMapped={false} /></mesh>
      {rain && <mesh position={[0, y, 0.02]}><planeGeometry args={[w, h]} /><meshBasicMaterial map={rain} transparent toneMapped={false} depthWrite={false} /></mesh>}
      <B p={[0, y + h / 2 + 0.05, 0.06]} s={[w + 0.3, 0.12, 0.14]} c={frame} />
      <B p={[0, y - h / 2 - 0.05, 0.1]} s={[w + 0.4, 0.09, 0.26]} c="#8a7560" />
      <B p={[-w / 2 - 0.05, y, 0.06]} s={[0.1, h, 0.14]} c={frame} />
      <B p={[w / 2 + 0.05, y, 0.06]} s={[0.1, h, 0.14]} c={frame} />
      <B p={[0, y, 0.05]} s={[0.05, h, 0.06]} c={frame} />
      <B p={[0, y + h * 0.15, 0.05]} s={[w, 0.05, 0.06]} c={frame} />
      {arch && <mesh position={[0, y + h / 2, 0.06]} scale={[w / 2, 0.5, 1]}><torusGeometry args={[1, 0.05, 6, 20, Math.PI]} /><meshStandardMaterial color={frame} roughness={0.8} /></mesh>}
    </group>
  );
}

function Rug({ it }: { it: Item }) {
  const tex = useMemo(() => rugTexture(it.c ?? "#6b2d3a"), [it.c]);
  useEffect(() => () => tex.dispose(), [tex]);
  return <mesh position={[it.x, 0.012, it.z]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[it.w, it.d]} /><meshStandardMaterial map={tex} roughness={1} /></mesh>;
}

function Board({ it }: { it: Item }) {
  return (
    <group position={[it.x, 0, it.z]} rotation={[0, it.ry, 0]}>
      <B p={[0, (it.y ?? 1) + it.h / 2, 0]} s={[it.w + 0.12, it.h + 0.12, 0.08]} c="#9aa3ad" m={0.6} r={0.4} />
      <B p={[0, (it.y ?? 1) + it.h / 2, 0.045]} s={[it.w, it.h, 0.02]} c="#eef2f5" r={0.35} />
      {[0.25, 0, -0.25].map((o, i) => <B key={i} p={[-it.w * 0.15 + o * 0.2, (it.y ?? 1) + it.h / 2 + o * 1.2, 0.06]} s={[it.w * (0.5 - i * 0.1), 0.012, 0.004]} c={["#2b5aa8", "#a83a3a", "#2b8a5a"][i]} />)}
      <B p={[0, (it.y ?? 1) - 0.08, 0.1]} s={[it.w * 0.8, 0.03, 0.08]} c="#9aa3ad" m={0.6} />
    </group>
  );
}

function Pillar({ it }: { it: Item }) {
  return (
    <group position={[it.x, 0, it.z]}>
      <B p={[0, 0.2, 0]} s={[1.1, 0.4, 1.1]} c="#8a7a68" r={0.9} cast />
      <Cyl p={[0, it.h / 2, 0]} rt={0.36} rb={0.4} h={it.h} c="#a39382" cast r={0.9} seg={20} />
      <B p={[0, it.h - 0.15, 0]} s={[1.1, 0.3, 1.1]} c="#8a7a68" r={0.9} />
    </group>
  );
}

function Ladder({ it }: { it: Item }) {
  return (
    <group position={[it.x, 0, it.z]} rotation={[-0.14, 0, 0]}>
      <B p={[-0.3, it.h / 2, 0]} s={[0.05, it.h, 0.05]} c="#5a3d2a" cast />
      <B p={[0.3, it.h / 2, 0]} s={[0.05, it.h, 0.05]} c="#5a3d2a" cast />
      {Array.from({ length: 11 }, (_, i) => <B key={i} p={[0, 0.3 + i * 0.37, 0]} s={[0.6, 0.04, 0.07]} c="#6b4a30" />)}
    </group>
  );
}

function LampStand({ it }: { it: Item }) {
  return (
    <group position={[it.x, 0, it.z]}>
      <Cyl p={[0, 0.03, 0]} rt={0.18} rb={0.2} h={0.06} c="#2a2f38" seg={16} />
      <Cyl p={[0, it.h / 2, 0]} rt={0.015} rb={0.015} h={it.h} c="#a8864a" seg={6} />
      <mesh position={[0, it.h, 0]}><cylinderGeometry args={[0.16, 0.24, 0.28, 18, 1, true]} /><meshStandardMaterial color="#f1dcb0" emissive="#ffcf8a" emissiveIntensity={1.1} side={THREE.DoubleSide} roughness={0.8} /></mesh>
    </group>
  );
}

/* ───────── atmosphere ───────── */
function Particles({ layout, count, kind, animate }: { layout: Layout; count: number; kind: "dust" | "fireflies"; animate: boolean }) {
  const ref = useRef<THREE.Points>(null);
  const { pos, seeds } = useMemo(() => {
    const R = rng(kind === "dust" ? 11 : 12);
    const pos = new Float32Array(count * 3), seeds = new Float32Array(count);
    for (let i = 0; i < count; i++) { pos[i * 3] = (R() * 2 - 1) * (layout.hx - 1); pos[i * 3 + 1] = 0.3 + R() * (kind === "dust" ? layout.height - 1 : 2.6); pos[i * 3 + 2] = (R() * 2 - 1) * (layout.hz - 1); seeds[i] = R() * 100; }
    return { pos, seeds };
  }, [layout, count, kind]);
  useFrame(({ clock }) => {
    if (!animate || !ref.current) return;
    const a = ref.current.geometry.attributes.position as THREE.BufferAttribute;
    const t = clock.elapsedTime;
    for (let i = 0; i < count; i++) {
      const s = seeds[i];
      if (kind === "dust") { a.setY(i, ((pos[i * 3 + 1] + t * 0.03 + s) % (layout.height - 1)) + 0.2); a.setX(i, pos[i * 3] + Math.sin(t * 0.2 + s) * 0.3); }
      else { a.setX(i, pos[i * 3] + Math.sin(t * 0.5 + s) * 0.9); a.setY(i, pos[i * 3 + 1] + Math.sin(t * 0.8 + s * 2) * 0.35); a.setZ(i, pos[i * 3 + 2] + Math.cos(t * 0.4 + s) * 0.9); }
    }
    a.needsUpdate = true;
  });
  return (
    <points ref={ref} frustumCulled={false}>
      <bufferGeometry><bufferAttribute attach="attributes-position" args={[pos, 3]} /></bufferGeometry>
      <pointsMaterial size={kind === "dust" ? 0.035 : 0.09} color={kind === "dust" ? "#ffe6c2" : "#e8ff9a"} transparent opacity={kind === "dust" ? 0.35 : 0.9} depthWrite={false} blending={kind === "dust" ? THREE.NormalBlending : THREE.AdditiveBlending} sizeAttenuation />
    </points>
  );
}

/* ───────── environment root ───────── */
export function Environment3D({ layout, settings }: { layout: Layout; settings: EnvSettings }) {
  const { theme, hx, hz, height, items } = layout;
  const hour = theme.lockTime ? theme.baseDaytime : settings.hour;
  const day = dayFactor(hour);
  const T = settings.tier;
  const light = settings.light;

  const tex = useMemo(() => {
    const variants = new Map<number, THREE.Texture>();
    for (const it of items) if (it.t === "window" && !variants.has(it.v ?? 0)) variants.set(it.v ?? 0, outsideTexture(theme, it.v ?? 0));
    return { floor: floorTexture(theme, hx * 2, hz * 2), wall: wallTexture(theme.wall), windows: variants, rain: theme.weather === "rain" ? rainTexture() : undefined };
  }, [theme, items, hx, hz]);
  useEffect(() => () => { tex.floor.dispose(); tex.wall.dispose(); tex.rain?.dispose(); tex.windows.forEach((t) => t.dispose()); }, [tex]);

  const shelves = useMemo(() => items.filter((i) => i.t === "shelf"), [items]);
  const lamps = useMemo(() => {
    const out: THREE.Vector3[] = [];
    for (const it of items) {
      if (it.t === "desk" && it.v === 1) { const a = localToWorld(it.x, it.z, it.ry, -it.w / 2 + 0.3, -it.d / 2 + 0.28); out.push(new THREE.Vector3(a.x, it.h + 0.38, a.z)); }
      if (it.t === "lampstand") out.push(new THREE.Vector3(it.x, it.h, it.z));
    }
    const budget = T === "low" ? 2 : T === "medium" ? 4 : 7;
    const stride = Math.max(1, Math.ceil(out.length / budget));
    return out.filter((_, i) => i % stride === 0).slice(0, budget);
  }, [items, T]);

  const winCenter = useMemo(() => {
    const w = items.filter((i) => i.t === "window");
    if (!w.length) return new THREE.Vector3(0, 0, -1);
    const c = new THREE.Vector3();
    w.forEach((i) => c.add(new THREE.Vector3(i.x, 0, i.z)));
    return c.divideScalar(w.length).normalize();
  }, [items]);

  const sunDir = useMemo(() => new THREE.Vector3(winCenter.x * 0.9, 1, winCenter.z * 0.9), [winCenter]);
  const bg = useMemo(() => new THREE.Color(theme.skyBottom).lerp(new THREE.Color("#070b16"), 1 - day), [theme, day]);
  const sunC = useMemo(() => new THREE.Color(theme.sun).lerp(new THREE.Color("#7f93cf"), 1 - day), [theme, day]);
  const lampBoost = (1 + (1 - day) * 1.3) * light;
  const wall = theme.wall;
  const trim = theme.trim;
  const wood = shade(theme.trim, 1.5);
  const shadowSize = T === "high" ? 2048 : 1024;
  const R = Math.max(hx, hz) + 2;
  const animate = settings.animate;
  const dust = Math.round((T === "low" ? 0 : T === "medium" ? 90 : 220) * settings.effects);
  const flies = Math.round((T === "low" ? 0 : T === "medium" ? 24 : 50) * settings.effects);
  const fireBoost = (0.8 + (1 - day) * 0.5) * light;

  return (
    <>
      <color attach="background" args={[bg.getStyle()]} />
      <fogExp2 attach="fog" args={[theme.fog, theme.fogDensity * (0.6 + (1 - day) * 0.5)]} />
      <hemisphereLight args={[theme.ambient, "#2b2218", (0.35 + 0.55 * day) * light]} />
      <ambientLight intensity={(0.12 + 0.2 * day) * light} color={theme.ambient} />
      <directionalLight color={sunC} intensity={(0.15 + 1.35 * day) * light} position={[sunDir.x * 12, height + 10, sunDir.z * 12]} castShadow={T !== "low"}
        shadow-mapSize={[shadowSize, shadowSize]} shadow-camera-left={-R} shadow-camera-right={R} shadow-camera-top={R} shadow-camera-bottom={-R} shadow-camera-near={1} shadow-camera-far={height + 40} shadow-bias={-0.0004} shadow-normalBias={0.04} />
      {lamps.map((p, i) => <pointLight key={i} position={p} color={theme.lamp} intensity={(T === "low" ? 6 : 9) * lampBoost} distance={T === "low" ? 9 : 12} decay={1.7} />)}

      {/* shell */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[hx * 2, hz * 2]} /><meshStandardMaterial map={tex.floor} roughness={theme.floor === "stone" ? 0.7 : 0.55} /></mesh>
      {[
        { p: [0, height / 2, -hz - 0.1] as V3, s: [hx * 2 + 0.4, height, 0.2] as V3 },
        { p: [0, height / 2, hz + 0.1] as V3, s: [hx * 2 + 0.4, height, 0.2] as V3 },
        { p: [-hx - 0.1, height / 2, 0] as V3, s: [0.2, height, hz * 2] as V3 },
        { p: [hx + 0.1, height / 2, 0] as V3, s: [0.2, height, hz * 2] as V3 },
      ].map((w, i) => <mesh key={i} position={w.p} receiveShadow><boxGeometry args={w.s} /><meshStandardMaterial map={tex.wall} roughness={0.95} /></mesh>)}
      {/* skirting & crown */}
      {[[0, -hz + 0.04, 2 * hx, 0.08, 0], [0, hz - 0.04, 2 * hx, 0.08, 0], [-hx + 0.04, 0, 0.08, 2 * hz, 1], [hx - 0.04, 0, 0.08, 2 * hz, 1]].map(([x, z, w, d], i) => (
        <group key={i}><B p={[x, 0.11, z]} s={[w, 0.22, d]} c={trim} /><B p={[x, height - 0.09, z]} s={[w, 0.18, d]} c={trim} /></group>
      ))}

      {/* ceiling */}
      {theme.ceiling === "vault" ? (
        <>
          <mesh position={[0, height - 2.7, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1, 1, 0.18]}><cylinderGeometry args={[hx, hx, hz * 2, 40, 1, true, -Math.PI / 2 + Math.PI, Math.PI]} /><meshStandardMaterial color="#c9b79a" side={THREE.BackSide} roughness={1} /></mesh>
          {Array.from({ length: 7 }, (_, i) => <mesh key={i} position={[0, height - 2.7, -hz + 2 + i * ((hz * 2 - 4) / 6)]} scale={[hx, 2.7, 1]}><torusGeometry args={[1, 0.02, 6, 36, Math.PI]} /><meshStandardMaterial color={trim} roughness={0.8} /></mesh>)}
          <mesh position={[0, height - 2.7, 0]}><boxGeometry args={[hx * 2, 0.01, hz * 2]} /><meshBasicMaterial visible={false} /></mesh>
          {[-hx + 0.2, hx - 0.2].map((x) => <B key={x} p={[x, height - 2.7, 0]} s={[0.4, 0.3, hz * 2]} c={trim} />)}
        </>
      ) : theme.ceiling === "glass" ? (
        <>
          <mesh position={[0, height, 0]} rotation={[Math.PI / 2, 0, 0]}><planeGeometry args={[hx * 2, hz * 2]} /><meshStandardMaterial color="#cfe9f5" transparent opacity={0.1} side={THREE.DoubleSide} roughness={0.05} metalness={0.2} depthWrite={false} /></mesh>
          {Array.from({ length: 9 }, (_, i) => <B key={`a${i}`} p={[-hx + (i + 0.5) * ((hx * 2) / 9), height - 0.04, 0]} s={[0.12, 0.1, hz * 2]} c="#2f4a3c" />)}
          {Array.from({ length: 6 }, (_, i) => <B key={`b${i}`} p={[0, height - 0.04, -hz + (i + 0.5) * ((hz * 2) / 6)]} s={[hx * 2, 0.1, 0.12]} c="#2f4a3c" />)}
        </>
      ) : (
        <>
          <mesh position={[0, height, 0]} rotation={[Math.PI / 2, 0, 0]}><planeGeometry args={[hx * 2, hz * 2]} /><meshStandardMaterial color={shade(wall, 1.15)} side={THREE.DoubleSide} roughness={1} /></mesh>
          {theme.ceiling === "beams" && Array.from({ length: Math.floor(hz * 2 / 3) }, (_, i) => <B key={i} p={[0, height - 0.18, -hz + 1.5 + i * 3]} s={[hx * 2, 0.34, 0.3]} c={wood} />)}
          {theme.ceiling === "flat" && Array.from({ length: Math.max(2, Math.floor(hx / 3)) }, (_, i) => <B key={i} p={[-hx / 2 + i * (hx / Math.max(1, Math.floor(hx / 3) - 0.5)), height - 0.04, 0]} s={[0.9, 0.05, hz * 0.6]} c="#f2eadb" e={theme.lamp} ei={0.35} recv={false} />)}
        </>
      )}

      {/* windows */}
      {items.filter((i) => i.t === "window").map((it, i) => <WindowPane key={i} it={it} tex={tex.windows.get(it.v ?? 0)!} rain={tex.rain} day={day} animate={animate} />)}

      {/* furniture & decor */}
      {shelves.map((it, i) => <ShelfFrame key={i} it={it} wood={wood} />)}
      <Books shelves={shelves} density={T === "low" ? 0.5 : T === "medium" ? 0.7 : 0.88} />
      {items.map((it, i) => {
        switch (it.t) {
          case "desk": return <Desk key={i} it={it} />;
          case "bench": return <Chair key={i} it={it} />;
          case "plant": return <Plant key={i} it={it} />;
          case "tree": return <Tree key={i} it={it} animate={animate} />;
          case "sofa": return <Sofa key={i} it={it} />;
          case "bed": return <Bed key={i} it={it} />;
          case "fireplace": return <Fireplace key={i} it={it} animate={animate} boost={fireBoost} />;
          case "pond": return <Pond key={i} it={it} animate={animate} />;
          case "rug": return <Rug key={i} it={it} />;
          case "board": return <Board key={i} it={it} />;
          case "pillar": return <Pillar key={i} it={it} />;
          case "ladder": return <Ladder key={i} it={it} />;
          case "lampstand": return <LampStand key={i} it={it} />;
          default: return null;
        }
      })}

      {dust > 0 && theme.weather !== "fireflies" && <Particles layout={layout} count={dust} kind="dust" animate={animate} />}
      {flies > 0 && theme.weather === "fireflies" && <Particles layout={layout} count={flies} kind="fireflies" animate={animate} />}
    </>
  );
}
