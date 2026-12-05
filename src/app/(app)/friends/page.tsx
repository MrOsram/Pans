"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icons";
import { Badge, Button, Card, Dropdown, Empty, ErrorState, Field, MenuItem, Modal, PageHeader, Skeleton, Tabs, useToast } from "@/components/ui";
import { api, useApi } from "@/lib/client/api";
import { roomHref } from "@/lib/client/static-mode";
import { fa, relative } from "@/lib/client/format";
import { ENV_IDS, ENV_META } from "@/lib/shared/world";
import { useApp } from "@/components/app-provider";

interface P { id: string; username: string; displayName: string; level: number; online: boolean; room?: { id: string; name: string } | null; requestId?: string }

export default function FriendsPage() {
  const { me } = useApp();
  const toast = useToast();
  const router = useRouter();
  const f = useApi<{ friends: P[]; incoming: P[]; outgoing: P[]; blocked: { id: string; username: string; displayName: string }[] }>("/friends", { interval: 15000 });
  const inv = useApi<{ items: { id: string; kind: string; targetId: string; from: string; targetName: string; createdAt: string }[] }>("/invitations", { interval: 15000 });
  const parties = useApi<{ items: { id: string; name: string; leaderId: string; room: { id: string; name: string } | null; members: P[] }[] }>("/parties", { interval: 15000 });
  const myRooms = useApi<{ items: { id: string; name: string }[] }>("/rooms?scope=mine");
  const [tab, setTab] = useState<"friends" | "requests" | "parties" | "blocked">("friends");
  const [uname, setUname] = useState("");
  const [search, setSearch] = useState<P[] | null>(null);
  const [report, setReport] = useState<P | null>(null);
  const [reason, setReason] = useState("");
  const [inviteTo, setInviteTo] = useState<P | null>(null);
  const [roomSel, setRoomSel] = useState("");
  const [pname, setPname] = useState("");
  const [partyInvite, setPartyInvite] = useState<{ id: string; userId: string } | null>(null);
  const [partyRoom, setPartyRoom] = useState<{ id: string; env: string } | null>(null);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); if (ok) toast(ok, "ok"); await Promise.all([f.reload(), inv.reload(), parties.reload()]); } catch (e) { toast((e as Error).message, "bad"); }
  };
  const doSearch = async (q: string) => { setUname(q); if (q.trim().length < 2) return setSearch(null); try { setSearch((await api<{ items: P[] }>(`/users/search?q=${encodeURIComponent(q)}`)).items); } catch { setSearch([]); } };
  const pending = (f.data?.incoming.length ?? 0) + (inv.data?.items.length ?? 0);
  if (f.error) return <ErrorState message={f.error} retry={f.reload} />;

  const FriendRow = ({ p }: { p: P }) => (
    <li className="flex items-center justify-between gap-3 py-3">
      <div className="flex min-w-0 items-center gap-3">
        <span className="relative grid h-10 w-10 shrink-0 place-items-center rounded-full bg-raised font-bold text-accent">{p.displayName.slice(0, 1)}<span className={`absolute -bottom-0.5 -left-0.5 h-3 w-3 rounded-full border-2 border-card ${p.online ? "bg-ok" : "bg-dim"}`} /></span>
        <div className="min-w-0"><p className="truncate font-medium">{p.displayName}</p><p className="tech ltr truncate text-start text-xs text-dim">@{p.username} · <span className="font-sans">سطح {fa(p.level)}</span></p>{p.room && <p className="truncate text-xs text-ok">در «{p.room.name}»</p>}</div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {p.room && <Button size="sm" variant="primary" onClick={() => run(async () => { await api(`/rooms/${p.room!.id}/join`, { body: {} }); router.push(roomHref(p.room!.id)); })}>پیوستن</Button>}
        <Dropdown label={`گزینه‌های ${p.displayName}`} align="end" trigger={<span className="btn btn-ghost btn-sm btn-icon"><Icon name="more" size={18} /></span>}>
          {(close) => (<>
            <MenuItem icon="door" onClick={() => { close(); setInviteTo(p); }}>دعوت به اتاق</MenuItem>
            <MenuItem icon="flag" onClick={() => { close(); setReport(p); }}>گزارش کاربر</MenuItem>
            <MenuItem icon="ban" danger onClick={() => { close(); if (confirm(`${p.displayName} مسدود شود؟`)) void run(() => api("/blocks", { body: { userId: p.id } }), "کاربر مسدود شد."); }}>مسدود کردن</MenuItem>
            <MenuItem icon="trash" danger onClick={() => { close(); void run(() => api(`/friends/${p.id}`, { method: "DELETE" }), "از دوستان حذف شد."); }}>حذف از دوستان</MenuItem>
          </>)}
        </Dropdown>
      </div>
    </li>
  );

  return (
    <>
      <PageHeader title="دوستان و پارتی" sub="دوستان آنلاین را ببینید، به اتاقشان بپیوندید و گروه مطالعه بسازید." />
      <Card className="mb-5">
        <Field label="افزودن دوست با نام کاربری"><div className="flex gap-2"><input className="input tech ltr text-left" value={uname} onChange={(e) => doSearch(e.target.value)} placeholder="username" autoCapitalize="none" /><Button variant="primary" disabled={uname.trim().length < 2} onClick={() => run(async () => { const r = await api<{ status: string }>("/friends/request", { body: { username: uname.trim() } }); setUname(""); setSearch(null); toast(r.status === "accepted" ? "دوستی تأیید شد." : "درخواست ارسال شد.", "ok"); })}>ارسال درخواست</Button></div></Field>
        {search && <ul className="mt-3 divide-y divide-line rounded-lg border border-line">{!search.length ? <li className="px-3 py-2 text-sm text-mute">کاربری پیدا نشد.</li> : search.map((p) => <li key={p.id} className="flex items-center justify-between px-3 py-2 text-sm"><span>{p.displayName} <span className="tech text-xs text-dim">@{p.username}</span></span><Button size="sm" onClick={() => run(async () => { await api("/friends/request", { body: { username: p.username } }); setUname(""); setSearch(null); }, "درخواست ارسال شد.")}>افزودن</Button></li>)}</ul>}
      </Card>
      <Tabs tabs={[{ key: "friends", label: "دوستان" }, { key: "requests", label: "درخواست‌ها و دعوت‌ها", badge: pending }, { key: "parties", label: "پارتی‌ها" }, { key: "blocked", label: "مسدودشده‌ها" }]} value={tab} onChange={setTab} />

      {tab === "friends" && <Card>{f.loading ? <Skeleton className="h-32" /> : !f.data?.friends.length ? <Empty icon="users" title="هنوز دوستی ندارید" text="نام کاربری یک هم‌درس را جست‌وجو کنید و درخواست بفرستید." /> : <ul className="divide-y divide-line">{f.data.friends.map((p) => <FriendRow key={p.id} p={p} />)}</ul>}</Card>}

      {tab === "requests" && (
        <div className="space-y-5">
          <Card><h2 className="h-section mb-2">دعوت‌نامه‌ها</h2>{!inv.data?.items.length ? <p className="text-sm text-mute">دعوت‌نامه‌ای ندارید.</p> : <ul className="divide-y divide-line">{inv.data.items.map((i) => <li key={i.id} className="flex items-center justify-between gap-2 py-2.5"><div><p className="text-sm">{i.kind === "room" ? "اتاق" : "پارتی"} «{i.targetName}»</p><p className="text-xs text-dim">از {i.from} · {relative(i.createdAt)}</p></div><div className="flex gap-1"><Button size="sm" variant="primary" onClick={() => run(async () => { const r = await api<{ kind: string; targetId: string }>(`/invitations/${i.id}/accept`, { body: {} }); if (r.kind === "room") router.push(`/rooms/${r.targetId}`); }, "پذیرفته شد.")}>پذیرش</Button><Button size="sm" variant="ghost" onClick={() => run(() => api(`/invitations/${i.id}/decline`, { body: {} }))}>رد</Button></div></li>)}</ul>}</Card>
          <Card><h2 className="h-section mb-2">درخواست‌های دوستی</h2>
            {!f.data?.incoming.length && !f.data?.outgoing.length ? <p className="text-sm text-mute">درخواستی وجود ندارد.</p> : <ul className="divide-y divide-line">
              {f.data?.incoming.map((p) => <li key={p.requestId} className="flex items-center justify-between py-2.5"><span className="text-sm">{p.displayName} <span className="tech text-xs text-dim">@{p.username}</span></span><div className="flex gap-1"><Button size="sm" variant="primary" onClick={() => run(() => api(`/friends/${p.requestId}/accept`, { body: {} }), "دوست اضافه شد.")}>پذیرش</Button><Button size="sm" variant="ghost" onClick={() => run(() => api(`/friends/${p.requestId}/decline`, { body: {} }))}>رد</Button></div></li>)}
              {f.data?.outgoing.map((p) => <li key={p.requestId} className="flex items-center justify-between py-2.5"><span className="text-sm">{p.displayName} <Badge>در انتظار پاسخ</Badge></span><Button size="sm" variant="ghost" onClick={() => run(() => api(`/friends/${p.requestId}/decline`, { body: {} }))}>لغو</Button></li>)}
            </ul>}</Card>
        </div>
      )}

      {tab === "parties" && (
        <div className="space-y-5">
          <Card><form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api("/parties", { body: { name: pname } }); setPname(""); }, "پارتی ساخته شد."); }}><input className="input" placeholder="نام پارتی جدید" value={pname} maxLength={40} onChange={(e) => setPname(e.target.value)} aria-label="نام پارتی" /><Button variant="primary" type="submit">ساخت پارتی</Button></form></Card>
          {!parties.data?.items.length ? <Empty icon="users" title="عضو پارتی‌ای نیستید" text="پارتی یک گروه ثابت برای مطالعه با هم است؛ رهبر می‌تواند اتاق گروهی باز کند." /> : parties.data.items.map((p) => {
            const leader = p.leaderId === me.user.id;
            return (
              <Card key={p.id}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className="h-section">{p.name}</h3>
                  <div className="flex flex-wrap gap-1.5">
                    {p.room && <Button size="sm" variant="primary" onClick={() => router.push(roomHref(p.room!.id))}>ورود به اتاق پارتی</Button>}
                    {leader && !p.room && <Button size="sm" variant="primary" onClick={() => setPartyRoom({ id: p.id, env: "group_hall" })}>باز کردن اتاق مطالعه</Button>}
                    {leader && <Button size="sm" onClick={() => setPartyInvite({ id: p.id, userId: "" })}>دعوت دوست</Button>}
                    <Button size="sm" variant="danger" onClick={() => run(() => api(leader && p.members.length === 1 ? `/parties/${p.id}` : `/parties/${p.id}/leave`, leader && p.members.length === 1 ? { method: "DELETE" } : { body: {} }))}>ترک</Button>
                  </div></div>
                <ul className="flex flex-wrap gap-2">{p.members.map((m) => <li key={m.id} className="chip !py-1"><span className={`h-2 w-2 rounded-full ${m.online ? "bg-ok" : "bg-dim"}`} />{m.displayName}{m.id === p.leaderId && <Icon name="star" size={12} className="text-reward" />}{leader && m.id !== me.user.id && <button aria-label={`حذف ${m.displayName}`} onClick={() => run(() => api(`/parties/${p.id}/kick/${m.id}`, { body: {} }))}><Icon name="x" size={12} /></button>}</li>)}</ul>
              </Card>
            );
          })}
        </div>
      )}

      {tab === "blocked" && <Card>{!f.data?.blocked.length ? <p className="text-sm text-mute">کاربر مسدودی ندارید. پیام‌ها و دعوت‌های کاربر مسدودشده به شما نمی‌رسد.</p> : <ul className="divide-y divide-line">{f.data.blocked.map((b) => <li key={b.id} className="flex items-center justify-between py-2.5 text-sm"><span>{b.displayName} <span className="tech text-xs text-dim">@{b.username}</span></span><Button size="sm" onClick={() => run(() => api(`/blocks/${b.id}`, { method: "DELETE" }), "رفع مسدودی شد.")}>رفع مسدودی</Button></li>)}</ul>}</Card>}

      <Modal open={!!report} onClose={() => setReport(null)} title={`گزارش ${report?.displayName ?? ""}`} footer={<><Button variant="danger" onClick={() => run(async () => { await api("/reports", { body: { targetUserId: report!.id, reason } }); setReport(null); setReason(""); }, "گزارش ثبت شد.")}>ارسال گزارش</Button><Button variant="ghost" onClick={() => setReport(null)}>انصراف</Button></>}>
        <Field label="دلیل گزارش"><textarea className="input min-h-24" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </Modal>
      <Modal open={!!inviteTo} onClose={() => setInviteTo(null)} title={`دعوت ${inviteTo?.displayName ?? ""} به اتاق`} footer={<><Button variant="primary" disabled={!roomSel} onClick={() => run(async () => { await api(`/rooms/${roomSel}/invite`, { body: { userId: inviteTo!.id } }); setInviteTo(null); }, "دعوت‌نامه ارسال شد.")}>ارسال دعوت</Button><Button variant="ghost" onClick={() => setInviteTo(null)}>انصراف</Button></>}>
        <Field label="اتاق"><select className="input" value={roomSel} onChange={(e) => setRoomSel(e.target.value)}><option value="">انتخاب اتاق…</option>{myRooms.data?.items.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
        {!myRooms.data?.items.length && <p className="hint mt-2">ابتدا از بخش جهان سه‌بعدی یک اتاق بسازید.</p>}
      </Modal>
      <Modal open={!!partyInvite} onClose={() => setPartyInvite(null)} title="دعوت به پارتی" footer={<><Button variant="primary" disabled={!partyInvite?.userId} onClick={() => run(async () => { await api(`/parties/${partyInvite!.id}/invite`, { body: { userId: partyInvite!.userId } }); setPartyInvite(null); }, "دعوت‌نامه ارسال شد.")}>ارسال</Button><Button variant="ghost" onClick={() => setPartyInvite(null)}>انصراف</Button></>}>
        <Field label="دوست"><select className="input" value={partyInvite?.userId ?? ""} onChange={(e) => setPartyInvite((s) => s && { ...s, userId: e.target.value })}><option value="">انتخاب دوست…</option>{f.data?.friends.map((p) => <option key={p.id} value={p.id}>{p.displayName}</option>)}</select></Field>
      </Modal>
      <Modal open={!!partyRoom} onClose={() => setPartyRoom(null)} title="اتاق مطالعه پارتی" footer={<><Button variant="primary" onClick={() => run(async () => { const r = await api<{ roomId: string }>(`/parties/${partyRoom!.id}/room`, { body: { environment: partyRoom!.env } }); router.push(`/rooms/${r.roomId}`); })}>ساخت و ورود</Button><Button variant="ghost" onClick={() => setPartyRoom(null)}>انصراف</Button></>}>
        <Field label="محیط"><select className="input" value={partyRoom?.env} onChange={(e) => setPartyRoom((s) => s && { ...s, env: e.target.value })}>{ENV_IDS.filter((id) => me.user.level >= ENV_META[id].unlockLevel).map((id) => <option key={id} value={id}>{ENV_META[id].name}</option>)}</select></Field>
        <p className="hint mt-2">همه اعضای پارتی اعلان دریافت می‌کنند و می‌توانند وارد شوند.</p>
      </Modal>
    </>
  );
}
