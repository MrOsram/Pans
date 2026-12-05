"use client";
import { PerformanceMonitor } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import * as THREE from "three";
import type { AvatarConfig } from "@/lib/shared/catalog";
import { RUN_SPEED, SIT_REACH, WALK_SPEED, resolveMove, type Layout } from "@/lib/shared/world";
import { AvatarFigure, type Pose } from "./avatar3d";
import { Environment3D, type EnvSettings } from "./environment";

export type Anim = Pose["anim"];
export interface RP {
  userId: string; name: string; avatar: AvatarConfig; role: string; online: boolean;
  x: number; z: number; ry: number; // network target
  dx: number; dz: number; dry: number; // displayed (interpolated)
  anim: Anim; seatId: string | null;
  pose: MutableRefObject<Pose>;
}
export interface WorldRef {
  me: string;
  layout: Layout;
  players: Map<string, RP>;
  seats: Record<string, string>;
  input: { x: number; y: number; run: boolean };
  cam: { yaw: number; pitch: number; dist: number };
  local: { x: number; z: number; ry: number; anim: Anim; state: "free" | "sitting" | "standing"; seatId: string | null; tx: number; tz: number; tryaw: number };
  blocked: Set<string>;
  pose: MutableRefObject<Pose>;
  sens: number;
  invertY: boolean;
  nearSeat: string | null;
  onNearSeat: (id: string | null) => void;
  sendMove: (x: number, z: number, ry: number, anim: Anim) => void;
}

const angleLerp = (a: number, b: number, t: number) => {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};

function LocalPlayer({ w, avatar }: { w: WorldRef; avatar: AvatarConfig }) {
  const g = useRef<THREE.Group>(null);
  const sent = useRef({ x: 1e9, z: 1e9, ry: 0, anim: "idle" as Anim, t: 0 });
  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05);
    const L = w.local;
    const lay = w.layout;
    const yaw = w.cam.yaw;
    if (L.state === "free") {
      const { x: ix, y: iy } = w.input;
      const mag = Math.min(1, Math.hypot(ix, iy));
      if (mag > 0.08) {
        const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
        const rx = -fz, rz = fx;
        let dx = fx * iy + rx * ix, dz = fz * iy + rz * ix;
        const len = Math.hypot(dx, dz) || 1;
        dx /= len; dz /= len;
        const sp = (w.input.run ? RUN_SPEED : WALK_SPEED) * (w.input.run ? 1 : Math.max(0.5, mag));
        const r = resolveMove(lay, L.x, L.z, L.x + dx * sp * dt, L.z + dz * sp * dt);
        const moved = Math.hypot(r.x - L.x, r.z - L.z) > 1e-4;
        L.x = r.x; L.z = r.z;
        L.ry = angleLerp(L.ry, Math.atan2(dx, dz), 1 - Math.exp(-14 * dt));
        L.anim = moved ? (w.input.run ? "run" : "walk") : "idle";
      } else L.anim = "idle";
    } else {
      const dx = L.tx - L.x, dz = L.tz - L.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.04) {
        const step = Math.min(d, 2.1 * dt);
        L.x += (dx / d) * step; L.z += (dz / d) * step;
        L.ry = angleLerp(L.ry, Math.atan2(dx, dz), 1 - Math.exp(-12 * dt));
        L.anim = "walk";
      } else if (L.state === "sitting") {
        L.x = L.tx; L.z = L.tz;
        L.ry = angleLerp(L.ry, L.tryaw, 1 - Math.exp(-10 * dt));
        L.anim = "sit";
      } else { L.state = "free"; L.anim = "idle"; }
    }
    w.pose.current.anim = L.anim;
    if (g.current) { g.current.position.set(L.x, 0, L.z); g.current.rotation.y = L.ry; }

    // seat interaction candidate
    let best: string | null = null, bd = SIT_REACH;
    if (L.state === "free") for (const s of lay.seats) {
      if (w.seats[s.id]) continue;
      const d = Math.hypot(s.x - L.x, s.z - L.z);
      if (d < bd) { bd = d; best = s.id; }
    }
    if (best !== w.nearSeat) { w.nearSeat = best; w.onNearSeat(best); }

    // network
    if (L.state === "free") {
      const s = sent.current;
      const now = performance.now();
      const changed = Math.hypot(L.x - s.x, L.z - s.z) > 0.03 || Math.abs(L.ry - s.ry) > 0.12 || L.anim !== s.anim;
      if (changed && now - s.t > 100) { s.x = L.x; s.z = L.z; s.ry = L.ry; s.anim = L.anim; s.t = now; w.sendMove(L.x, L.z, L.ry, L.anim); }
    }
  });
  return <group ref={g}><AvatarFigure config={avatar} pose={w.pose} /></group>;
}

