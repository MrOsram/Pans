"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/components/app-provider";
import { Icon } from "@/components/icons";
import { Badge, Button, Card, Empty, ErrorState, Field, Modal, PageHeader, Skeleton, Tabs, useToast } from "@/components/ui";
import { api, useApi } from "@/lib/client/api";
import { clock, dateFa, fa, secondsLabel, timeFa } from "@/lib/client/format";

interface Sess { id: string; kind: "focus" | "break"; mode: string; status: "running" | "paused" | "completed" | "stopped"; plannedSeconds: number | null; intention: string; subjectId: string | null; topicId: string | null; taskId: string | null; elapsedMs: number; focusSeconds: number }
interface Subject { id: string; name: string; color: string; topics: { id: string; name: string }[] }
interface Task { id: string; title: string; done: boolean; subjectId: string | null }
interface Preset { id: string; name: string; mode: string; focusMinutes: number; breakMinutes: number; longBreakMinutes: number }
interface Hist { id: string; kind: string; mode: string; status: string; plannedSeconds: number | null; focusSeconds: number; intention: string; startedAt: string; xp: number; coins: number; subject: string | null; topic: string | null }
type Mode = "pomodoro" | "stopwatch" | "countdown" | "custom";
const MODES: { key: Mode; label: string }[] = [{ key: "pomodoro", label: "پومودورو" }, { key: "stopwatch", label: "کرنومتر" }, { key: "countdown", label: "شمارش معکوس" }, { key: "custom", label: "سفارشی" }];

