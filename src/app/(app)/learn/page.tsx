"use client";
import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useApp } from "@/components/app-provider";
import { Icon } from "@/components/icons";
import { Badge, Button, Card, Empty, Field, Modal, PageHeader, Progress, Skeleton, Switch, Tabs, useToast } from "@/components/ui";
import { api, useApi } from "@/lib/client/api";
import { dateFa, fa } from "@/lib/client/format";
import { CLOTH_COLORS, WEEKDAYS_FA } from "@/lib/shared/catalog";

type Subj = { id: string; name: string; color: string; focusMinutes: number; cards: number; topics: { id: string; name: string; difficult: boolean; needsReview: boolean; understanding: number }[] };
type TabKey = "plan" | "review" | "cards" | "subjects" | "goals" | "notes";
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

/* ───────── Study plan workspace (reference: Learning & Study Planning) ───────── */
const DAY_SHORT = ["شن", "یک", "دو", "سه", "چه", "پن", "جم"];
interface PlanRow { id: string; weekday: number; subject: string | null; color: string | null; minutes: number; doneMinutes: number | null; note: string }

function LiveTimer({ s }: { s: { status: string; plannedSeconds: number | null; elapsedMs: number } }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (s.status !== "running") return;
    const t = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [s.status]);
  const left = s.plannedSeconds ? Math.max(0, s.plannedSeconds - s.elapsedMs / 1000 - tick) : s.elapsedMs / 1000 + tick;
  const mmss = `${String(Math.floor(left / 60)).padStart(2, "0")}:${String(Math.floor(left % 60)).padStart(2, "0")}`;
  return <p className="timer-readout ltr" role="timer" aria-live="off">{mmss}</p>;
}

