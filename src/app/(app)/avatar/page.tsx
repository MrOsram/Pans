"use client";
import { Canvas, useFrame } from "@react-three/fiber";
import Link from "next/link";
import { useRef, useState, useEffect } from "react";
import * as THREE from "three";
import { useApp } from "@/components/app-provider";
import { AvatarFigure, type Pose } from "@/components/world/avatar3d";
import { Button, Card, ErrorState, PageHeader, Skeleton, useToast, Badge } from "@/components/ui";
import { Icon } from "@/components/icons";
import { api, useApi } from "@/lib/client/api";
import { fa } from "@/lib/client/format";
import { CLOTH_COLORS, HAIR_COLORS, SKIN_COLORS, type AvatarConfig, type Slot } from "@/lib/shared/catalog";

const SLOTS: { key: Slot; label: string }[] = [{ key: "hair", label: "مو" }, { key: "top", label: "لباس بالاتنه" }, { key: "bottom", label: "لباس پایین‌تنه" }, { key: "accessory", label: "اکسسوری" }];
const POSES: { k: string; label: string; anim: Pose["anim"]; wave?: boolean }[] = [
  { k: "idle", label: "ایستاده (Idle)", anim: "idle" }, { k: "walk", label: "راه رفتن", anim: "walk" }, { k: "sit", label: "نشسته", anim: "sit" }, { k: "wave", label: "سلام کردن", anim: "idle", wave: true },
];

function Stage({ config, pose }: { config: AvatarConfig; pose: React.MutableRefObject<Pose> }) {
  const g = useRef<THREE.Group>(null);
  useFrame((_, dt) => { if (g.current) g.current.rotation.y += dt * 0.35; });
  return (
    <>
      <color attach="background" args={["#0d1522"]} />
      <hemisphereLight args={["#cfe4f5", "#1a2233", 0.9]} />
      <directionalLight position={[3, 5, 4]} intensity={1.8} castShadow />
      <pointLight position={[-3, 2, -2]} intensity={6} color="#7CC7EE" />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} receiveShadow><circleGeometry args={[1.6, 48]} /><meshStandardMaterial color="#172335" roughness={0.9} /></mesh>
      <group ref={g}><AvatarFigure config={config} pose={pose} /></group>
    </>
  );
}

export default function AvatarPage() {
  const { me, setAvatar, refresh } = useApp();
  const toast = useToast();
  const shop = useApi<{ items: { key: string; slot: Slot; name: string; price: number; unlockLevel: number; owned: boolean; locked: boolean }[] }>("/shop");
  const [cfg, setCfg] = useState<AvatarConfig>(me.avatar);
  const [poseKey, setPoseKey] = useState("idle");
  const pose = useRef<Pose>({ anim: "idle", wave: 0 });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const p = POSES.find((x) => x.k === poseKey)!;
    pose.current.anim = p.anim;
    if (!p.wave) { pose.current.wave = 0; return; }
    pose.current.wave = 2.4;
    const t = setInterval(() => { pose.current.wave = 2.4; }, 2200);
    return () => clearInterval(t);
  }, [poseKey]);
  if (shop.error) return <ErrorState message={shop.error} retry={shop.reload} />;
  const dirty = JSON.stringify(cfg) !== JSON.stringify(me.avatar);
  const set = (patch: Partial<AvatarConfig>) => setCfg((c) => ({ ...c, ...patch }));
  const save = async () => {
    setBusy(true);
    try { const r = await api<{ avatar: AvatarConfig }>("/avatar", { method: "PUT", body: cfg }); setAvatar(r.avatar); await refresh(); toast("آواتار ذخیره شد.", "ok"); } catch (e) { toast((e as Error).message, "bad"); }
    setBusy(false);
  };
  const Swatches = ({ colors, value, onChange, label }: { colors: string[]; value: string; onChange: (c: string) => void; label: string }) => (
    <div><p className="label">{label}</p><div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">{colors.map((c) => <button key={c} role="radio" aria-checked={value.toLowerCase() === c.toLowerCase()} aria-label={c} onClick={() => onChange(c)} className={`h-8 w-8 rounded-full border-2 ${value.toLowerCase() === c.toLowerCase() ? "border-ink" : "border-line-strong"}`} style={{ background: c }} />)}</div></div>
  );
  return (
    <>
      <PageHeader title="آواتار" sub="ظاهر خود را بسازید؛ همین آواتار در اتاق‌ها برای دیگران دیده می‌شود." actions={<Button variant="primary" loading={busy} disabled={!dirty} onClick={save}>ذخیره تغییرات</Button>} />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,420px)_1fr]">
        <div className="space-y-3 lg:sticky lg:top-20 lg:self-start">
          <div className="card h-[420px] overflow-hidden"><Canvas shadows dpr={[1, 1.75]} camera={{ position: [0, 1.3, 3.1], fov: 38 }}><Stage config={cfg} pose={pose} /></Canvas></div>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="حالت نمایش">{POSES.map((p) => <button key={p.k} role="radio" aria-checked={poseKey === p.k} onClick={() => setPoseKey(p.k)} className={`chip !min-h-9 !px-3 ${poseKey === p.k ? "!border-accent !text-accent" : ""}`}>{p.label}</button>)}</div>
        </div>
        <div className="space-y-5">
          {shop.loading ? <Skeleton className="h-64" /> : SLOTS.map((s) => (
            <Card key={s.key}><h2 className="h-section mb-3">{s.label}</h2>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {shop.data?.items.filter((i) => i.slot === s.key).map((i) => {
                  const val = i.key.split(":")[1];
                  const selected = cfg[s.key] === val;
                  return <button key={i.key} disabled={!i.owned} onClick={() => set({ [s.key]: val } as Partial<AvatarConfig>)} aria-pressed={selected}
                    className={`flex min-h-12 items-center justify-between gap-2 rounded-md border px-3 text-sm ${selected ? "border-accent bg-accent/10 text-accent" : "border-line-strong"} ${!i.owned ? "opacity-60" : "hover:border-accent/50"}`}>
                    <span>{i.name}</span>{!i.owned && <Icon name="lock" size={14} />}</button>;
                })}
              </div>
              {shop.data?.items.some((i) => i.slot === s.key && !i.owned) && <p className="hint mt-2">آیتم‌های قفل‌شده را از <Link className="text-accent" href="/inventory">فروشگاه</Link> بخرید ({fa(me.user.coins)} سکه دارید).</p>}
            </Card>
          ))}
          <Card className="space-y-4"><h2 className="h-section">رنگ‌ها</h2>
            <Swatches label="پوست" colors={SKIN_COLORS} value={cfg.skin} onChange={(c) => set({ skin: c })} />
            <Swatches label="مو" colors={HAIR_COLORS} value={cfg.hairColor} onChange={(c) => set({ hairColor: c })} />
            <Swatches label="لباس بالاتنه" colors={CLOTH_COLORS} value={cfg.topColor} onChange={(c) => set({ topColor: c })} />
            <Swatches label="لباس پایین‌تنه" colors={CLOTH_COLORS} value={cfg.bottomColor} onChange={(c) => set({ bottomColor: c })} />
            <Swatches label="رنگ اکسسوری" colors={CLOTH_COLORS} value={cfg.accentColor} onChange={(c) => set({ accentColor: c })} />
          </Card>
          <Badge>{dirty ? "تغییرات ذخیره نشده" : "ذخیره‌شده"}</Badge>
        </div>
      </div>
    </>
  );
}
