"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useApp } from "@/components/app-provider";
import { CreateRoomModal } from "@/components/create-room";
import { Icon } from "@/components/icons";
import Link from "next/link";
import { Badge, Button, Card, Modal, PageHeader, useToast } from "@/components/ui";
import { api } from "@/lib/client/api";
import { roomHref } from "@/lib/client/static-mode";
import { fa } from "@/lib/client/format";
import { ENV_IDS, ENV_META, getLayout, type EnvId } from "@/lib/shared/world";

function Preview({ id, h = "h-36" }: { id: EnvId; h?: string }) {
  const t = getLayout(id).theme;
  const stars = Array.from({ length: 18 }, (_, i) => ({ x: (i * 53) % 100, y: (i * 29) % 45 }));
  return (
    <div className={`relative ${h} overflow-hidden`} style={{ background: `linear-gradient(180deg, ${t.skyTop} 0%, ${t.skyBottom} 52%, ${t.floorColor} 52%, ${t.wall} 100%)` }} aria-hidden="true">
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
  const [openEnv, setOpenEnv] = useState<EnvId | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const solo = async (env: EnvId) => {
    setBusy(env);
    try { const r = await api<{ roomId: string }>("/rooms/solo", { body: { environment: env } }); router.push(roomHref(r.roomId)); }
    catch (e) { toast((e as Error).message, "bad"); setBusy(null); }
  };
  return (
    <>
      {/* Mobile: one screen */}
      <div className="m-page lg:hidden">
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10.5px] text-dim">سطح {fa(me.user.level)}</p>
            <h1 className="tech truncate text-[19px] font-semibold leading-snug text-ink">جهان سه‌بعدی</h1>
          </div>
          <Link href="/rooms" className="chip !h-8 !border-line !bg-raised">اتاق‌ها<Icon name="chevron" size={12} /></Link>
        </div>

        <div className="m-grow grid min-h-0 grid-cols-2 grid-rows-3 gap-2">
          {ENV_IDS.map((id) => {
            const m = ENV_META[id];
            const locked = me.user.level < m.unlockLevel;
            return (
              <button key={id} type="button" onClick={() => setOpenEnv(id)}
                className={`m-tile relative flex min-h-0 flex-col overflow-hidden text-start ${locked ? "opacity-60" : ""}`}>
                <Preview id={id} h="h-14" />
                <span className="flex min-h-0 flex-1 flex-col justify-center gap-0.5 px-2 py-1">
                  <span className="truncate text-[11.5px] font-semibold" style={{ color: m.accent }}>{m.name}</span>
                  <span className="flex items-center gap-1 text-[9.5px] text-dim">
                    {locked ? <><Icon name="lock" size={10} />سطح {fa(m.unlockLevel)}</> : <>{fa(getLayout(id).seats.length)} صندلی</>}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        <p className="shrink-0 text-center text-[10px] text-dim">برای ورود یا ساخت اتاق گروهی، یک محیط را انتخاب کنید.</p>
      </div>

      {/* Desktop */}
      <div className="hidden lg:block">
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
      </div>

      <Modal open={!!openEnv} onClose={() => setOpenEnv(null)} title={openEnv ? ENV_META[openEnv].name : ""}>
        {openEnv && (() => {
          const m = ENV_META[openEnv];
          const locked = me.user.level < m.unlockLevel;
          return (
            <div className="space-y-3">
              <div className="overflow-hidden rounded-[14px] border border-line"><Preview id={openEnv} h="h-28" /></div>
              <p className="text-xs text-mute">{m.tagline}</p>
              <div className="flex items-center gap-2 text-[11px] text-dim">
                <span className="chip">{fa(getLayout(openEnv).seats.length)} صندلی</span>
                <span className="chip">{m.unlockLevel > 1 ? `باز شدن در سطح ${fa(m.unlockLevel)}` : "همیشه باز"}</span>
              </div>
              {locked ? (
                <p className="rounded-[12px] border border-reward/30 bg-reward/5 p-2.5 text-[11px] text-reward">این محیط از سطح {fa(m.unlockLevel)} باز می‌شود.</p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="primary" loading={busy === openEnv} onClick={() => { const id = openEnv; setOpenEnv(null); void solo(id); }}>ورود انفرادی</Button>
                  <Button onClick={() => { const id = openEnv; setOpenEnv(null); setCreating(id); }}>اتاق گروهی</Button>
                </div>
              )}
            </div>
          );
        })()}
      </Modal>
    </>
  );
}
