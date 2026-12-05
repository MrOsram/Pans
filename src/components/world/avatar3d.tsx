"use client";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef, type MutableRefObject } from "react";
import type { Group } from "three";
import type { AvatarConfig } from "@/lib/shared/catalog";

export interface Pose {
  anim: "idle" | "walk" | "run" | "sit";
  wave: number; // seconds of waving remaining
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const damp = (cur: number, target: number, k: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-k * dt));

/**
 * Procedural articulated humanoid. Animations (idle / walking / running /
 * sitting / standing transition / waving) are driven from a mutable `pose`
 * so remote and local players animate without React re-renders.
 */
export function AvatarFigure({ config, pose, scale = 1 }: { config: AvatarConfig; pose: MutableRefObject<Pose>; scale?: number }) {
  const hips = useRef<Group>(null);
  const torso = useRef<Group>(null);
  const head = useRef<Group>(null);
  const aL = useRef<Group>(null), aR = useRef<Group>(null), eL = useRef<Group>(null), eR = useRef<Group>(null);
  const lL = useRef<Group>(null), lR = useRef<Group>(null), kL = useRef<Group>(null), kR = useRef<Group>(null);
  const st = useRef({ phase: Math.random() * 6, sit: 0, walk: 0, run: 0, t: Math.random() * 10 });

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05);
    const s = st.current;
    const p = pose.current;
    s.t += dt;
    s.sit = damp(s.sit, p.anim === "sit" ? 1 : 0, 7, dt);
    const moving = p.anim === "walk" || p.anim === "run";
    s.walk = damp(s.walk, moving ? 1 : 0, 10, dt);
    s.run = damp(s.run, p.anim === "run" ? 1 : 0, 8, dt);
    s.phase += dt * (6.2 + s.run * 4.2) * s.walk;
    const sw = Math.sin(s.phase);
    const amp = (0.55 + s.run * 0.35) * s.walk;
    const sit = s.sit;
    const stand = 1 - sit;
    const breathe = Math.sin(s.t * 1.7);
    if (p.wave > 0) p.wave = Math.max(0, p.wave - dt);
    const wave = p.wave > 0 ? Math.min(1, p.wave * 4) : 0;

    if (hips.current) {
      hips.current.position.y = 0.92 - 0.43 * sit + Math.abs(Math.cos(s.phase)) * 0.035 * s.walk;
      hips.current.rotation.y = sw * 0.08 * s.walk;
    }
    if (torso.current) {
      torso.current.rotation.x = 0.08 * sit + s.run * 0.12 * s.walk + breathe * 0.006;
      torso.current.scale.y = 1 + breathe * 0.012 * stand;
    }
    if (head.current) {
      head.current.rotation.x = -0.05 * sit + Math.sin(s.t * 0.7) * 0.03;
      head.current.rotation.y = Math.sin(s.t * 0.45) * 0.12 * (1 - s.walk);
    }
    // legs
    const legSwing = sw * amp;
    if (lL.current) lL.current.rotation.x = -legSwing * stand - 1.5 * sit;
    if (lR.current) lR.current.rotation.x = legSwing * stand - 1.5 * sit;
    if (kL.current) kL.current.rotation.x = Math.max(0, legSwing) * 0.9 * stand + 1.5 * sit;
    if (kR.current) kR.current.rotation.x = Math.max(0, -legSwing) * 0.9 * stand + 1.5 * sit;
    // arms
    const typing = Math.sin(s.t * 9) * 0.04 * sit;
    if (aL.current) aL.current.rotation.x = legSwing * 0.9 * stand - 0.75 * sit + typing;
    if (aR.current) aR.current.rotation.x = (-legSwing * 0.9 * stand - 0.75 * sit - typing) * (1 - wave) + -2.9 * wave;
    if (aR.current) aR.current.rotation.z = -0.06 - 0.35 * wave;
    if (aL.current) aL.current.rotation.z = 0.06 + breathe * 0.01;
    if (eL.current) eL.current.rotation.x = -0.15 - 0.5 * s.walk * (1 + s.run) - 1.0 * sit;
    if (eR.current) eR.current.rotation.x = (-0.15 - 0.5 * s.walk * (1 + s.run) - 1.0 * sit) * (1 - wave) - 0.3 * wave;
    if (eR.current) eR.current.rotation.z = Math.sin(s.t * 11) * 0.55 * wave;
  });

  const c = config;
  const longSleeve = c.top !== "tee";
  const longLeg = c.bottom === "jeans" || c.bottom === "trousers";
  const bulk = c.top === "hoodie" || c.top === "sweater" || c.top === "jacket" ? 1.1 : 1;
  const cloth = useMemo(() => ({ roughness: 0.85, metalness: 0 }), []);
  const hairNode = (() => {
    switch (c.hair) {
      case "bald": return null;
      case "long": return (<group><mesh position={[0, 0.03, -0.01]} scale={[1.08, 1.05, 1.1]}><sphereGeometry args={[0.12, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62]} /><meshStandardMaterial color={c.hairColor} roughness={0.7} /></mesh><mesh position={[0, -0.14, -0.08]}><boxGeometry args={[0.25, 0.4, 0.09]} /><meshStandardMaterial color={c.hairColor} roughness={0.7} /></mesh></group>);
      case "bun": return (<group><mesh position={[0, 0.03, 0]} scale={[1.06, 1.02, 1.06]}><sphereGeometry args={[0.12, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.58]} /><meshStandardMaterial color={c.hairColor} roughness={0.7} /></mesh><mesh position={[0, 0.17, -0.03]}><sphereGeometry args={[0.055, 12, 10]} /><meshStandardMaterial color={c.hairColor} roughness={0.7} /></mesh></group>);
      case "curly": return (<group>{Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * Math.PI * 2, r = i % 2 ? 0.1 : 0.075; return <mesh key={i} position={[Math.cos(a) * r, 0.1 + (i % 3) * 0.025, Math.sin(a) * r - 0.01]}><sphereGeometry args={[0.052, 8, 8]} /><meshStandardMaterial color={c.hairColor} roughness={0.8} /></mesh>; })}<mesh position={[0, 0.12, 0]}><sphereGeometry args={[0.08, 10, 10]} /><meshStandardMaterial color={c.hairColor} roughness={0.8} /></mesh></group>);
      case "ponytail": return (<group><mesh position={[0, 0.03, 0]} scale={[1.06, 1.02, 1.06]}><sphereGeometry args={[0.12, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.6]} /><meshStandardMaterial color={c.hairColor} roughness={0.7} /></mesh><mesh position={[0, -0.02, -0.15]} rotation={[0.5, 0, 0]}><capsuleGeometry args={[0.035, 0.22, 4, 8]} /><meshStandardMaterial color={c.hairColor} roughness={0.7} /></mesh></group>);
      default: return (<mesh position={[0, 0.03, 0]} scale={[1.05, 1.0, 1.06]}><sphereGeometry args={[0.12, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55]} /><meshStandardMaterial color={c.hairColor} roughness={0.7} /></mesh>);
    }
  })();

  const Arm = ({ side, shoulder, elbow }: { side: 1 | -1; shoulder: React.RefObject<Group | null>; elbow: React.RefObject<Group | null> }) => (
    <group ref={shoulder} position={[0.215 * side * bulk, 0.47, 0]}>
      <mesh position={[0, -0.13, 0]}><capsuleGeometry args={[0.045 * bulk, 0.2, 4, 10]} /><meshStandardMaterial color={c.topColor} {...cloth} /></mesh>
      <group ref={elbow} position={[0, -0.27, 0]}>
        <mesh position={[0, -0.12, 0]}><capsuleGeometry args={[0.04 * (longSleeve ? bulk : 1), 0.19, 4, 10]} /><meshStandardMaterial color={longSleeve ? c.topColor : c.skin} {...cloth} /></mesh>
        <mesh position={[0, -0.27, 0]}><sphereGeometry args={[0.04, 10, 8]} /><meshStandardMaterial color={c.skin} roughness={0.6} /></mesh>
        {c.accessory === "backpack" ? null : null}
      </group>
    </group>
  );
  const Leg = ({ side, hip, knee }: { side: 1 | -1; hip: React.RefObject<Group | null>; knee: React.RefObject<Group | null> }) => (
    <group ref={hip} position={[0.095 * side, 0, 0]}>
      <mesh position={[0, -0.2, 0]}><capsuleGeometry args={[0.07, 0.3, 4, 10]} /><meshStandardMaterial color={c.bottomColor} {...cloth} /></mesh>
      <group ref={knee} position={[0, -0.42, 0]}>
        <mesh position={[0, -0.19, 0]}><capsuleGeometry args={[0.058, 0.3, 4, 10]} /><meshStandardMaterial color={longLeg ? c.bottomColor : c.skin} {...cloth} /></mesh>
        <mesh position={[0, -0.4, 0.04]}><boxGeometry args={[0.1, 0.07, 0.2]} /><meshStandardMaterial color="#1a1f2b" roughness={0.6} /></mesh>
      </group>
    </group>
  );

  return (
    <group scale={scale}>
      <group ref={hips} position={[0, 0.92, 0]}>
        <mesh position={[0, 0.02, 0]}><boxGeometry args={[0.31, 0.15, 0.2]} /><meshStandardMaterial color={c.bottomColor} {...cloth} /></mesh>
        {c.bottom === "skirt" && <mesh position={[0, -0.1, 0]}><cylinderGeometry args={[0.16, 0.26, 0.26, 18, 1, true]} /><meshStandardMaterial color={c.bottomColor} side={2} {...cloth} /></mesh>}
        <Leg side={1} hip={lL} knee={kL} />
        <Leg side={-1} hip={lR} knee={kR} />
        <group ref={torso}>
          <mesh position={[0, 0.27, 0]} scale={[bulk, 1, bulk]}><boxGeometry args={[0.36, 0.5, 0.2]} /><meshStandardMaterial color={c.topColor} {...cloth} /></mesh>
          {c.top === "jacket" && <mesh position={[0, 0.27, 0.102]}><boxGeometry args={[0.025, 0.5, 0.01]} /><meshStandardMaterial color={c.accentColor} /></mesh>}
          {c.top === "shirt" && <mesh position={[0, 0.5, 0.06]}><boxGeometry args={[0.2, 0.05, 0.12]} /><meshStandardMaterial color="#e6edf7" {...cloth} /></mesh>}
          {c.top === "hoodie" && <mesh position={[0, 0.54, -0.08]}><sphereGeometry args={[0.1, 10, 8]} /><meshStandardMaterial color={c.topColor} {...cloth} /></mesh>}
          <Arm side={1} shoulder={aL} elbow={eL} />
          <Arm side={-1} shoulder={aR} elbow={eR} />
          <mesh position={[0, 0.56, 0]}><cylinderGeometry args={[0.045, 0.05, 0.08, 10]} /><meshStandardMaterial color={c.skin} roughness={0.6} /></mesh>
          {c.accessory === "scarf" && <mesh position={[0, 0.54, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.08, 0.035, 8, 18]} /><meshStandardMaterial color={c.accentColor} roughness={0.9} /></mesh>}
          {c.accessory === "backpack" && <mesh position={[0, 0.28, -0.17]}><boxGeometry args={[0.28, 0.38, 0.14]} /><meshStandardMaterial color={c.accentColor} roughness={0.8} /></mesh>}
          <group ref={head} position={[0, 0.74, 0]}>
            <mesh><sphereGeometry args={[0.115, 22, 18]} /><meshStandardMaterial color={c.skin} roughness={0.55} /></mesh>
            <mesh position={[0.04, 0.01, 0.1]}><sphereGeometry args={[0.014, 8, 8]} /><meshStandardMaterial color="#10141c" /></mesh>
            <mesh position={[-0.04, 0.01, 0.1]}><sphereGeometry args={[0.014, 8, 8]} /><meshStandardMaterial color="#10141c" /></mesh>
            <mesh position={[0, -0.035, 0.108]} scale={[1, 0.4, 1]}><sphereGeometry args={[0.018, 8, 6]} /><meshStandardMaterial color="#a86a5a" /></mesh>
            {hairNode}
            {c.accessory === "glasses" && (
              <group position={[0, 0.012, 0.108]}>
                <mesh position={[0.04, 0, 0]}><torusGeometry args={[0.027, 0.004, 6, 16]} /><meshStandardMaterial color="#1a1f2b" /></mesh>
                <mesh position={[-0.04, 0, 0]}><torusGeometry args={[0.027, 0.004, 6, 16]} /><meshStandardMaterial color="#1a1f2b" /></mesh>
                <mesh><boxGeometry args={[0.03, 0.004, 0.004]} /><meshStandardMaterial color="#1a1f2b" /></mesh>
              </group>
            )}
            {c.accessory === "headphones" && (
              <group>
                <mesh position={[0, 0.02, 0]} rotation={[0, 0, 0]}><torusGeometry args={[0.125, 0.012, 8, 24, Math.PI]} /><meshStandardMaterial color="#1a1f2b" /></mesh>
                <mesh position={[0.125, 0.01, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.04, 0.04, 0.03, 14]} /><meshStandardMaterial color={c.accentColor} /></mesh>
                <mesh position={[-0.125, 0.01, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.04, 0.04, 0.03, 14]} /><meshStandardMaterial color={c.accentColor} /></mesh>
              </group>
            )}
            {c.accessory === "hat" && (
              <group position={[0, 0.095, 0]}>
                <mesh><cylinderGeometry args={[0.15, 0.15, 0.015, 20]} /><meshStandardMaterial color={c.accentColor} roughness={0.8} /></mesh>
                <mesh position={[0, 0.05, 0]}><cylinderGeometry args={[0.095, 0.105, 0.09, 18]} /><meshStandardMaterial color={c.accentColor} roughness={0.8} /></mesh>
              </group>
            )}
          </group>
        </group>
      </group>
    </group>
  );
}

export const clampN = clamp;