function StudyPlan({ onOpenTab }: { onOpenTab: (t: TabKey) => void }) {
  const { me } = useApp();
  const toast = useToast();
  const subs = useSubjects();
  const plan = useApi<{ today: number; items: PlanRow[] }>("/plan", { interval: 60000 });
  const stats = useApi<any>("/stats", { interval: 60000 });
  const active = useApi<{ session: { id: string; kind: string; status: string; plannedSeconds: number | null; elapsedMs: number; intention: string } | null }>("/focus/active", { interval: 20000 });
  const [picked, setPicked] = useState<number | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [draft, setDraft] = useState({ note: "", subjectId: "", minutes: 25 });
  const [busy, setBusy] = useState(false);
  const [addOpen, setAddOpen] = useState(false);

  const today = plan.data?.today ?? 0;
  const day = picked ?? today;
  const items = plan.data?.items ?? [];
  const subjects = subs.data?.items ?? [];
  const dayItems = items.filter((p) => p.weekday === day);
  const dayMinutes = dayItems.reduce((a, p) => a + p.minutes, 0);
  const dayDone = dayItems.reduce((a, p) => a + Math.min(p.minutes, p.doneMinutes ?? 0), 0);
  const weekMinutes = items.reduce((a, p) => a + p.minutes, 0);
  const weekDone = items.reduce((a, p) => a + Math.min(p.minutes, p.doneMinutes ?? 0), 0);
  const legend = [...new Map(items.map((p) => [p.subject ?? "عمومی", p.color ?? "var(--color-accent)"])).entries()].slice(0, 5);
  const dates = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() + (i - today));
    return d;
  });
  const session = active.data?.session ?? null;

  const add = async (auto?: { weekday: number; minutes: number; subjectId: string; note: string }) => {
    const body = auto ?? { weekday: day, minutes: draft.minutes, subjectId: draft.subjectId || "", note: draft.note.trim() };
    if (!auto && !body.note && !body.subjectId) { toast("عنوان یا موضوع جلسه را مشخص کنید.", "bad"); return; }
    setBusy(true);
    try {
      await api("/plan", { body: { weekday: body.weekday, minutes: body.minutes, subjectId: body.subjectId || null, note: body.note } });
      if (!auto) setDraft({ ...draft, note: "" });
      await plan.reload();
      toast("جلسه به برنامه اضافه شد.", "ok");
    } catch (e) { toast((e as Error).message, "bad"); }
    setBusy(false);
  };
  const remove = async (id: string) => {
    try { await api(`/plan/${id}`, { method: "DELETE" }); await plan.reload(); } catch (e) { toast((e as Error).message, "bad"); }
  };

  /* Rule-based planner hint — transparent, no hidden model. */
  const hint = useMemo(() => {
    const due = me.dueCards;
    const emptyDay = [1, 2, 3, 4, 5, 6].map((d) => (today + d) % 7).find((d) => !items.some((p) => p.weekday === d));
    if (due > 0) {
      const target = [...subjects].sort((a, b) => b.cards - a.cards)[0];
      return {
        tag: "مرور فاصله‌دار",
        title: `${fa(due)} کارت امروز موعد مرور دارند`,
        body: target ? `بر اساس الگوریتم SM-2، تثبیت حافظه برای «${target.name}» فردا گران‌تر تمام می‌شود. یک جلسه ۲۵ دقیقه‌ای مرور فعال امروز اضافه کنیم؟` : "یک جلسه ۲۵ دقیقه‌ای مرور فعال امروز اضافه کنیم؟",
        subjectId: target?.id ?? "",
        onApply: () => add({ weekday: today, minutes: 25, subjectId: target?.id ?? "", note: "مرور فاصله‌دار" }),
        applyLabel: "افزودن به برنامه",
      };
    }
    if (emptyDay !== undefined && emptyDay !== today && subjects.length) {
      const target = [...subjects].sort((a, b) => b.cards - a.cards)[0];
      return {
        tag: "تعادل برنامه",
        title: `${WEEKDAYS_FA[emptyDay]} هنوز جلسه‌ای ندارد`,
        body: `برای «${target.name}» یک جلسه ۳۰ دقیقه‌ای در این روز بگذاریم تا برنامه هفته یکنواخت بماند؟`,
        subjectId: target.id,
        onApply: () => add({ weekday: emptyDay, minutes: 30, subjectId: target.id, note: "جلسه پیشنهادی" }),
        applyLabel: "افزودن به برنامه",
      };
    }
    return {
      tag: "برنامه متعادل",
      title: "برنامه این هفته کامل است",
      body: "همه روزها جلسه دارند و کارت موعدداری نمانده. یک جلسه تمرکز آزاد برای جمع‌بندی پیشنهاد می‌شود.",
      subjectId: "",
      onApply: () => onOpenTab("review"),
      applyLabel: "شروع مرور",
    };
  }, [me.dueCards, items, subjects, today]); // eslint-disable-line react-hooks/exhaustive-deps

  const quickTabs: { key: TabKey; label: string; icon: "cards" | "target" | "note"; badge?: number }[] = [
    { key: "review", label: "مرور", icon: "cards", badge: me.dueCards },
    { key: "goals", label: "اهداف", icon: "target" },
    { key: "notes", label: "یادداشت", icon: "note" },
  ];

  return (
    <>
      {/* Mobile: one screen */}
      <div className="m-page lg:hidden">
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10.5px] text-dim">{dateFa(dates[0], { day: "numeric", month: "short" })} — {dateFa(dates[6], { day: "numeric", month: "short" })}</p>
            <h2 className="tech truncate text-[19px] font-semibold leading-snug text-ink">برنامه مطالعه</h2>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {picked !== null && picked !== today && <button type="button" className="chip !h-8 !border-line !bg-raised" onClick={() => setPicked(null)}>امروز</button>}
            <button type="button" className="m-icon-btn !h-8 !w-8" onClick={() => setAddOpen(true)} aria-label="افزودن جلسه"><Icon name="plus" size={16} /></button>
          </div>
        </div>

        <div className="m-card p-2.5">
          <div className="week-grid" role="tablist" aria-label="روزهای هفته">
            {dates.map((d, i) => {
              const cellItems = items.filter((p) => p.weekday === i);
              const doneAll = i === today && cellItems.length > 0 && cellItems.every((p) => (p.doneMinutes ?? 0) >= p.minutes);
              return (
                <button key={i} type="button" role="tab" aria-selected={day === i} className="day-cell !gap-1 !py-1.5" onClick={() => setPicked(i)} aria-label={WEEKDAYS_FA[i]}>
                  <span className="day-letter">{DAY_SHORT[i]}</span>
                  <span className="day-num">{dateFa(d, { day: "numeric" })}</span>
                  {doneAll ? (
                    <span className="day-tag !bg-ok/15 !px-1 !text-ok">✓</span>
                  ) : cellItems.length ? (
                    <span className="day-dots">{cellItems.slice(0, 3).map((p) => <span key={p.id} className="dot" style={{ background: p.color ?? "var(--color-accent)" }} />)}</span>
                  ) : (
                    <span className="day-dots"><span className="h-1 w-1 rounded-full bg-line-strong" /></span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {!dismissed && !plan.loading && !subs.loading && (
          <div className="m-card flex items-center gap-2 px-2.5 py-2">
            <span className="ai-icon !h-6 !w-6 shrink-0" aria-hidden="true"><Icon name="target" size={13} /></span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[11.5px] font-medium text-ink">{hint.title}</p>
              <p className="truncate text-[10px] text-dim">{hint.tag}</p>
            </div>
            <button type="button" className="btn btn-primary btn-sm !h-7 shrink-0 !px-2 !text-[10.5px]" disabled={busy} onClick={() => void hint.onApply()}>اعمال</button>
            <button type="button" className="shrink-0 text-dim" onClick={() => setDismissed(true)} aria-label="بستن پیشنهاد"><Icon name="x" size={14} /></button>
          </div>
        )}

        <div className="m-card m-grow flex min-h-0 flex-col p-2.5">
          <div className="mb-1.5 flex shrink-0 items-center justify-between gap-2">
            <h2 className="section-title">جلسات {day === today ? "امروز" : WEEKDAYS_FA[day]}</h2>
            <span className="text-[10.5px] text-dim"><span className="num">{fa(dayItems.length)}</span> جلسه · <span className="num">{fa(dayMinutes)}</span> دقیقه</span>
          </div>
          {plan.loading ? <Skeleton className="h-20" /> : !dayItems.length ? (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 text-center">
              <p className="text-xs text-mute">برای این روز جلسه‌ای نیست.</p>
              <button type="button" className="btn btn-sm btn-outline" onClick={() => setAddOpen(true)}><Icon name="plus" size={13} />افزودن جلسه</button>
            </div>
          ) : (
            <ul className="m-scroll min-h-0 flex-1 space-y-1.5">
              {dayItems.map((p) => {
                const done = day === today && (p.doneMinutes ?? 0) >= p.minutes;
                const current = day === today && (p.doneMinutes ?? 0) > 0 && !done;
                return (
                  <li key={p.id} className="m-tile flex items-center gap-2 px-2.5 py-2">
                    <span className="h-8 w-1 shrink-0 rounded-full" style={{ background: p.color ?? "var(--color-accent)" }} />
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-[12px] font-medium ${done ? "text-mute line-through" : "text-ink"}`}>{p.note || p.subject || "جلسه مطالعه"}</span>
                      <span className="block truncate text-[10px] text-dim">{p.subject ?? "عمومی"} · {fa(p.minutes)} دقیقه{current ? " · در حال انجام" : ""}</span>
                    </span>
                    <Link href="/focus" className="focus-trigger !h-7 !w-7 shrink-0" aria-label="شروع تمرکز"><Icon name="play" size={12} /></Link>
                    <button type="button" onClick={() => remove(p.id)} className="grid h-7 w-6 shrink-0 place-items-center rounded-lg text-dim active:text-bad" aria-label="حذف جلسه"><Icon name="x" size={13} /></button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="grid shrink-0 grid-cols-3 gap-2">
          {quickTabs.map((q) => (
            <button key={q.key} type="button" onClick={() => onOpenTab(q.key)} className="m-tile flex items-center justify-center gap-1.5 py-2 text-[11px] text-ink">
              <Icon name={q.icon} size={14} className="text-mute" />{q.label}
              {!!q.badge && <span className="num rounded-full bg-reward/15 px-1.5 text-[9.5px] text-reward">{fa(q.badge)}</span>}
            </button>
          ))}
        </div>
      </div>

      {/* Desktop */}
      <div className="hidden lg:block">

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="section-title !text-[17px]">برنامه هفته</h2>
          <p className="mt-0.5 text-[11.5px] text-mute">
            {dateFa(dates[0], { day: "numeric", month: "short" })} — {dateFa(dates[6], { day: "numeric", month: "short" })}
            <span className="mx-1.5 text-line-strong">·</span>
            <span className="tech">{fa(items.length)} جلسه · {fa(weekMinutes)} دقیقه</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          {picked !== null && picked !== today && <button type="button" className="btn btn-sm" onClick={() => setPicked(null)}>امروز</button>}
          <Link href="/focus" className="btn btn-primary btn-sm"><Icon name="play" size={13} />شروع تمرکز</Link>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        {/* Main column */}
        <div className="min-w-0 space-y-4">
          {/* Weekly schedule */}
          <div className="m-card p-4 sm:p-5">
            <div className="mb-3 flex items-start justify-between gap-2">
              <div>
                <h2 className="section-title">برنامه هفتگی</h2>
                <p className="mt-0.5 text-[11.5px] text-mute">{WEEKDAYS_FA[day]} · {dateFa(dates[day], { day: "numeric", month: "long" })}</p>
              </div>
              <span className="chip !border-transparent !bg-accent/12 !text-accent">{fa(Math.round((weekDone / Math.max(1, weekMinutes)) * 100))}٪ هفته</span>
            </div>

            {plan.loading ? <Skeleton className="h-24" /> : (
              <>
                <div className="week-grid" role="tablist" aria-label="روزهای هفته">
                  {dates.map((d, i) => {
                    const cellItems = items.filter((p) => p.weekday === i);
                    const cellMinutes = cellItems.reduce((a, p) => a + p.minutes, 0);
                    const doneAll = i === today && cellItems.length > 0 && cellItems.every((p) => (p.doneMinutes ?? 0) >= p.minutes);
                    return (
                      <button key={i} type="button" role="tab" aria-selected={day === i} className="day-cell" onClick={() => setPicked(i)} aria-label={`${WEEKDAYS_FA[i]} ${fa(cellMinutes)} دقیقه`}>
                        <span className="day-letter">{DAY_SHORT[i]}</span>
                        <span className="day-num">{dateFa(d, { day: "numeric" })}</span>
                        {doneAll ? (
                          <span className="day-tag !bg-ok/15 !text-ok">انجام</span>
                        ) : i === today ? (
                          <span className="day-tag">امروز</span>
                        ) : cellItems.length ? (
                          <span className="day-dots">
                            {cellItems.slice(0, 3).map((p) => <span key={p.id} className="dot" style={{ background: p.color ?? "var(--color-accent)" }} />)}
                          </span>
                        ) : (
                          <span className="day-tag !bg-line/40 !text-dim">—</span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line pt-3">
                  {legend.length ? legend.map(([name, color]) => (
                    <span key={name} className="legend-item"><span className="dot" style={{ background: color }} />{name}</span>
                  )) : <span className="legend-item"><span className="dot bg-dim" />هنوز برنامه‌ای ثبت نشده</span>}
                </div>
              </>
            )}
          </div>

          {/* Sessions of the selected day */}
          <div className="m-card p-4 sm:p-5">
            <div className="mb-3 flex items-start justify-between gap-2">
              <div>
                <h2 className="section-title">جلسات {day === today ? "امروز" : WEEKDAYS_FA[day]}</h2>
                <p className="mt-0.5 text-[11.5px] text-mute"><span className="num">{fa(dayItems.length)}</span> جلسه · <span className="num">{fa(dayMinutes)}</span> دقیقه {day === today && dayDone > 0 ? `· ${fa(dayDone)} دقیقه انجام شده` : ""}</p>
              </div>
            </div>

            <form
              className="mb-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto]"
              onSubmit={(e) => { e.preventDefault(); void add(); }}
            >
              <input className="input !h-10" placeholder="موضوع یا فصل…" aria-label="عنوان جلسه" maxLength={120} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
              <select className="input !h-10 sm:w-40" aria-label="موضوع" value={draft.subjectId} onChange={(e) => setDraft({ ...draft, subjectId: e.target.value })}>
                <option value="">بدون موضوع</option>
                {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <input className="input num !h-10 sm:w-20" type="number" min={5} max={720} aria-label="دقیقه" value={draft.minutes} onChange={(e) => setDraft({ ...draft, minutes: Math.max(5, Math.min(720, Number(e.target.value) || 5)) })} />
              <Button type="submit" variant="primary" loading={busy} className="!h-10">افزودن</Button>
            </form>

            <div className="mb-3 flex flex-wrap gap-1.5">
              {[25, 50, 90].map((m) => (
                <button key={m} type="button" onClick={() => setDraft({ ...draft, minutes: m })} aria-pressed={draft.minutes === m} className={`chip ${draft.minutes === m ? "!border-accent/60 !bg-accent/12 !text-accent" : ""}`}>{fa(m)} دقیقه</button>
              ))}
            </div>

            {plan.loading ? <Skeleton className="h-28" /> : !dayItems.length ? (
              <Empty icon="calendar" title="برای این روز جلسه‌ای نیست" text="با فرم بالا یک جلسه اضافه کنید یا از پیشنهاد برنامه‌ریز استفاده کنید." />
            ) : (
              <div className="session-well !border-line/60 !bg-bg/60">
                {dayItems.map((p) => {
                  const done = p.doneMinutes ?? 0;
                  const complete = day === today && done >= p.minutes;
                  const current = day === today && done > 0 && !complete;
                  return (
                    <div key={p.id} className={`session-row ${current ? "current" : ""}`}>
                      <span aria-hidden="true" className="h-8 w-1 shrink-0 rounded-full" style={{ background: p.color ?? "var(--color-accent)" }} />
                      <div className="min-w-0 flex-1">
                        <p className={`session-title ${complete ? "text-mute line-through" : ""}`}>{p.note || p.subject || "جلسه مطالعه"}</p>
                        <p className="session-meta">{p.subject ?? "عمومی"} · <span className="num">{fa(p.minutes)}</span> دقیقه{day === today && done > 0 ? ` · ${fa(done)} انجام شده` : ""}</p>
                      </div>
                      <span className={`hidden shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] xs:inline ${complete ? "bg-ok/12 text-ok" : current ? "bg-growth/14 text-growth" : "bg-accent/12 text-accent"}`}>
                        {complete ? "انجام شد" : current ? "در حال انجام" : "برنامه"}
                      </span>
                      <Link href="/focus" className="focus-trigger" aria-label={`شروع تمرکز برای ${p.note || p.subject}`}><Icon name="play" size={13} /></Link>
                      <button type="button" onClick={() => remove(p.id)} className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-dim hover:bg-bad/10 hover:text-bad" aria-label="حذف جلسه"><Icon name="x" size={14} /></button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Weekly progress (mobile position mirrors the reference rail) */}
          <div className="m-card p-4 sm:p-5">
            <div className="section-head !mb-3">
              <h2 className="section-title">پیشرفت هفته</h2>
              <Link href="/stats" className="section-link !min-h-0 !px-0">جزئیات<Icon name="chevron" size={13} /></Link>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="stat-cell !border-line !bg-raised/60">
                <span className="stat-label"><Icon name="check" size={13} />جلسات کامل</span>
                <span className="stat-value">{fa(stats.data?.sessions.completed ?? 0)}</span>
              </div>
              <div className="stat-cell !border-line !bg-raised/60">
                <span className="stat-label"><Icon name="clock" size={13} />زمان مطالعه</span>
                <span className="stat-value">{fa(Math.round((stats.data?.focus.weekSeconds ?? 0) / 60))}<span className="stat-unit">دقیقه</span></span>
              </div>
              <div className="stat-cell !border-line !bg-raised/60">
                <span className="stat-label"><Icon name="cards" size={13} />مرور ۱۴ روز</span>
                <span className="stat-value">{fa(stats.data?.reviews.last14 ?? 0)}</span>
              </div>
              <div className="stat-cell !border-line !bg-raised/60">
                <span className="stat-label"><Icon name="flame" size={13} />ثبات</span>
                <span className="stat-value">{fa(Math.round((stats.data?.consistency.ratio ?? 0) * 100))}<span className="stat-unit">٪</span></span>
              </div>
            </div>
          </div>
        </div>

        {/* Right rail */}
        <aside className="min-w-0 space-y-4">
          {/* Focus center mini timer */}
          <div className="m-card p-4">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <h2 className="section-title">مرکز تمرکز</h2>
              <span className={`pill ${session ? "!border-growth/40 !text-growth" : "!border-accent/30 !text-accent"}`}>{session ? (session.status === "running" ? "در حال اجرا" : "متوقف") : "آماده"}</span>
            </div>
            <div className="timer-display !border-line/60">
              {session ? <LiveTimer key={`${session.id}:${session.elapsedMs}:${session.status}`} s={session} /> : <p className="timer-readout ltr">25:00</p>}
              <p className="timer-label">{session?.intention || (session ? "جلسه جاری" : "پومودورو · ۲۵ دقیقه تمرکز")}</p>
            </div>
            <div className="mt-2.5 grid grid-cols-[1fr_auto] gap-2">
              <Link href="/focus" className="btn btn-primary">{session ? "بازگشت به جلسه" : "شروع تمرکز"}</Link>
              <Link href="/stats" className="btn btn-icon" aria-label="آمار تمرکز"><Icon name="chart" size={15} /></Link>
            </div>
          </div>

          {/* Planner hint */}
          {!dismissed && !plan.loading && !subs.loading && (
            <div className="ai-card !gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="ai-icon" aria-hidden="true"><Icon name="target" size={15} /></span>
                  <span className="text-[13px] font-semibold">برنامه‌ریز</span>
                </div>
                <span className="pill !border-transparent !bg-growth/10 !px-2 !text-[10px] !text-growth">قاعده‌بنیاد</span>
              </div>
              <div className="ai-notch">
                <strong className="text-ink">{hint.tag}:</strong> {hint.title}
                <span className="mt-1 block text-[11px] text-dim">{hint.body}</span>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" className="btn btn-primary btn-sm flex-1" disabled={busy} onClick={() => void hint.onApply()}>{hint.applyLabel}</button>
                <button type="button" className="btn btn-sm" onClick={() => setDismissed(true)}>بستن</button>
              </div>
            </div>
          )}

          {/* Subject progress */}
          <div className="m-card p-4">
            <div className="section-head !mb-2.5">
              <h2 className="section-title">موضوع‌های فعال</h2>
              <button type="button" className="section-link !min-h-0 !px-0" onClick={() => onOpenTab("subjects")}>مدیریت<Icon name="chevron" size={13} /></button>
            </div>
            {subs.loading ? <Skeleton className="h-20" /> : !subjects.length ? (
              <p className="text-xs text-mute">با ساختن موضوع، پیشرفت جلسه‌ها و کارت‌ها تفکیک می‌شود.</p>
            ) : (
              <div className="space-y-2.5">
                {subjects.slice(0, 4).map((s) => {
                  const planned = items.filter((p) => p.subject === s.name).reduce((a, p) => a + p.minutes, 0);
                  const pct = Math.min(100, weekMinutes ? Math.round((planned / weekMinutes) * 100) : 0);
                  return (
                    <div key={s.id}>
                      <div className="mb-1 flex items-center justify-between gap-2 text-[11.5px]">
                        <span className="flex min-w-0 items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: s.color }} /><span className="truncate text-ink">{s.name}</span></span>
                        <span className="tech shrink-0 text-dim">{fa(planned)}m</span>
                      </div>
                      <div className="h-1 w-full overflow-hidden rounded-full bg-bg"><div className="h-full rounded-full" style={{ width: `${pct}%`, background: s.color }} /></div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Cross links */}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => onOpenTab("review")} className="m-tile flex items-center gap-2 p-3 text-[12.5px] text-ink"><Icon name="cards" size={16} className="text-growth" />مرور کارت‌ها{me.dueCards > 0 && <span className="num mr-auto rounded-full bg-reward/15 px-1.5 text-[10px] text-reward">{fa(me.dueCards)}</span>}</button>
            <button type="button" onClick={() => onOpenTab("goals")} className="m-tile flex items-center gap-2 p-3 text-[12.5px] text-ink"><Icon name="target" size={16} className="text-reward" />اهداف</button>
            <button type="button" onClick={() => onOpenTab("notes")} className="m-tile flex items-center gap-2 p-3 text-[12.5px] text-ink"><Icon name="note" size={16} className="text-accent" />یادداشت‌ها</button>
            <button type="button" onClick={() => onOpenTab("cards")} className="m-tile flex items-center gap-2 p-3 text-[12.5px] text-ink"><Icon name="book" size={16} className="text-mute" />فلش‌کارت‌ها</button>
          </div>
        </aside>
      </div>
    
      </div>

      <QuickAdd open={addOpen} onClose={() => setAddOpen(false)} draft={draft} setDraft={setDraft} subjects={subjects} busy={busy} onSubmit={() => { setAddOpen(false); void add(); }} />
    </>
  );
}

/* Mobile quick-add sheet (used by the planner view) */
function QuickAdd({ open, onClose, draft, setDraft, subjects, busy, onSubmit }: {
  open: boolean; onClose: () => void; subjects: { id: string; name: string }[];
  draft: { note: string; subjectId: string; minutes: number }; setDraft: (d: { note: string; subjectId: string; minutes: number }) => void;
  busy: boolean; onSubmit: () => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title="جلسه جدید" footer={<><Button variant="primary" loading={busy} onClick={onSubmit}>افزودن به برنامه</Button><Button variant="ghost" onClick={onClose}>بستن</Button></>}>
      <div className="space-y-3">
        <Field label="موضوع یا فصل"><input className="input" maxLength={120} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} placeholder="مثلاً: مشتق — تمرین فصل ۳" /></Field>
        <Field label="درس">
          <select className="input" value={draft.subjectId} onChange={(e) => setDraft({ ...draft, subjectId: e.target.value })}>
            <option value="">بدون موضوع</option>
            {subjects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </Field>
        <Field label="مدت (دقیقه)"><input className="input num" type="number" min={5} max={720} value={draft.minutes} onChange={(e) => setDraft({ ...draft, minutes: Math.max(5, Math.min(720, Number(e.target.value) || 5)) })} /></Field>
        <div className="flex gap-1.5">
          {[25, 50, 90].map((m) => (
            <button key={m} type="button" onClick={() => setDraft({ ...draft, minutes: m })} aria-pressed={draft.minutes === m} className={`chip ${draft.minutes === m ? "!border-accent/60 !bg-accent/12 !text-accent" : ""}`}>{fa(m)} دقیقه</button>
          ))}
        </div>
      </div>
    </Modal>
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
  const tab = (sp.get("tab") as TabKey) || "plan";
  const set = (k: TabKey) => router.replace(`/learn?tab=${k}`, { scroll: false });
  return (
    <>
      <div className="max-lg:hidden">
        <PageHeader title="یادگیری و برنامه" sub="برنامه هفتگی، مرور فاصله‌دار، فلش‌کارت‌ها، موضوع‌ها و هدف‌ها — همه بر پایه جلسه‌های واقعی." />
      </div>
      {tab !== "plan" && (
        <h1 className="tech mb-2 text-[19px] font-semibold leading-snug text-ink lg:hidden">
          {{ review: "مرور", cards: "فلش‌کارت‌ها", subjects: "موضوع‌ها", goals: "اهداف", notes: "یادداشت‌ها" }[tab as Exclude<TabKey, "plan">]}
        </h1>
      )}
      <Tabs<TabKey> value={tab} onChange={set} tabs={[
        { key: "plan", label: "برنامه هفتگی" },
        { key: "review", label: "مرور", badge: me.dueCards },
        { key: "cards", label: "فلش‌کارت‌ها" },
        { key: "subjects", label: "موضوع‌ها" },
        { key: "goals", label: "اهداف" },
        { key: "notes", label: "یادداشت‌ها" },
      ]} />
      {tab === "plan" && <StudyPlan onOpenTab={set} />}
      {tab === "review" && <Review />}
      {tab === "cards" && <Cards />}
      {tab === "subjects" && <Subjects />}
      {tab === "goals" && <Goals />}
      {tab === "notes" && <Notes />}
    </>
  );
}

export default function LearnPage() { return <Suspense><LearnInner /></Suspense>; }