function NameTag({ name, rp }: { name: string; rp: RP }) {
  const ref = useRef<THREE.Sprite>(null);
  const tex = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 256; c.height = 64;
    const g = c.getContext("2d")!;
    g.font = "600 28px Vazirmatn Variable, sans-serif";
    const w = Math.min(244, g.measureText(name).width + 28);
    g.fillStyle = "rgba(0,0,0,0.6)";
    g.beginPath(); g.roundRect((256 - w) / 2, 8, w, 48, 24); g.fill();
    g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
    g.direction = "rtl";
    g.fillText(name.slice(0, 18), 128, 33);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [name]);
  useEffect(() => () => tex.dispose(), [tex]);
  useFrame(() => { if (ref.current) (ref.current.material as THREE.SpriteMaterial).opacity = rp.online ? 1 : 0.45; });
  return <sprite ref={ref} position={[0, 2.05, 0]} scale={[1.2, 0.3, 1]}><spriteMaterial map={tex} transparent depthWrite={false} toneMapped={false} /></sprite>;
}

function RemotePlayer({ rp, w }: { rp: RP; w: WorldRef }) {
  const g = useRef<THREE.Group>(null);
  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05);
    const k = 1 - Math.exp(-9 * dt);
    const px = rp.dx, pz = rp.dz;
    rp.dx += (rp.x - rp.dx) * k;
    rp.dz += (rp.z - rp.dz) * k;
    const step = Math.hypot(rp.dx - px, rp.dz - pz) / Math.max(dt, 1e-3);
    const dist = Math.hypot(rp.x - rp.dx, rp.z - rp.dz);
    if (step > 0.25 && dist > 0.03) rp.dry = angleLerp(rp.dry, Math.atan2(rp.dx - px, rp.dz - pz), 1 - Math.exp(-12 * dt));
    else if (!(rp.seatId && dist > 0.1)) rp.dry = angleLerp(rp.dry, rp.ry, 1 - Math.exp(-8 * dt));
    let anim: Anim = "idle";
    if (rp.seatId) anim = dist > 0.1 ? "walk" : "sit";
    else if (dist > 0.04 && step > 0.3) anim = step > 4 ? "run" : "walk";
    rp.pose.current.anim = anim;
    if (g.current) {
      g.current.position.set(rp.dx, 0, rp.dz);
      g.current.rotation.y = rp.dry;
      g.current.visible = !w.blocked.has(rp.userId);
    }
  });
  return (
    <group ref={g} position={[rp.dx, 0, rp.dz]}>
      <AvatarFigure config={rp.avatar} pose={rp.pose} />
      <NameTag name={rp.name} rp={rp} />
    </group>
  );
}

function SeatMarkers({ w }: { w: WorldRef }) {
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  useFrame(({ clock }) => {
    const L = w.local;
    w.layout.seats.forEach((s, i) => {
      const m = refs.current[i];
      if (!m) return;
      const d = Math.hypot(s.x - L.x, s.z - L.z);
      const show = !w.seats[s.id] && L.state === "free" && d < 5;
      m.visible = show;
      if (show) {
        const near = s.id === w.nearSeat;
        const mat = m.material as THREE.MeshBasicMaterial;
        mat.opacity = near ? 0.85 : 0.28;
        mat.color.set(near ? "#DFC184" : "#7CC7EE");
        const sc = 1 + (near ? Math.sin(clock.elapsedTime * 5) * 0.07 : 0);
        m.scale.set(sc, sc, sc);
      }
    });
  });
  return (
    <>
      {w.layout.seats.map((s, i) => (
        <mesh key={s.id} ref={(m) => { refs.current[i] = m; }} position={[s.x, 0.03, s.z]} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
          <ringGeometry args={[0.34, 0.4, 32]} />
          <meshBasicMaterial transparent opacity={0.3} depthWrite={false} toneMapped={false} />
        </mesh>
      ))}
    </>
  );
}

