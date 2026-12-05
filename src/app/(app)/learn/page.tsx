"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useApp } from "@/components/app-provider";
import { Icon } from "@/components/icons";
import { Badge, Button, Card, Empty, Field, Modal, PageHeader, Progress, Skeleton, Switch, Tabs, useToast } from "@/components/ui";
import { api, useApi } from "@/lib/client/api";
import { dateFa, fa } from "@/lib/client/format";
import { CLOTH_COLORS, WEEKDAYS_FA } from "@/lib/shared/catalog";

type Subj = { id: string; name: string; color: string; focusMinutes: number; cards: number; topics: { id: string; name: string; difficult: boolean; needsReview: boolean; understanding: number }[] };
type TabKey = "review" | "cards" | "subjects" | "goals" | "plan" | "notes";
const useSubjects = () => useApi<{ items: Subj[] }>("/subjects");

function SubjectSelect({ subjects, value, onChange, label = "موضوع" }: { subjects: Subj[]; value: string; onChange: (v: string) => void; label?: string }) {
  return <Field label={label}><select className="input" value={value} onChange={(e) => onChange(e.target.value)}><option value="">بدون موضوع</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>;
}

/* ───────── Active recall review ───────── */
function Review() {
  const { refresh } = useApp();
  const toast = useToast();
  const due = useApi<{ items: any[]; totalDue: number }>("/cards/due");
  const [idx, setIdx] = useState(0);
  const [shown, setShown] = useState(false);
  const [recall, setRecall] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  if (due.loading) return <Skeleton className="h-64" />;
  const items = due.data?.items ?? [];
  const card = items[idx];
  if (!card) return <Empty icon="check" title={done ? `${fa(done)} کارت مرور شد` : "کارتی برای مرور نیست"} text="مرور فاصله‌دار یعنی هر کارت دقیقاً در زمانی تکرار شود که در آستانه فراموشی است. کارت جدید بسازید یا بعداً برگردید." action={<Button onClick={() => { setIdx(0); setDone(0); void due.reload(); }}>بروزرسانی</Button>} />;
  const rate = async (rating: number) => {
    setBusy(true);
    try {
      await api(`/cards/${card.id}/review`, { body: { rating, selfExplanation: recall.trim() || undefined } });
      setDone((d) => d + 1); setIdx((i) => i + 1); setShown(false); setRecall(""); void refresh();
    } catch (e) { toast((e as Error).message, "bad"); }
    setBusy(false);
  };
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center justify-between text-sm text-mute"><span>کارت <span className="num">{fa(idx + 1)}</span> از <span className="num">{fa(items.length)}</span>{due.data!.totalDue > items.length && ` (${fa(due.data!.totalDue)} موعددار)`}</span>{card.difficult && <Badge tone="bad">دشوار</Badge>}</div>
      <Progress value={idx / items.length} tone="growth" label="پیشرفت مرور" />
      <Card className="space-y-5 !py-8 text-center">
        <p className="eyebrow">پرسش</p><p className="whitespace-pre-wrap text-xl leading-9">{card.front}</p>
        {!shown ? (
          <div className="mx-auto max-w-md space-y-3 text-start">
            <Field label="پیش از دیدن پاسخ، آن را با کلمات خودتان بنویسید (خودتوضیحی)" hint="اختیاری — بازیابی فعال از حافظه، یادگیری را مؤثرتر می‌کند."><textarea className="input min-h-20" maxLength={600} value={recall} onChange={(e) => setRecall(e.target.value)} /></Field>
            <Button variant="primary" className="w-full" onClick={() => setShown(true)}>نمایش پاسخ</Button>
          </div>
        ) : (
          <div className="space-y-5"><hr className="divider" /><p className="eyebrow">پاسخ</p><p className="whitespace-pre-wrap text-lg leading-8 text-accent">{card.back}</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[{ r: 1, l: "دوباره", c: "btn-danger" }, { r: 2, l: "سخت", c: "" }, { r: 3, l: "خوب", c: "btn-primary" }, { r: 4, l: "آسان", c: "" }].map((b) => <button key={b.r} disabled={busy} onClick={() => rate(b.r)} className={`btn btn-lg ${b.c}`}>{b.l}</button>)}
            </div></div>
        )}
      </Card>
    </div>
  );
}

