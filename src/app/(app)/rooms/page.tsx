"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { CreateRoomModal } from "@/components/create-room";
import { Icon } from "@/components/icons";
import { Badge, Button, Card, Empty, ErrorState, Field, PageHeader, Skeleton, Tabs, useToast } from "@/components/ui";
import { api, useApi } from "@/lib/client/api";
import { roomHref } from "@/lib/client/static-mode";
import { fa } from "@/lib/client/format";
import { ENV_META, type EnvId } from "@/lib/shared/world";

interface RoomItem { id: string; name: string; environment: EnvId; visibility: string; maxMembers: number; online: number; owner?: string; code?: string; role?: string; isPersonal: boolean }

function EnvBanner({ env, online, max }: { env: EnvId; online: number; max: number }) {
  const accent = ENV_META[env]?.accent ?? "#7CC7EE";
  return (
    <div
      className="relative h-24 w-full overflow-hidden border-b border-line"
      style={{ background: `radial-gradient(120% 140% at 78% 0%, ${accent}33, transparent 62%), linear-gradient(160deg, #16243a, #0c1421)` }}
    >
      <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-10" style={{ background: `linear-gradient(0deg, ${accent}14, transparent)` }} />
      <div className="absolute inset-0 grid place-items-center opacity-45" aria-hidden="true">
        <Icon name="cube" size={38} style={{ color: accent }} />
      </div>
      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between p-2.5">
        <span className="tech text-[10px] tracking-[0.16em] text-mute ltr">{env.toUpperCase()}</span>
        <span className="pill !bg-bg/70 !py-0.5"><span className={`status-dot ${online ? "" : "bad"}`} /><span className="num">{fa(online)}</span> / <span className="num">{fa(max)}</span></span>
      </div>
    </div>
  );
}

export default function RoomsPage() {
  const router = useRouter();
  const toast = useToast();
  const [tab, setTab] = useState<"public" | "mine">("public");
  const [code, setCode] = useState("");
  const [create, setCreate] = useState(false);
  const list = useApi<{ items: RoomItem[] }>(`/rooms?scope=${tab}`, { interval: 8000 });

  const join = async (id?: string) => {
    try {
      const r = id ? await api<{ roomId: string }>(`/rooms/${id}/join`, { body: {} }) : await api<{ roomId: string }>("/rooms/join-code", { body: { code } });
      router.push(roomHref(r.roomId));
    } catch (e) { toast((e as Error).message, "bad"); }
  };
  const close = async (id: string) => {
    if (!confirm("اتاق برای همه بسته شود؟")) return;
    try { await api(`/rooms/${id}`, { method: "DELETE" }); void list.reload(); } catch (e) { toast((e as Error).message, "bad"); }
  };
  return (
    <>
      <PageHeader title="اتاق‌های مطالعه" sub="به اتاق عمومی بپیوندید، با کد دعوت وارد اتاق خصوصی شوید یا اتاق خودتان را بسازید." actions={<Button variant="primary" icon="plus" onClick={() => setCreate(true)}>ساخت اتاق</Button>} />
      <Card className="mb-5">
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void join(); }}>
          <Field label="ورود با کد دعوت" className="min-w-52 flex-1"><input className="input tech ltr text-center uppercase tracking-[0.3em]" value={code} maxLength={6} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABC123" /></Field>
          <Button type="submit" disabled={code.length !== 6}>ورود</Button>
        </form>
      </Card>
      <Tabs tabs={[{ key: "public", label: "اتاق‌های عمومی" }, { key: "mine", label: "اتاق‌های من" }]} value={tab} onChange={setTab} />
      {list.loading ? <div className="grid gap-4 sm:grid-cols-2"><Skeleton className="h-32" /><Skeleton className="h-32" /></div>
        : list.error ? <ErrorState message={list.error} retry={list.reload} />
        : !list.data?.items.length ? <Empty icon="door" title={tab === "public" ? "اتاق عمومی فعالی نیست" : "هنوز عضو اتاقی نیستید"} text="اولین اتاق را شما بسازید." action={<Button variant="primary" onClick={() => setCreate(true)}>ساخت اتاق</Button>} />
        : (
          <div className="grid gap-4 sm:grid-cols-2">
            {list.data.items.map((r) => (
              <Card key={r.id} pad={false} className="card-hover overflow-hidden">
                <EnvBanner env={r.environment} online={r.online} max={r.maxMembers} />
                <div className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0"><h3 className="truncate font-semibold">{r.name}</h3><p className="truncate text-xs text-mute">{ENV_META[r.environment]?.name}{r.owner ? ` · ${r.owner}` : ""}</p></div>
                    <div className="flex shrink-0 gap-1.5"><Badge tone={r.visibility === "public" ? "ok" : "default"}>{r.visibility === "public" ? "عمومی" : "خصوصی"}</Badge>{r.role && r.role !== "member" && <Badge tone="accent">{r.role === "owner" ? "مالک" : "ناظم"}</Badge>}</div>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="flex items-center gap-1.5 text-mute"><span className={`status-dot ${r.online ? "" : "bad"}`} /><span className="num">{fa(r.online)}</span> / <span className="num">{fa(r.maxMembers)}</span> حاضر</span>
                    {r.code && <button className="tech rounded border border-line px-2 py-0.5 text-xs text-mute hover:text-ink" title="کپی کد دعوت" onClick={() => { void navigator.clipboard?.writeText(r.code!); toast("کد کپی شد.", "ok"); }}>{r.code}</button>}
                  </div>
                  <div className="flex gap-2">
                    <Button variant="primary" className="flex-1" onClick={() => join(r.id)}>ورود</Button>
                    {r.role === "owner" && <Button variant="danger" onClick={() => close(r.id)}>بستن</Button>}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      {create && <CreateRoomModal open onClose={() => setCreate(false)} />}
    </>
  );
}