export default function FocusPage() {
  const { me, refresh } = useApp();
  const toast = useToast();
  const active = useApi<{ session: Sess | null }>("/focus/active");
  const subjects = useApi<{ items: Subject[] }>("/subjects");
  const tasks = useApi<{ items: Task[] }>("/tasks");
  const presets = useApi<{ items: Preset[] }>("/focus/presets");
  const hist = useApi<{ items: Hist[] }>("/focus/history?limit=30");

  const [sess, setSess] = useState<Sess | null>(null);
  const recvAt = useRef(0);
  const [now, setNow] = useState(0);
  const [result, setResult] = useState<{ s: Sess; reward: { xp: number; coins: number; reason: string | null } } | null>(null);
  const finishing = useRef(false);

  // form
  const pc = me.prefs.pomodoro;
  const [mode, setMode] = useState<Mode>("pomodoro");
  const [minutes, setMinutes] = useState(pc.focus);
  const [subjectId, setSubjectId] = useState("");
  const [topicId, setTopicId] = useState("");
  const [taskId, setTaskId] = useState("");
  const [intention, setIntention] = useState("");
  const [busy, setBusy] = useState(false);
  const [presetOpen, setPresetOpen] = useState(false);
  const [presetName, setPresetName] = useState("");

  const adopt = useCallback((s: Sess | null) => { setSess(s); recvAt.current = performance.now(); finishing.current = false; }, []);
  useEffect(() => { if (active.data) adopt(active.data.session); }, [active.data, adopt]);
  useEffect(() => { setMinutes(mode === "pomodoro" ? pc.focus : mode === "countdown" ? 45 : mode === "custom" ? 50 : 0); }, [mode, pc.focus]);

  // ticking clock — monotonic local clock anchored to server-measured elapsed
  useEffect(() => { const t = setInterval(() => setNow(performance.now()), 250); return () => clearInterval(t); }, []);
  const elapsedMs = sess ? sess.elapsedMs + (sess.status === "running" ? now - recvAt.current : 0) : 0;
  const planned = sess?.plannedSeconds ?? null;
  const remaining = planned ? Math.max(0, planned - elapsedMs / 1000) : null;
  const shown = planned ? remaining! : elapsedMs / 1000;

  const finish = useCallback(async (reason: "complete" | "stop") => {
    if (finishing.current) return;
    finishing.current = true;
    try {
      const r = await api<{ session: Sess; reward: { xp: number; coins: number; reason: string | null } }>("/focus/finish", { body: { reason } });
      adopt(null);
      if (r.session.kind === "focus") setResult({ s: r.session, reward: r.reward });
      else toast("استراحت تمام شد.", "ok");
      void hist.reload(); void refresh(); void tasks.reload();
    } catch (e) {
      finishing.current = false;
      const msg = (e as Error).message;
      if (reason === "complete" && msg.includes("هنوز")) setTimeout(() => void finish("complete"), 1200);
      else { toast(msg, "bad"); const a = await api<{ session: Sess | null }>("/focus/active"); adopt(a.session); }
    }
  }, [adopt, hist, refresh, tasks, toast]);

  useEffect(() => { if (sess?.status === "running" && remaining === 0) void finish("complete"); }, [remaining, sess?.status, finish]);
  useEffect(() => {
    const base = document.title;
    if (sess) document.title = `${clock(shown)} · ${sess.kind === "break" ? "استراحت" : "تمرکز"}`;
    return () => { document.title = base; };
  }, [sess, shown]);

  const start = async (over?: Partial<{ kind: "focus" | "break"; mode: Mode; plannedSeconds: number | null }>) => {
    setBusy(true);
    try {
      const m = over?.mode ?? mode;
      const isBreak = over?.kind === "break";
      const r = await api<{ session: Sess }>("/focus/start", { body: {
        kind: over?.kind ?? "focus", mode: m,
        plannedSeconds: over && "plannedSeconds" in over ? over.plannedSeconds : m === "stopwatch" ? null : minutes * 60,
        intention: isBreak ? "" : intention, subjectId: isBreak ? null : subjectId || null, topicId: isBreak ? null : topicId || null, taskId: isBreak ? null : taskId || null,
      } });
      adopt(r.session);
    } catch (e) { toast((e as Error).message, "bad"); }
    setBusy(false);
  };
  const act = async (path: string) => {
    try { const r = await api<{ session?: Sess }>(`/focus/${path}`, { body: {} }); if (r.session) adopt(r.session); else adopt(null); }
    catch (e) { toast((e as Error).message, "bad"); }
  };

  const todayDone = (hist.data?.items ?? []).filter((h) => h.kind === "focus" && h.mode === "pomodoro" && h.status === "completed" && new Date(h.startedAt).toDateString() === new Date().toDateString()).length;
  const startBreak = async () => {
    const long = todayDone > 0 && todayDone % pc.cycles === 0;
    setResult(null);
    await start({ kind: "break", mode: "pomodoro", plannedSeconds: (long ? pc.long : pc.short) * 60 });
  };

  const sub = subjects.data?.items.find((s) => s.id === subjectId);
  const openTasks = (tasks.data?.items ?? []).filter((t) => !t.done);
  const loading = active.loading || subjects.loading;
  const R = 120, C = 2 * Math.PI * R;
  const frac = planned ? Math.min(1, elapsedMs / 1000 / planned) : 0;
  const subjName = useMemo(() => subjects.data?.items.find((s) => s.id === sess?.subjectId)?.name, [subjects.data, sess]);

  const savePreset = async () => {
    try {
      await api("/focus/presets", { body: { name: presetName, mode: mode === "stopwatch" ? "custom" : mode, focusMinutes: minutes, breakMinutes: pc.short, longBreakMinutes: pc.long } });
      setPresetOpen(false); setPresetName(""); void presets.reload(); toast("پریست ذخیره شد.", "ok");
    } catch (e) { toast((e as Error).message, "bad"); }
  };

  if (active.error) return <ErrorState message={active.error} retry={active.reload} />;

  return (
    <>
      <PageHeader title="مرکز تمرکز" sub="زمان با ساعت سرور اندازه‌گیری می‌شود؛ با رفرش یا قطع اتصال، جلسه‌تان حفظ می‌شود. فقط زمان واقعی تمرکز ثبت می‌شود." />
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          {loading ? <Skeleton className="h-96" /> : sess ? (
            <Card className="flex flex-col items-center gap-5 !py-8">
              <div className="flex items-center gap-2">
                <Badge tone={sess.kind === "break" ? "ok" : "accent"}>{sess.kind === "break" ? "استراحت" : MODES.find((m) => m.key === sess.mode)?.label}</Badge>
                {sess.status === "paused" && <Badge tone="reward">متوقف‌شده</Badge>}
              </div>
              <div className="relative grid place-items-center">
                <div aria-hidden="true" className={`pointer-events-none absolute h-56 w-56 rounded-full blur-3xl ${sess.kind === "break" ? "bg-ok/12" : "bg-accent/12"}`} />
                <svg width="280" height="280" viewBox="0 0 280 280" className="-rotate-90 drop-shadow-[0_0_14px_rgba(124,199,238,.3)]" aria-hidden="true">
                  <defs>
                    <linearGradient id="dial-grad" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="var(--color-accent)" />
                      <stop offset="100%" stopColor="var(--color-growth)" />
                    </linearGradient>
                    <linearGradient id="dial-grad-break" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="var(--color-ok)" />
                      <stop offset="100%" stopColor="var(--color-accent)" />
                    </linearGradient>
                  </defs>
                  <circle cx="140" cy="140" r="134" fill="none" stroke="var(--color-line-strong)" strokeWidth="1" strokeDasharray="2 9" />
                  <circle cx="140" cy="140" r={R} fill="none" stroke="var(--color-input)" strokeWidth="7" />
                  {planned && <circle cx="140" cy="140" r={R} fill="none" stroke={`url(#${sess.kind === "break" ? "dial-grad-break" : "dial-grad"})`} strokeWidth="6" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - frac)} className="transition-[stroke-dashoffset] duration-700 ease-linear" />}
                </svg>
                <div className="absolute text-center">
                  <p className="tech ltr text-6xl font-semibold tabular-nums" role="timer" aria-live="off">{clock(shown)}</p>
                  <p className="mt-1 text-xs text-dim">{planned ? `از ${fa(Math.round(planned / 60))} دقیقه` : "زمان سپری‌شده"}</p>
                </div>
              </div>
              {sess.intention && <p className="max-w-md text-center text-lg">«{sess.intention}»</p>}
              {subjName && <p className="text-sm text-mute">{subjName}</p>}
              <div className="flex flex-wrap justify-center gap-2">
                {sess.status === "running" ? <Button icon="pause" size="lg" onClick={() => act("pause")}>توقف</Button> : <Button variant="primary" icon="play" size="lg" onClick={() => act("resume")}>ادامه</Button>}
                <Button variant="reward" icon="check" size="lg" onClick={() => finish(sess.kind === "break" ? "stop" : "stop")}>{sess.kind === "break" ? "پایان استراحت" : "پایان و ثبت"}</Button>
                <Button variant="danger" icon="reset" size="lg" onClick={() => { if (confirm("جلسه بدون ثبت حذف شود؟")) void act("reset"); }}>بازنشانی</Button>
              </div>
              <p className="hint max-w-sm text-center">زمان‌های توقف شمرده نمی‌شوند. پاداش از مدت واقعی تمرکز محاسبه می‌شود، نه مدت برنامه‌ریزی‌شده.</p>
            </Card>
          ) : (
            <Card className="space-y-5">
              <Tabs tabs={MODES} value={mode} onChange={setMode} />
              <div className="grid gap-4 sm:grid-cols-2">
                {mode !== "stopwatch" && (
                  <Field label={mode === "pomodoro" ? "مدت تمرکز (دقیقه)" : "مدت (دقیقه)"} hint={mode === "pomodoro" ? `استراحت کوتاه ${fa(pc.short)} و بلند ${fa(pc.long)} دقیقه (قابل تغییر در تنظیمات)` : undefined}>
                    <input className="input num" type="number" min={1} max={720} value={minutes} onChange={(e) => setMinutes(Math.max(1, Math.min(720, Number(e.target.value) || 1)))} />
                  </Field>
                )}
                <Field label="موضوع">
                  <select className="input" value={subjectId} onChange={(e) => { setSubjectId(e.target.value); setTopicId(""); }}>
                    <option value="">بدون موضوع</option>
                    {subjects.data?.items.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </Field>
                <Field label="مبحث">
                  <select className="input" value={topicId} onChange={(e) => setTopicId(e.target.value)} disabled={!sub?.topics.length}>
                    <option value="">{sub?.topics.length ? "بدون مبحث" : "ابتدا مبحث بسازید"}</option>
                    {sub?.topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </Field>
                <Field label="وظیفه">
                  <select className="input" value={taskId} onChange={(e) => setTaskId(e.target.value)}>
                    <option value="">بدون وظیفه</option>
                    {openTasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
                  </select>
                </Field>
              </div>
              <Field label="هدف این جلسه" hint="مثال: حل ۱۰ مسئله از مبحث مشتق">
                <input className="input" maxLength={160} value={intention} onChange={(e) => setIntention(e.target.value)} placeholder="در این جلسه دقیقاً چه کاری انجام می‌دهید؟" />
              </Field>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" size="lg" icon="play" loading={busy} onClick={() => start()}>شروع جلسه</Button>
                {mode !== "stopwatch" && <Button variant="ghost" size="lg" onClick={() => setPresetOpen(true)}>ذخیره به‌عنوان پریست</Button>}
              </div>
            </Card>
          )}

          <Card>
            <h2 className="h-section mb-3">تاریخچه جلسه‌ها</h2>
            {hist.loading ? <Skeleton className="h-32" /> : !hist.data?.items.length ? (
              <Empty icon="clock" title="هنوز جلسه‌ای ثبت نشده" text="نخستین جلسه خود را شروع کنید؛ هر جلسه با مدت واقعی‌اش اینجا ثبت می‌شود." />
            ) : (
              <ul className="divide-y divide-line">
                {hist.data.items.map((h) => (
                  <li key={h.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{h.intention || (h.kind === "break" ? "استراحت" : "جلسه تمرکز")}</p>
                      <p className="text-xs text-dim">{dateFa(h.startedAt)} · {timeFa(h.startedAt)}{h.subject ? ` · ${h.subject}` : ""}{h.topic ? ` / ${h.topic}` : ""}</p>
                    </div>
                    <div className="shrink-0 text-end">
                      <p className="num text-sm">{secondsLabel(h.focusSeconds)}</p>
                      <p className="text-xs text-dim">{h.kind === "break" ? "استراحت" : h.status === "completed" ? "کامل" : "زودتر پایان یافت"}{h.xp > 0 && <span className="text-growth"> · +{fa(h.xp)} امتیاز</span>}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <aside className="space-y-5">
          <Card>
            <h2 className="h-section mb-3">پریست‌ها</h2>
            {!presets.data?.items.length ? <p className="text-sm text-mute">پریستی ندارید. تنظیمات دلخواه را ذخیره کنید.</p> : (
              <ul className="space-y-1.5">
                {presets.data.items.map((p) => (
                  <li key={p.id} className="flex items-center gap-1">
                    <button className="flex-1 rounded-md border border-line px-3 py-2 text-start text-sm hover:border-accent/50 disabled:opacity-50" disabled={!!sess}
                      onClick={() => { setMode(p.mode as Mode); setTimeout(() => setMinutes(p.focusMinutes), 0); }}>
                      {p.name} <span className="num text-xs text-dim">· {fa(p.focusMinutes)} دقیقه</span>
                    </button>
                    <Button variant="ghost" size="sm" icon="trash" aria-label="حذف پریست" onClick={async () => { await api(`/focus/presets/${p.id}`, { method: "DELETE" }); void presets.reload(); }} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <h2 className="h-section mb-2">وظایف</h2>
            <TaskList tasks={tasks.data?.items ?? []} reload={tasks.reload} />
          </Card>
        </aside>
      </div>

      <Modal open={presetOpen} onClose={() => setPresetOpen(false)} title="ذخیره پریست" footer={<><Button variant="primary" onClick={savePreset}>ذخیره</Button><Button variant="ghost" onClick={() => setPresetOpen(false)}>انصراف</Button></>}>
        <Field label="نام پریست"><input className="input" value={presetName} maxLength={40} onChange={(e) => setPresetName(e.target.value)} /></Field>
        <p className="hint mt-2">{MODES.find((m) => m.key === mode)?.label} · {fa(minutes)} دقیقه</p>
      </Modal>

      <Modal open={!!result} onClose={() => setResult(null)} title="جلسه ثبت شد"
        footer={result && (<>
          {result.s.mode === "pomodoro" && <Button variant="primary" icon="timer" onClick={startBreak}>شروع استراحت</Button>}
          <Button variant="ghost" onClick={() => setResult(null)}>بستن</Button></>)}>
        {result && (
          <div className="space-y-3 text-center">
            <p className="num text-4xl font-semibold">{secondsLabel(result.s.focusSeconds)}</p>
            <p className="text-sm text-mute">مدت واقعی تمرکز{result.s.plannedSeconds ? ` (برنامه: ${fa(Math.round(result.s.plannedSeconds / 60))} دقیقه)` : ""}</p>
            <div className="flex justify-center gap-2">
              <Badge tone="growth"><Icon name="star" size={14} />+{fa(result.reward.xp)} امتیاز</Badge>
              <Badge tone="reward"><Icon name="coin" size={14} />+{fa(result.reward.coins)} سکه</Badge>
            </div>
            {result.reward.reason && <p className="text-xs text-mute">{result.reward.reason}</p>}
          </div>
        )}
      </Modal>
    </>
  );
}

function TaskList({ tasks, reload }: { tasks: Task[]; reload: () => Promise<void> }) {
  const toast = useToast();
  const [title, setTitle] = useState("");
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    try { await api("/tasks", { body: { title } }); setTitle(""); await reload(); } catch (x) { toast((x as Error).message, "bad"); }
  };
  return (
    <div>
      <form onSubmit={add} className="mb-3 flex gap-2"><input className="input !min-h-9" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="وظیفه جدید" aria-label="وظیفه جدید" /><Button size="sm" icon="plus" type="submit" aria-label="افزودن" /></form>
      {!tasks.length ? <p className="text-sm text-mute">وظیفه‌ای ندارید.</p> : (
        <ul className="space-y-1">
          {tasks.map((t) => (
            <li key={t.id} className="flex items-center gap-2">
              <button role="checkbox" aria-checked={t.done} aria-label={t.title} className={`grid h-5 w-5 shrink-0 place-items-center rounded border ${t.done ? "border-ok bg-ok/20 text-ok" : "border-line-strong"}`}
                onClick={async () => { await api(`/tasks/${t.id}`, { method: "PATCH", body: { done: !t.done } }); await reload(); }}>{t.done && <Icon name="check" size={14} />}</button>
              <span className={`flex-1 truncate text-sm ${t.done ? "text-dim line-through" : ""}`}>{t.title}</span>
              <Button variant="ghost" size="sm" icon="x" aria-label="حذف" onClick={async () => { await api(`/tasks/${t.id}`, { method: "DELETE" }); await reload(); }} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