/* ───────── Cards ───────── */
function Cards() {
  const toast = useToast();
  const subs = useSubjects();
  const cards = useApi<{ items: any[] }>("/cards");
  const [f, setF] = useState({ front: "", back: "", subjectId: "", topicId: "", difficult: false });
  const [open, setOpen] = useState(false);
  const sub = subs.data?.items.find((s) => s.id === f.subjectId);
  const save = async () => {
    try { await api("/cards", { body: { ...f, subjectId: f.subjectId || null, topicId: f.topicId || null } }); setF({ ...f, front: "", back: "" }); await cards.reload(); toast("کارت ساخته شد.", "ok"); }
    catch (e) { toast((e as Error).message, "bad"); }
  };
  return (
    <>
      <div className="mb-4 flex justify-between"><p className="text-sm text-mute">زمان‌بندی مرور بر پایه الگوریتم SM-2 است و در تنظیمات قابل تغییر است.</p><Button variant="primary" icon="plus" onClick={() => setOpen(true)}>کارت جدید</Button></div>
      {cards.loading ? <Skeleton className="h-40" /> : !cards.data?.items.length ? <Empty icon="cards" title="هنوز کارتی ندارید" text="پرسش‌هایی بسازید که پاسخشان را باید از حافظه بازیابی کنید." /> : (
        <div className="grid gap-3 sm:grid-cols-2">{cards.data.items.map((c) => (
          <Card key={c.id} className="!p-4"><p className="mb-1 line-clamp-2 font-medium">{c.front}</p><p className="mb-3 line-clamp-2 text-sm text-mute">{c.back}</p>
            <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex flex-wrap gap-1.5">{c.subject && <Badge>{c.subject}</Badge>}<Badge tone={new Date(c.dueAt) <= new Date() ? "growth" : "default"}>{new Date(c.dueAt) <= new Date() ? "موعددار" : `مرور: ${dateFa(c.dueAt)}`}</Badge></div>
              <div className="flex"><Button size="sm" variant="ghost" aria-label="علامت دشوار" icon="flag" className={c.difficult ? "!text-bad" : ""} onClick={async () => { await api(`/cards/${c.id}`, { method: "PATCH", body: { difficult: !c.difficult } }); void cards.reload(); }} /><Button size="sm" variant="ghost" icon="trash" aria-label="حذف" onClick={async () => { await api(`/cards/${c.id}`, { method: "DELETE" }); void cards.reload(); }} /></div></div></Card>
        ))}</div>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="کارت جدید" footer={<><Button variant="primary" onClick={save}>ساخت کارت</Button><Button variant="ghost" onClick={() => setOpen(false)}>بستن</Button></>}>
        <div className="space-y-3">
          <Field label="پرسش"><textarea className="input min-h-20" maxLength={500} value={f.front} onChange={(e) => setF({ ...f, front: e.target.value })} /></Field>
          <Field label="پاسخ"><textarea className="input min-h-20" maxLength={1000} value={f.back} onChange={(e) => setF({ ...f, back: e.target.value })} /></Field>
          <SubjectSelect subjects={subs.data?.items ?? []} value={f.subjectId} onChange={(v) => setF({ ...f, subjectId: v, topicId: "" })} />
          {sub && !!sub.topics.length && <Field label="مبحث"><select className="input" value={f.topicId} onChange={(e) => setF({ ...f, topicId: e.target.value })}><option value="">بدون مبحث</option>{sub.topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>}
          <div className="flex items-center justify-between"><span className="text-sm">مبحث دشوار (در مرور اولویت دارد)</span><Switch label="دشوار" checked={f.difficult} onChange={(v) => setF({ ...f, difficult: v })} /></div>
        </div>
      </Modal>
    </>
  );
}

/* ───────── Subjects & topics ───────── */
function Subjects() {
  const toast = useToast();
  const subs = useSubjects();
  const [name, setName] = useState("");
  const [color, setColor] = useState(CLOTH_COLORS[0]);
  const [topic, setTopic] = useState<Record<string, string>>({});
  const run = async (fn: () => Promise<unknown>) => { try { await fn(); await subs.reload(); } catch (e) { toast((e as Error).message, "bad"); } };
  return (
    <>
      <Card className="mb-5"><form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api("/subjects", { body: { name, color } }); setName(""); }); }}>
        <Field label="موضوع جدید" className="min-w-48 flex-1"><input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="مثلاً: ریاضی ۲" /></Field>
        <div role="radiogroup" aria-label="رنگ" className="flex gap-1.5 pb-2.5">{CLOTH_COLORS.slice(0, 6).map((c) => <button key={c} role="radio" aria-checked={color === c} aria-label={c} type="button" onClick={() => setColor(c)} className={`h-6 w-6 rounded-full border-2 ${color === c ? "border-ink" : "border-transparent"}`} style={{ background: c }} />)}</div>
        <Button type="submit" variant="primary" disabled={!name.trim()}>افزودن</Button></form></Card>
      {subs.loading ? <Skeleton className="h-40" /> : !subs.data?.items.length ? <Empty icon="book" title="موضوعی ندارید" text="موضوع و مبحث‌ها پایه گزارش‌ها، جلسه‌ها و کارت‌ها هستند." /> : (
        <div className="grid gap-4 lg:grid-cols-2">{subs.data.items.map((s) => (
          <Card key={s.id}><div className="mb-3 flex items-center justify-between"><h3 className="flex items-center gap-2 font-semibold"><span className="h-3 w-3 rounded-sm" style={{ background: s.color }} />{s.name}</h3><div className="flex items-center gap-2 text-xs text-mute"><span className="num">{fa(s.focusMinutes)} دقیقه · {fa(s.cards)} کارت</span><Button size="sm" variant="ghost" icon="trash" aria-label={`حذف ${s.name}`} onClick={() => confirm("موضوع و مبحث‌هایش حذف شود؟") && run(() => api(`/subjects/${s.id}`, { method: "DELETE" }))} /></div></div>
            <ul className="mb-3 space-y-2">{s.topics.map((t) => (
              <li key={t.id} className="rounded-md border border-line p-2.5"><div className="flex items-center justify-between gap-2"><span className="text-sm">{t.name}</span>
                <div className="flex items-center gap-1"><button aria-pressed={t.difficult} onClick={() => run(() => api(`/topics/${t.id}`, { method: "PATCH", body: { difficult: !t.difficult } }))} className={`chip ${t.difficult ? "!border-bad/50 !text-bad" : ""}`}>دشوار</button><button aria-pressed={t.needsReview} onClick={() => run(() => api(`/topics/${t.id}`, { method: "PATCH", body: { needsReview: !t.needsReview } }))} className={`chip ${t.needsReview ? "!border-growth/50 !text-growth" : ""}`}>نیاز به مرور</button><Button size="sm" variant="ghost" icon="x" aria-label="حذف مبحث" onClick={() => run(() => api(`/topics/${t.id}`, { method: "DELETE" }))} /></div></div>
                <div className="mt-2 flex items-center gap-2 text-xs text-dim"><span>تسلط:</span>{[1, 2, 3, 4, 5].map((n) => <button key={n} aria-label={`تسلط ${n}`} onClick={() => run(() => api(`/topics/${t.id}`, { method: "PATCH", body: { understanding: n === t.understanding ? 0 : n } }))}><Icon name="star" size={15} className={n <= t.understanding ? "fill-reward text-reward" : "text-line-strong"} /></button>)}</div></li>
            ))}</ul>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const v = topic[s.id]; if (v?.trim()) void run(async () => { await api(`/subjects/${s.id}/topics`, { body: { name: v } }); setTopic({ ...topic, [s.id]: "" }); }); }}><input className="input !min-h-9" placeholder="مبحث جدید" aria-label={`مبحث جدید برای ${s.name}`} maxLength={80} value={topic[s.id] ?? ""} onChange={(e) => setTopic({ ...topic, [s.id]: e.target.value })} /><Button size="sm" type="submit" icon="plus" aria-label="افزودن مبحث" /></form></Card>
        ))}</div>
      )}
    </>
  );
}

