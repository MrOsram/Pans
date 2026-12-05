"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useApp } from "@/components/app-provider";
import { CreateRoomModal } from "@/components/create-room";
import { Icon } from "@/components/icons";
import { Badge, Button, Card, PageHeader, useToast } from "@/components/ui";
import { api } from "@/lib/client/api";
import { roomHref } from "@/lib/client/static-mode";
import { fa } from "@/lib/client/format";
import { ENV_IDS, ENV_META, getLayout, type EnvId } from "@/lib/shared/world";

function Preview({ id }: { id: EnvId }) {
  const t = getLayout(id).theme;
  const stars = Array.from({ length: 18 }, (_, i) => ({ x: (i * 53) % 100, y: (i * 29) % 45 }));
  return (
    <div className="relative h-36 overflow-hidden rounded-t-[15px]" style={{ background: `linear-gradient(180deg, ${t.skyTop} 0%, ${t.skyBottom} 52%, ${t.floorColor} 52%, ${t.wall} 100%)` }} aria-hidden="true">
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 200 144" preserveAspectRatio="none">
        <rect x="0" y="74" width="200" height="70" fill={t.floorColor} opacity=".92" />
        {id === "grand_library" || id === "group_hall" || id === "night_lab" ? Array.from({ length: 9 }, (_, i) => <rect key={i} x={6 + i * 22} y={14} width="17" height="60" fill={t.trim} opacity=".85" />) : null}
        {id === "conservatory" && Array.from({ length: 5 }, (_, i) => <circle key={i} cx={20 + i * 40} cy={60} r={20 + (i % 2) * 8} fill="#3b6b4a" opacity=".85" />)}
        {id === "rainy_room" && Array.from({ length: 26 }, (_, i) => <line key={i} x1={20 + i * 6.5} y1={(i * 17) % 40} x2={17 + i * 6.5} y2={((i * 17) % 40) + 14} stroke="#bcd4ea" strokeOpacity=".5" />)}
        {id === "night_lab" && stars.map((s, i) => <circle key={i} cx={s.x * 2} cy={s.y} r="1" fill="#fff" />)}
        {id === "sanctuary" && <rect x="130" y="40" width="46" height="34" rx="4" fill="#ff9d5c" opacity=".7" />}
        <rect x="40" y="86" width="120" height="14" rx="2" fill={t.trim} opacity=".9" />
        {[60, 100, 140].map((x) => <rect key={x} x={x - 6} y="100" width="12" height="16" rx="2" fill={t.trim} opacity=".8" />)}
      </svg>
      <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-card to-transparent" />
      <span className="absolute inset-x-0 bottom-0 h-[2px]" style={{ background: `linear-gradient(90deg, transparent, ${t.trim}, transparent)`, opacity: 0.55 }} />
    </div>
  );
}

export default function WorldPage() {
  const { me } = useApp();
  const router = useRouter();
  const toast = useToast();
  const [creating, setCreating] = useState<EnvId | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const solo = async (env: EnvId) => {
    setBusy(env);
    try { const r = await api<{ roomId: string }>("/rooms/solo", { body: { environment: env } }); router.push(roomHref(r.roomId)); }
    catch (e) { toast((e as Error).message, "bad"); setBusy(null); }
  };
  return (
    <>
      <PageHeader title="جهان سه‌بعدی" sub="یک محیط انتخاب کنید و وارد شوید. به صندلی نزدیک شوید و برای نشستن تعامل کنید؛ دوستان می‌توانند به اتاق شما بیایند." actions={<Button icon="door" onClick={() => router.push("/rooms")}>اتاق‌های عمومی</Button>} />
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {ENV_IDS.map((id) => {
          const m = ENV_META[id];
          const locked = me.user.level < m.unlockLevel;
          const l = getLayout(id);
          return (
            <Card key={id} pad={false} className={`card-hover overflow-hidden ${locked ? "opacity-70" : ""}`}>
              <Preview id={id} />
              <div className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="h-section" style={{ color: m.accent }}>{m.name}</h2>
                  {locked ? <Badge tone="reward"><Icon name="lock" size={13} />سطح {fa(m.unlockLevel)}</Badge> : <Badge>{fa(l.seats.length)} صندلی</Badge>}
                </div>
                <p className="min-h-10 text-sm text-mute">{m.tagline}</p>
                <div className="flex gap-2">
                  <Button variant="primary" className="flex-1" disabled={locked} loading={busy === id} onClick={() => solo(id)}>ورود انفرادی</Button>
                  <Button className="flex-1" disabled={locked} onClick={() => setCreating(id)}>اتاق گروهی</Button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
      {creating && <CreateRoomModal open onClose={() => setCreating(null)} initialEnv={creating} />}
    </>
  );
}