function CameraRig({ w }: { w: WorldRef }) {
  const { camera } = useThree();
  const tgt = useRef(new THREE.Vector3());
  const first = useRef(true);
  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05);
    const L = w.local, lay = w.layout, c = w.cam;
    const seated = L.state === "sitting" && L.anim === "sit";
    const ty = seated ? 1.05 : 1.35;
    const desired = new THREE.Vector3(
      L.x + Math.sin(c.yaw) * Math.cos(c.pitch) * c.dist,
      ty + Math.sin(c.pitch) * c.dist,
      L.z + Math.cos(c.yaw) * Math.cos(c.pitch) * c.dist,
    );
    desired.x = Math.max(-lay.hx + 0.35, Math.min(lay.hx - 0.35, desired.x));
    desired.z = Math.max(-lay.hz + 0.35, Math.min(lay.hz - 0.35, desired.z));
    desired.y = Math.max(0.5, Math.min(lay.height - 0.4, desired.y));
    const k = first.current ? 1 : 1 - Math.exp(-9 * dt);
    first.current = false;
    camera.position.lerp(desired, k);
    tgt.current.lerp(new THREE.Vector3(L.x, ty, L.z), first.current ? 1 : 1 - Math.exp(-12 * dt));
    camera.lookAt(tgt.current);
  });
  return null;
}

type Tier = EnvSettings["tier"];
export function RoomCanvas({ w, avatar, settings, playerIds, visible, onTier, forcedTier }: {
  w: WorldRef; avatar: AvatarConfig; settings: Omit<EnvSettings, "tier">; playerIds: string[]; visible: boolean;
  onTier: (t: Tier) => void; forcedTier: Tier | null;
}) {
  const mobile = typeof navigator !== "undefined" && navigator.maxTouchPoints > 0 && window.innerWidth < 900;
  const [autoTier, setAutoTier] = useState<Tier>(mobile ? "medium" : "high");
  const [dpr, setDpr] = useState(mobile ? 1.1 : 1.5);
  const tier = forcedTier ?? autoTier;
  const auto = !forcedTier;
  const env = useMemo<EnvSettings>(() => ({ ...settings, tier }), [settings, tier]);
  useEffect(() => { onTier(tier); }, [tier, onTier]);
  const levels: Tier[] = ["low", "medium", "high"];
  const players = playerIds.map((id) => w.players.get(id)).filter((p): p is RP => !!p && p.userId !== w.me);
  return (
    <Canvas
      frameloop={visible ? "always" : "never"}
      shadows={tier === "low" ? false : true}
      dpr={dpr}
      camera={{ fov: 58, near: 0.1, far: 80, position: [w.local.x, 3, w.local.z + 5] }}
      gl={{ antialias: tier !== "low", powerPreference: "high-performance" }}
      onCreated={({ gl }) => { gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.05; }}
    >
      <PerformanceMonitor
        flipflops={4}
        onDecline={() => { if (!auto) return; setDpr((d) => Math.max(0.75, d - 0.25)); setAutoTier((t) => levels[Math.max(0, levels.indexOf(t) - 1)]); }}
        onIncline={() => { if (!auto) return; setDpr((d) => Math.min(1.75, d + 0.25)); }}
        onFallback={() => { if (auto) { setAutoTier("low"); setDpr(0.85); } }}
      />
      <Environment3D layout={w.layout} settings={env} />
      <SeatMarkers w={w} />
      <LocalPlayer w={w} avatar={avatar} />
      {players.map((p) => <RemotePlayer key={p.userId} rp={p} w={w} />)}
      <CameraRig w={w} />
    </Canvas>
  );
}