/* ───────── Goals ───────── */
function Goals() {
  const toast = useToast();
  const subs = useSubjects();
  const goals = useApi<{ items: any[] }>("/goals");
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ title: "", kind: "daily", metric: "focus_minutes", target: 60, subjectId: "", days: 30 });
  const create = async () => {
    try { await api("/goals", { body: { ...f, subjectId: f.subjectId || null } }); setOpen(false); setF({ ...f, title: "" }); await goals.reload(); toast("هدف ساخته شد.", "ok"); } catch (e) { toast((e as Error).message, "bad"); }
  };
  const unit = (m: string) => (m === "focus_minutes" ? "دقیقه" : m === "sessions" ? "جلسه" : m === "reviews" ? "مرور" : "");
  return (
    <>
      <div className="mb-4 flex justify-between"><p className="text-sm text-mute">پیشرفت هدف‌ها از جلسه‌ها و مرورهای واقعی محاسبه می‌شود و با رسیدن به هدف، یک‌بار پاداش می‌گیرید.</p><Button variant="primary" icon="plus" onClick={() => setOpen(true)}>هدف جدید</Button></div>
      {goals.loading ? <Skeleton className="h-40" /> : !goals.data?.items.length ? <Empty icon="target" title="هدفی ندارید" text="مثلاً «۱۲۰ دقیقه تمرکز امروز» یا «۵ جلسه در این هفته»." /> : (
        <div className="grid gap-3 sm:grid-cols-2">{goals.data.items.map((g) => (
          <Card key={g.id} className={g.completedAt ? "!border-ok/30" : g.expired ? "opacity-60" : ""}>
            <div className="mb-2 flex items-start justify-between gap-2"><p className="font-medium">{g.title}</p><div className="flex shrink-0 gap-1">{g.completedAt ? <Badge tone="ok">کامل</Badge> : g.expired ? <Badge tone="bad">منقضی</Badge> : <Badge>{g.kind === "daily" ? "روزانه" : g.kind === "weekly" ? "هفتگی" : "بلندمدت"}</Badge>}</div></div>
            <Progress value={g.progress / g.target} tone={g.completedAt ? "ok" : "accent"} label={g.title} />
            <div className="mt-2 flex items-center justify-between text-xs text-mute"><span className="num">{fa(Math.min(g.progress, g.target))} از {fa(g.target)} {unit(g.metric)}{g.subject ? ` · ${g.subject}` : ""}</span>
              <span className="flex gap-1">{g.metric === "manual" && !g.completedAt && <Button size="sm" onClick={async () => { await api(`/goals/${g.id}/complete`, { body: {} }); void goals.reload(); }}>انجام شد</Button>}<Button size="sm" variant="ghost" icon="trash" aria-label="حذف" onClick={async () => { await api(`/goals/${g.id}`, { method: "DELETE" }); void goals.reload(); }} /></span></div>
          </Card>
        ))}</div>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="هدف جدید" footer={<><Button variant="primary" onClick={create}>ساخت هدف</Button><Button variant="ghost" onClick={() => setOpen(false)}>بستن</Button></>}>
        <div className="space-y-3">
          <Field label="عنوان"><input className="input" maxLength={100} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="بازه"><select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="daily">روزانه</option><option value="weekly">هفتگی</option><option value="long_term">بلندمدت</option></select></Field>
            <Field label="معیار"><select className="input" value={f.metric} onChange={(e) => setF({ ...f, metric: e.target.value, target: e.target.value === "manual" ? 1 : f.target })}><option value="focus_minutes">دقایق تمرکز</option><option value="sessions">تعداد جلسه</option><option value="reviews">تعداد مرور</option><option value="manual">دستی</option></select></Field>
            <Field label="مقدار هدف"><input className="input num" type="number" min={1} value={f.target} disabled={f.metric === "manual"} onChange={(e) => setF({ ...f, target: Math.max(1, Number(e.target.value) || 1) })} /></Field>
            {f.kind === "long_term" && <Field label="مهلت (روز)"><input className="input num" type="number" min={1} max={365} value={f.days} onChange={(e) => setF({ ...f, days: Math.max(1, Number(e.target.value) || 1) })} /></Field>}
          </div>
          {f.metric !== "reviews" && f.metric !== "manual" && <SubjectSelect subjects={subs.data?.items ?? []} value={f.subjectId} onChange={(v) => setF({ ...f, subjectId: v })} label="فقط برای موضوع (اختیاری)" />}
        </div>
      </Modal>
    </>
  );
}

/* ───────── Weekly plan ───────── */
function Plan() {
  const toast = useToast();
  const subs = useSubjects();
  const plan = useApi<{ today: number; items: any[] }>("/plan");
  const [f, setF] = useState({ weekday: 0, subjectId: "", minutes: 60, note: "" });
  const add = async () => { try { await api("/plan", { body: { ...f, subjectId: f.subjectId || null } }); setF({ ...f, note: "" }); await plan.reload(); } catch (e) { toast((e as Error).message, "bad"); } };
  return (
    <>
      <Card className="mb-5"><div className="grid items-end gap-3 sm:grid-cols-5">
        <Field label="روز"><select className="input" value={f.weekday} onChange={(e) => setF({ ...f, weekday: Number(e.target.value) })}>{WEEKDAYS_FA.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></Field>
        <SubjectSelect subjects={subs.data?.items ?? []} value={f.subjectId} onChange={(v) => setF({ ...f, subjectId: v })} />
        <Field label="دقیقه"><input className="input num" type="number" min={5} max={720} value={f.minutes} onChange={(e) => setF({ ...f, minutes: Number(e.target.value) || 5 })} /></Field>
        <Field label="یادداشت"><input className="input" maxLength={120} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        <Button variant="primary" onClick={add}>افزودن به برنامه</Button></div></Card>
      {plan.loading ? <Skeleton className="h-40" /> : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{WEEKDAYS_FA.map((d, i) => { const items = plan.data?.items.filter((p) => p.weekday === i) ?? [];
          return <Card key={d} className={`!p-4 ${plan.data?.today === i ? "!border-accent/50" : ""}`}><p className="mb-2 flex items-center justify-between text-sm font-semibold">{d}{plan.data?.today === i && <Badge tone="accent">امروز</Badge>}</p>
            {!items.length ? <p className="text-xs text-dim">—</p> : <ul className="space-y-2">{items.map((p) => <li key={p.id} className="flex items-start justify-between gap-1 text-sm"><div><p>{p.subject ?? "عمومی"} <span className="num text-xs text-mute">· {fa(p.minutes)}د</span></p>{p.note && <p className="text-xs text-dim">{p.note}</p>}</div><button aria-label="حذف" className="text-dim hover:text-bad" onClick={async () => { await api(`/plan/${p.id}`, { method: "DELETE" }); void plan.reload(); }}><Icon name="x" size={14} /></button></li>)}</ul>}</Card>; })}</div>
      )}
    </>
  );
}

/* ───────── Notes / self-explanation ───────── */
function Notes() {
  const toast = useToast();
  const subs = useSubjects();
  const notes = useApi<{ items: any[] }>("/notes");
  const [edit, setEdit] = useState<any | null>(null);
  const save = async () => {
    const b = { title: edit.title, body: edit.body, kind: edit.kind, subjectId: edit.subjectId || null, topicId: null };
    try { edit.id ? await api(`/notes/${edit.id}`, { method: "PUT", body: b }) : await api("/notes", { body: b }); setEdit(null); await notes.reload(); } catch (e) { toast((e as Error).message, "bad"); }
  };
  return (
    <>
      <div className="mb-4 flex justify-between"><p className="text-sm text-mute">«خودتوضیحی»: مبحث را بدون نگاه‌کردن به منبع، با زبان خودتان توضیح دهید و جاهای خالی را شناسایی کنید.</p><div className="flex gap-2"><Button icon="plus" onClick={() => setEdit({ title: "", body: "", kind: "explanation", subjectId: "" })}>خودتوضیحی</Button><Button variant="primary" icon="plus" onClick={() => setEdit({ title: "", body: "", kind: "note", subjectId: "" })}>یادداشت</Button></div></div>
      {notes.loading ? <Skeleton className="h-40" /> : !notes.data?.items.length ? <Empty icon="note" title="یادداشتی ندارید" /> : (
        <div className="grid gap-3 sm:grid-cols-2">{notes.data.items.map((n) => <Card key={n.id} className="!p-4"><button className="block w-full text-start" onClick={() => setEdit({ ...n, subjectId: n.subjectId ?? "" })}><div className="mb-1 flex items-center justify-between gap-2"><p className="truncate font-semibold">{n.title}</p><Badge tone={n.kind === "explanation" ? "growth" : "default"}>{n.kind === "explanation" ? "خودتوضیحی" : "یادداشت"}</Badge></div><p className="line-clamp-3 whitespace-pre-wrap text-sm text-mute">{n.body || "—"}</p><p className="mt-2 text-xs text-dim">{n.subject ? `${n.subject} · ` : ""}{dateFa(n.updatedAt)}</p></button></Card>)}</div>
      )}
      <Modal wide open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? "ویرایش" : edit?.kind === "explanation" ? "خودتوضیحی جدید" : "یادداشت جدید"}
        footer={<><Button variant="primary" onClick={save}>ذخیره</Button>{edit?.id && <Button variant="danger" onClick={async () => { await api(`/notes/${edit.id}`, { method: "DELETE" }); setEdit(null); void notes.reload(); }}>حذف</Button>}<Button variant="ghost" onClick={() => setEdit(null)}>بستن</Button></>}>
        {edit && <div className="space-y-3"><Field label="عنوان"><input className="input" maxLength={100} value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></Field>
          <SubjectSelect subjects={subs.data?.items ?? []} value={edit.subjectId} onChange={(v) => setEdit({ ...edit, subjectId: v })} />
          <Field label={edit.kind === "explanation" ? "توضیح شما (بدون نگاه به منبع)" : "متن"}><textarea className="input min-h-48" maxLength={20000} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} /></Field></div>}
      </Modal>
    </>
  );
}

function LearnInner() {
  const sp = useSearchParams();
  const router = useRouter();
  const { me } = useApp();
  const tab = (sp.get("tab") as TabKey) || "review";
  const set = (k: TabKey) => router.replace(`/learn?tab=${k}`, { scroll: false });
  return (
    <>
      <PageHeader title="یادگیری" sub="موضوع‌ها، هدف‌ها، برنامه هفتگی، یادداشت‌ها و مرور فاصله‌دار با بازیابی فعال." />
      <Tabs<TabKey> value={tab} onChange={set} tabs={[{ key: "review", label: "مرور", badge: me.dueCards }, { key: "cards", label: "فلش‌کارت‌ها" }, { key: "subjects", label: "موضوع‌ها و مبحث‌ها" }, { key: "goals", label: "اهداف" }, { key: "plan", label: "برنامه هفتگی" }, { key: "notes", label: "یادداشت‌ها" }]} />
      {tab === "review" && <Review />}{tab === "cards" && <Cards />}{tab === "subjects" && <Subjects />}{tab === "goals" && <Goals />}{tab === "plan" && <Plan />}{tab === "notes" && <Notes />}
    </>
  );
}
export default function LearnPage() { return <Suspense><LearnInner /></Suspense>; }
