"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/components/app-provider";
import { Icon } from "@/components/icons";
import { Badge, Button, Card, Empty, ErrorState, Field, Modal, Skeleton, useToast } from "@/components/ui";
import { api, useApi } from "@/lib/client/api";
import { roomHref } from "@/lib/client/static-mode";
import { clock, compactDuration, dateFa, fa, secondsLabel, timeFa } from "@/lib/client/format";
import { IS_STATIC } from "@/lib/client/static-mode";

interface Sess { id: string; kind: "focus" | "break"; mode: string; status: "running" | "paused" | "completed" | "stopped"; plannedSeconds: number | null; intention: string; subjectId: string | null; topicId: string | null; taskId: string | null; elapsedMs: number; focusSeconds: number }
interface Subject { id: string; name: string; color: string; topics: { id: string; name: string }[] }
interface Task { id: string; title: string; done: boolean; subjectId: string | null }
interface Preset { id: string; name: string; mode: string; focusMinutes: number; breakMinutes: number; longBreakMinutes: number }
interface Hist { id: string; kind: string; mode: string; status: string; plannedSeconds: number | null; focusSeconds: number; intention: string; startedAt: string; xp: number; coins: number; subject: string | null; topic: string | null }
type Mode = "pomodoro" | "stopwatch" | "countdown" | "custom";
const MODES: { key: Mode; label: string }[] = [{ key: "pomodoro", label: "پومودورو" }, { key: "stopwatch", label: "کرنومتر" }, { key: "countdown", label: "شمارش معکوس" }, { key: "custom", label: "سفارشی" }];
const SOUNDS = [{ key: "none", label: "خاموش" }, { key: "rain", label: "باران" }, { key: "library", label: "کتابخانه" }, { key: "wind", label: "باد" }];
const RING_R = 154;
const hm = compactDuration;
const RING_C = 2 * Math.PI * RING_R;

export default function FocusPage() {
  const { me, refresh, audio } = useApp();
  const toast = useToast();
  const active = useApi<{ session: Sess | null }>("/focus/active");
  const subjects = useApi<{ items: Subject[] }>("/subjects");
  const tasks = useApi<{ items: Task[] }>("/tasks");
  const presets = useApi<{ items: Preset[] }>("/focus/presets");
  const hist = useApi<{ items: Hist[] }>("/focus/history?limit=30");
  const plan = useApi<{ today: number; items: { weekday: number; minutes: number }[] }>("/plan");
  const stats = useApi<any>("/stats", { interval: 30000 });
  const friends = useApi<{ friends: any[] }>("/friends", { interval: 20000 });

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
  const [setupOpen, setSetupOpen] = useState(false);

  // switching mode resets the duration (a preset can override it in the same tick)
  const pickMode = useCallback((m: Mode, presetMinutes?: number) => {
    setMode(m);
    setMinutes(presetMinutes ?? (m === "pomodoro" ? pc.focus : m === "countdown" ? 45 : m === "custom" ? 50 : 0));
  }, [pc.focus]);

  const adopt = useCallback((s: Sess | null) => { setSess(s); recvAt.current = performance.now(); finishing.current = false; }, []);
  useEffect(() => { if (active.data) adopt(active.data.session); }, [active.data, adopt]);

  // ticking clock — monotonic local clock anchored to server-measured elapsed
  useEffect(() => { const t = setInterval(() => setNow(performance.now()), 250); return () => clearInterval(t); }, []);
  const elapsedMs = sess ? sess.elapsedMs + (sess.status === "running" ? now - recvAt.current : 0) : 0;
  const planned = sess?.plannedSeconds ?? null;
  const remaining = planned ? Math.max(0, planned - elapsedMs / 1000) : null;
  const shown = sess ? (planned ? remaining! : elapsedMs / 1000) : minutes * 60;

  const finish = useCallback(async (reason: "complete" | "stop") => {
    if (finishing.current) return;
    finishing.current = true;
    try {
      const r = await api<{ session: Sess; reward: { xp: number; coins: number; reason: string | null } }>("/focus/finish", { body: { reason } });
      adopt(null);
      if (r.session.kind === "focus") setResult({ s: r.session, reward: r.reward });
      else toast("استراحت تمام شد.", "ok");
      void hist.reload(); void refresh(); void tasks.reload(); void stats.reload();
    } catch (e) {
      finishing.current = false;
      const msg = (e as Error).message;
      if (reason === "complete" && msg.includes("هنوز")) setTimeout(() => void finish("complete"), 1200);
      else { toast(msg, "bad"); const a = await api<{ session: Sess | null }>("/focus/active"); adopt(a.session); }
    }
  }, [adopt, hist, refresh, tasks, toast, stats]);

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
  const frac = planned ? Math.min(1, elapsedMs / 1000 / planned) : 0;
  const subjName = useMemo(() => subjects.data?.items.find((s) => s.id === sess?.subjectId)?.name, [subjects.data, sess]);
  const topicName = useMemo(() => subjects.data?.items.flatMap((s) => s.topics).find((t) => t.id === sess?.topicId)?.name, [subjects.data, sess]);
  const modeLabel = MODES.find((m) => m.key === (sess?.mode ?? mode))?.label ?? "تمرکز";
  const plannedMinutes = planned ? Math.round(planned / 60) : minutes;

  const todayPlanMinutes = (plan.data?.items ?? []).filter((p) => p.weekday === plan.data!.today).reduce((a, p) => a + p.minutes, 0) || 120;
  const weekPlanMinutes = (plan.data?.items ?? []).reduce((a, p) => a + p.minutes, 0) || 600;
  const dayPct = Math.min(1, (stats.data?.focus.todaySeconds ?? 0) / 60 / todayPlanMinutes);
  const weekPct = Math.min(1, (stats.data?.focus.weekSeconds ?? 0) / 60 / weekPlanMinutes);
  const onlineFriends = (friends.data?.friends ?? []).filter((f) => f.online).slice(0, 3);
  const todayHist = (hist.data?.items ?? []).filter((h) => new Date(h.startedAt).toDateString() === new Date().toDateString()).slice(0, 3);

  const savePreset = async () => {
    try {
      await api("/focus/presets", { body: { name: presetName, mode: mode === "stopwatch" ? "custom" : mode, focusMinutes: minutes, breakMinutes: pc.short, longBreakMinutes: pc.long } });
      setPresetOpen(false); setPresetName(""); void presets.reload(); toast("پریست ذخیره شد.", "ok");
    } catch (e) { toast((e as Error).message, "bad"); }
  };

  const setAmbience = (key: string) => {
    void audio.arm().then(() => audio.setMix({ ambience: key }));
  };

  const todayHistAll = (hist.data?.items ?? []).filter((h) => new Date(h.startedAt).toDateString() === new Date().toDateString());
  const todayXp = todayHistAll.reduce((a, h) => a + h.xp, 0);
  const focusSessionsToday = todayHistAll.filter((h) => h.kind === "focus");
  const completedToday = focusSessionsToday.filter((h) => h.status === "completed").length;
  const completionRate = focusSessionsToday.length ? Math.round((completedToday / focusSessionsToday.length) * 100) : 0;
  const groupCount = onlineFriends.filter((f) => f.room).length;

  if (active.error) return <ErrorState message={active.error} retry={active.reload} />;

  return (
    <>
      {/* ══ Mobile: one screen ══ */}
      <div className="m-page lg:hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="tech text-[19px] font-semibold leading-snug text-ink">مرکز تمرکز</h1>
            <p className="truncate text-[10.5px] text-mute">
              {sess ? (sess.kind === "break" ? "استراحت جاری — نفس بگیرید" : sess.status === "paused" ? "جلسه متوقف است" : "جلسه در حال اجراست") : `${modeLabel} · ${fa(minutes)} دقیقه`}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Link href="/rooms" className="chip !h-8 !border-line !bg-raised">
              <span className={`status-dot ${groupCount ? "" : "opacity-40"}`} />
              {groupCount ? <span className="num">{fa(groupCount)}</span> : null} گروه
            </Link>
            <button type="button" onClick={() => setSetupOpen(true)} className="m-icon-btn !h-8 !w-8" aria-label="تنظیم جلسه"><Icon name="gear" size={15} /></button>
          </div>
        </div>

        {loading ? <Skeleton className="h-full w-full rounded-[22px]" /> : (
          <div className="m-card flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="shrink-0 px-2.5 pt-2.5">
              <div className="seg-pill" role="tablist" aria-label="حالت تایمر">
                {MODES.map((m) => (
                  <button key={m.key} type="button" role="tab" aria-selected={(sess?.mode ?? mode) === m.key} disabled={!!sess}
                    className={sess ? "!cursor-not-allowed !opacity-70" : ""} onClick={() => pickMode(m.key)}>{m.label}</button>
                ))}
              </div>
            </div>

            <div className="m-grow flex min-h-0 flex-col items-center justify-center gap-2.5 px-3 py-2">
              <button type="button" className="context-bar max-w-full" onClick={() => setSetupOpen(true)} aria-label="تغییر موضوع و مدت جلسه">
                <span className="ctx-item"><Icon name="book" size={13} className="text-reward" />{sess ? (subjName ?? "بدون موضوع") : (sub?.name ?? "بدون موضوع")}</span>
                <span className="ctx-sep">·</span>
                <span className="ctx-item min-w-0 truncate"><Icon name="timer" size={13} className="text-accent" />{topicName ?? modeLabel}</span>
              </button>

              <div className="timer-wrap" role="timer" aria-live="off">
                <svg className="timer-svg" viewBox="0 0 340 340" aria-hidden="true">
                  <circle className="ring-track" cx="170" cy="170" r={RING_R} />
                  <circle className="ring-progress" cx="170" cy="170" r={RING_R} strokeDasharray={RING_C} strokeDashoffset={RING_C * (1 - frac)}
                    style={sess?.kind === "break" ? { stroke: "var(--color-ok)" } : undefined} />
                  <g transform={`rotate(${frac * 360} 170 170)`}>
                    <circle cx="324" cy="170" r="6" className="ring-knob" style={sess?.kind === "break" ? { fill: "var(--color-ok)" } : undefined} />
                    <circle cx="324" cy="170" r="2.5" fill="var(--color-bg)" />
                  </g>
                </svg>
                <div className="relative z-[2] flex flex-col items-center gap-1.5 px-6 text-center">
                  <span className="timer-phase">{sess ? (sess.kind === "break" ? "استراحت" : sess.status === "paused" ? "متوقف" : "تمرکز") : "آماده"}</span>
                  <p className="stage-readout ltr">{clock(shown)}</p>
                  <div className="timer-cycle">
                    <span>{sess ? (sess.kind === "break" ? "استراحت" : `${fa(plannedMinutes)} دقیقه`) : `${fa(plannedMinutes)} دقیقه`}</span>
                    {sess?.mode === "pomodoro" && (
                      <span className="cycle-dots" aria-hidden="true">
                        {Array.from({ length: pc.cycles }, (_, i) => (
                          <span key={i} className={`cycle-dot ${i < todayDone % pc.cycles ? "done" : i === todayDone % pc.cycles ? "current" : ""}`} />
                        ))}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-center gap-2">
                {sess ? (
                  <>
                    <button type="button" className="btn-circle !h-10 !w-10" aria-label="بازنشانی جلسه" onClick={() => { if (confirm("جلسه بدون ثبت حذف شود؟")) void act("reset"); }}><Icon name="reset" size={15} /></button>
                    {sess.status === "running"
                      ? <button type="button" className="cta running !w-auto !min-w-[9rem] !px-5 !text-[13.5px]" onClick={() => act("pause")}><Icon name="pause" size={14} />توقف</button>
                      : <button type="button" className="cta !w-auto !min-w-[9rem] !px-5 !text-[13.5px]" onClick={() => act("resume")}><Icon name="play" size={14} />ادامه</button>}
                    <button type="button" className="btn-circle !h-10 !w-10" aria-label="پایان و ثبت جلسه" onClick={() => finish("stop")}><Icon name="check" size={15} /></button>
                  </>
                ) : (
                  <>
                    <button type="button" className="btn-circle !h-10 !w-10" aria-label="ذخیره پریست" onClick={() => setPresetOpen(true)}><Icon name="plus" size={15} /></button>
                    <button type="button" className="cta !w-auto !min-w-[11rem] !text-[13.5px]" disabled={busy} onClick={() => start()}><Icon name="play" size={14} />شروع تمرکز</button>
                    <button type="button" className="btn-circle !h-10 !w-10" aria-label="تنظیم جلسه" onClick={() => setSetupOpen(true)}><Icon name="gear" size={15} /></button>
                  </>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-center gap-1.5 border-t border-line px-2 py-2">
              <Icon name="volume" size={13} className="text-dim" />
              {SOUNDS.map((x) => (
                <button key={x.key} type="button" aria-pressed={audio.mix.ambience === x.key} className={`sound-pill !px-2.5 !py-1 !text-[10.5px] ${audio.mix.ambience === x.key ? "active" : ""}`} onClick={() => setAmbience(x.key)}>{x.label}</button>
              ))}
            </div>
          </div>
        )}

        <div className="m-card flex shrink-0 items-center gap-3 px-3 py-2">
          <span className="tech text-[15px] font-semibold text-reward">{fa(Math.round(dayPct * 100))}٪</span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between text-[10px] text-mute">
              <span>هدف امروز</span>
              <span className="tech ltr">{hm(stats.data?.focus.todaySeconds ?? 0)} / {fa(todayPlanMinutes)}m</span>
            </div>
            <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-bg"><div className="h-full rounded-full bg-reward" style={{ width: `${Math.min(100, dayPct * 100)}%` }} /></div>
          </div>
          <Link href="/stats" className="m-icon-btn !h-8 !w-8 shrink-0" aria-label="تاریخچه و آمار"><Icon name="chart" size={14} /></Link>
        </div>
      </div>

      <div className="hidden lg:block">
      <p className="mb-4 text-[11px] leading-relaxed text-dim">
        {IS_STATIC
          ? "در نسخه نمایشی، زمان در همین مرورگر اندازه‌گیری می‌شود و جلسه‌ها در حافظه محلی ذخیره می‌شوند؛ فقط زمان واقعی تمرکز ثبت می‌شود."
          : "زمان با ساعت سرور اندازه‌گیری می‌شود؛ با رفرش یا قطع اتصال، جلسه‌تان حفظ می‌شود. فقط زمان واقعی تمرکز ثبت می‌شود."}
      </p>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_348px]">
        {/* Timer stage */}
        <section className="min-w-0 space-y-4" aria-label="تایمر تمرکز">
          {loading ? <Skeleton className="h-[460px] w-full rounded-[22px]" /> : (
            <div className="m-card overflow-hidden">
              <div className="flex flex-col gap-4 p-4 sm:p-5">
                <div className="seg-pill" role="tablist" aria-label="حالت تایمر">
                  {MODES.map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      role="tab"
                      aria-selected={(sess?.mode ?? mode) === m.key}
                      disabled={!!sess}
                      className={sess ? "!cursor-not-allowed !opacity-70" : ""}
                      onClick={() => pickMode(m.key)}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className="context-bar mx-auto max-w-full"
                  onClick={() => document.getElementById("focus-setup")?.scrollIntoView({ behavior: "smooth", block: "center" })}
                  title="تنظیم موضوع و مدت جلسه"
                >
                  <span className="ctx-item"><Icon name="book" size={14} className="text-reward" />{sess ? (subjName ?? "بدون موضوع") : (sub?.name ?? "بدون موضوع")}</span>
                  <span className="ctx-sep">·</span>
                  <span className="ctx-item min-w-0 truncate"><Icon name="timer" size={14} className="text-accent" />{topicName ?? modeLabel}</span>
                  <span className="ctx-xp ltr">+{fa(plannedMinutes)} XP</span>
                </button>

                <div className="stage !gap-5 !p-0">
                  <div className="timer-wrap" role="timer" aria-live="off">
                    <svg className="timer-svg" viewBox="0 0 340 340" aria-hidden="true">
                      <circle className="ring-track" cx="170" cy="170" r={RING_R} />
                      <circle
                        className="ring-progress" cx="170" cy="170" r={RING_R}
                        strokeDasharray={RING_C} strokeDashoffset={RING_C * (1 - frac)}
                        style={sess?.kind === "break" ? { stroke: "var(--color-ok)" } : undefined}
                      />
                      <g transform={`rotate(${frac * 360} 170 170)`}>
                        <circle cx="324" cy="170" r="6" className="ring-knob" style={sess?.kind === "break" ? { fill: "var(--color-ok)" } : undefined} />
                        <circle cx="324" cy="170" r="2.5" fill="var(--color-bg)" />
                      </g>
                    </svg>
                    <div className="relative z-[2] flex flex-col items-center gap-2 px-6 text-center">
                      <span className="timer-phase">{sess ? (sess.kind === "break" ? "استراحت" : sess.status === "paused" ? "متوقف" : "تمرکز") : "آماده"}</span>
                      <p className="stage-readout ltr">{clock(shown)}</p>
                      <div className="timer-cycle">
                        <span>{sess ? `${modeLabel} · ${sess.kind === "break" ? "استراحت" : `${fa(plannedMinutes)} دقیقه`}` : "پومودورو · ۲۵ دقیقه"}</span>
                        {sess?.mode === "pomodoro" && (
                          <span className="cycle-dots" aria-hidden="true">
                            {Array.from({ length: pc.cycles }, (_, i) => (
                              <span key={i} className={`cycle-dot ${i < todayDone % pc.cycles ? "done" : i === todayDone % pc.cycles ? "current" : ""}`} />
                            ))}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex w-full flex-wrap items-center justify-center gap-2.5">
                    {sess ? (
                      <>
                        <button type="button" className="btn-circle" aria-label="بازنشانی جلسه" title="بازنشانی" onClick={() => { if (confirm("جلسه بدون ثبت حذف شود؟")) void act("reset"); }}><Icon name="reset" size={17} /></button>
                        {sess.status === "running"
                          ? <button type="button" className="cta running !w-auto !min-w-[10rem] !px-6" onClick={() => act("pause")}><Icon name="pause" size={15} />توقف</button>
                          : <button type="button" className="cta !w-auto !min-w-[10rem] !px-6" onClick={() => act("resume")}><Icon name="play" size={15} />ادامه</button>}
                        {sess.kind === "focus"
                          ? <button type="button" className="btn-circle" aria-label="پایان و ثبت جلسه" title="پایان و ثبت" onClick={() => finish("stop")}><Icon name="check" size={17} /></button>
                          : <button type="button" className="btn-circle" aria-label="پایان استراحت" title="پایان استراحت" onClick={() => finish("stop")}><Icon name="check" size={17} /></button>}
                      </>
                    ) : (
                      <>
                        <button type="button" className="btn-circle" aria-label="تنظیمات جلسه" onClick={() => document.getElementById("focus-setup")?.scrollIntoView({ behavior: "smooth", block: "center" })}><Icon name="gear" size={17} /></button>
                        <button type="button" className="cta !w-auto !min-w-[10rem]" disabled={busy} onClick={() => start()}><Icon name="play" size={15} />شروع تمرکز</button>
                        <button type="button" className="btn-circle" aria-label="ذخیره پریست" title="ذخیره پریست" onClick={() => setPresetOpen(true)}><Icon name="plus" size={17} /></button>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-1.5 border-t border-line px-3 py-2.5">
                <span className="flex items-center gap-1.5 px-1.5 text-[11.5px] text-dim"><Icon name="volume" size={14} />صدا</span>
                {SOUNDS.map((s) => (
                  <button key={s.key} type="button" aria-pressed={audio.mix.ambience === s.key} className={`sound-pill ${audio.mix.ambience === s.key ? "active" : ""}`} onClick={() => setAmbience(s.key)}>{s.label}</button>
                ))}
                <input type="range" className="vol-slider" min={0} max={1} step={0.05} value={audio.mix.ambienceVolume} onChange={(e) => audio.setMix({ ambienceVolume: Number(e.target.value) })} aria-label="بلندی صدای محیط" />
              </div>
            </div>
          )}

          {/* Today strip (reference summary row) */}
          {!loading && (
            <div className="today-strip xl:hidden">
              <div><span className="strip-val text-accent ltr">{hm(stats.data?.focus.todaySeconds ?? 0)}</span><span className="strip-lbl">تمرکز امروز</span></div>
              <div><span className="strip-val text-growth">{focusSessionsToday.length ? `${fa(completionRate)}٪` : "—"}</span><span className="strip-lbl">نرخ کامل‌کردن</span></div>
              <div><span className="strip-val text-reward ltr">+{fa(todayXp)}</span><span className="strip-lbl">XP امروز</span></div>
            </div>
          )}

          {!loading && !sess && (
            <div className="card card-pad">
              <div id="focus-setup" className="scroll-mt-24" />
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="section-title">تنظیم جلسه</h2>
                <span className="text-[11px] text-dim">حالت: {modeLabel}</span>
              </div>
              <SetupFields mode={mode} minutes={minutes} setMinutes={setMinutes} subjects={subjects.data?.items ?? []} subjectId={subjectId} setSubjectId={setSubjectId} topicId={topicId} setTopicId={setTopicId} sub={sub} tasks={openTasks} taskId={taskId} setTaskId={setTaskId} intention={intention} setIntention={setIntention} pc={pc} />
              <div className="mt-4 flex flex-wrap gap-2">
                <Button variant="primary" icon="play" loading={busy} onClick={() => start()}>شروع جلسه</Button>
                {mode !== "stopwatch" && <Button variant="ghost" onClick={() => setPresetOpen(true)}>ذخیره به‌عنوان پریست</Button>}
              </div>
            </div>
          )}

          <Card>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="h-section">تاریخچه جلسه‌ها</h2>
              <Link href="/stats" className="text-[11px] text-accent">تحلیل کامل</Link>
            </div>
            {hist.loading ? <Skeleton className="h-32" /> : !hist.data?.items.length ? (
              <Empty icon="clock" title="هنوز جلسه‌ای ثبت نشده" text="نخستین جلسه خود را شروع کنید؛ هر جلسه با مدت واقعی‌اش اینجا ثبت می‌شود." />
            ) : (
              <ul className="divide-y divide-line">
                {hist.data.items.map((h) => (
                  <li key={h.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium">{h.intention || (h.kind === "break" ? "استراحت" : "جلسه تمرکز")}</p>
                      <p className="text-[11px] text-dim">{dateFa(h.startedAt)} · {timeFa(h.startedAt)}{h.subject ? ` · ${h.subject}` : ""}{h.topic ? ` / ${h.topic}` : ""}</p>
                    </div>
                    <div className="shrink-0 text-end">
                      <p className="num text-[13px]">{secondsLabel(h.focusSeconds)}</p>
                      <p className="text-[10.5px] text-dim">{h.kind === "break" ? "استراحت" : h.status === "completed" ? "کامل" : "زودتر پایان یافت"}{h.xp > 0 && <span className="text-growth"> · +{fa(h.xp)}</span>}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </section>

        {/* Side panel */}
        <aside className="min-w-0 space-y-4">
          <Card>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="h-section">اهداف مطالعه</h2>
              <span className="tag !bg-reward/12 !text-reward">{fa(Math.round(dayPct * 100))}٪ امروز</span>
            </div>
            <div className="flex items-center gap-4">
              <span className="mini-ring">
                <svg width="60" height="60" viewBox="0 0 60 60" aria-hidden="true">
                  <circle cx="30" cy="30" r="25" fill="none" stroke="var(--color-raised)" strokeWidth="4" />
                  <circle cx="30" cy="30" r="25" fill="none" stroke="var(--color-reward)" strokeWidth="4" strokeLinecap="round" strokeDasharray={157.08} strokeDashoffset={157.08 * (1 - dayPct)} />
                </svg>
                <span className="mini-ring-val">{fa(Math.round(dayPct * 100))}٪</span>
              </span>
              <div className="min-w-0">
                <p className="tech text-lg font-semibold text-ink" dir="rtl">{secondsLabel(stats.data?.focus.todaySeconds ?? 0)}</p>
                <p className="text-[11px] text-dim">از هدف {fa(todayPlanMinutes)} دقیقه‌ای امروز</p>
              </div>
            </div>
            <div className="mt-3.5">
              <div className="mb-1.5 flex items-center justify-between text-[11px] text-mute">
                <span>هدف هفته</span>
                <span className="tech ltr">{fa(Math.round((stats.data?.focus.weekSeconds ?? 0) / 60))}m / {fa(weekPlanMinutes)}m</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-bg"><div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${weekPct * 100}%` }} /></div>
            </div>
          </Card>

          <Card>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="h-section">اتاق گروهی</h2>
              <span className="flex items-center gap-1.5 text-[10.5px] text-accent"><span className="status-dot accent" />حضور زنده</span>
            </div>
            {friends.loading ? <Skeleton className="h-16" /> : !onlineFriends.length ? (
              <p className="text-xs text-mute">اکنون دوستی در اتاقی نیست. یک اتاق بسازید و هم‌زمان مطالعه کنید.</p>
            ) : (
              <div className="divide-y divide-line">
                {onlineFriends.map((f) => (
                  <div key={f.id} className="group-row">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className={`status-dot ${f.room ? "" : "opacity-50"}`} />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium">{f.displayName}</p>
                        <p className="truncate text-[10.5px] text-dim">{f.room?.name ?? "آنلاین"}</p>
                      </div>
                    </div>
                    {f.room ? <Link href={roomHref(f.room.id)} className="text-[11px] text-accent">پیوستن</Link> : <span className="tech text-[11px] text-dim">—</span>}
                  </div>
                ))}
              </div>
            )}
            <Link href="/rooms" className="btn btn-sm mt-3 w-full"><Icon name="door" size={14} />همه اتاق‌ها</Link>
          </Card>

          <Card>
            <div className="mb-1.5 flex items-center justify-between">
              <h2 className="h-section">جلسات امروز</h2>
              <Link href="/stats" className="text-[11px] text-accent">جزئیات</Link>
            </div>
            {hist.loading ? <Skeleton className="h-16" /> : !todayHist.length ? (
              <p className="text-xs text-mute">هنوز جلسه‌ای امروز ثبت نشده است.</p>
            ) : (
              <div>
                {todayHist.map((h) => (
                  <div key={h.id} className="history-row">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium">{h.subject ?? h.intention ?? "جلسه تمرکز"}</p>
                      <p className="tech text-[10.5px] text-dim ltr">{timeFa(h.startedAt)} · {secondsLabel(h.focusSeconds)}</p>
                    </div>
                    {h.xp > 0 && <span className="tech shrink-0 rounded-md bg-reward/12 px-1.5 py-0.5 text-[10px] text-reward">+{fa(h.xp)} XP</span>}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <h2 className="h-section mb-3">پریست‌ها</h2>
            {!presets.data?.items.length ? <p className="text-xs text-mute">پریستی ندارید. تنظیمات دلخواه را ذخیره کنید.</p> : (
              <ul className="space-y-1.5">
                {presets.data.items.map((p) => (
                  <li key={p.id} className="flex items-center gap-1">
                    <button className="m-tile flex-1 px-3 py-2.5 text-start text-xs disabled:opacity-50" disabled={!!sess}
                      onClick={() => pickMode(p.mode as Mode, p.focusMinutes)}>
                      {p.name} <span className="num text-[10.5px] text-dim">· {fa(p.focusMinutes)} دقیقه</span>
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
      </div>

      <Modal open={setupOpen && !sess} onClose={() => setSetupOpen(false)} title="تنظیم جلسه"
        footer={<><Button variant="primary" icon="play" loading={busy} onClick={() => { setSetupOpen(false); void start(); }}>شروع جلسه</Button><Button variant="ghost" onClick={() => setSetupOpen(false)}>بستن</Button></>}>
        <SetupFields mode={mode} minutes={minutes} setMinutes={setMinutes} subjects={subjects.data?.items ?? []} subjectId={subjectId} setSubjectId={setSubjectId} topicId={topicId} setTopicId={setTopicId} sub={sub} tasks={openTasks} taskId={taskId} setTaskId={setTaskId} intention={intention} setIntention={setIntention} pc={pc} />
        <div className="mt-4 rounded-[14px] border border-line bg-bg/50 p-3">
          <h3 className="mb-2 text-[12px] font-semibold text-ink">وظایف</h3>
          <TaskList tasks={tasks.data?.items ?? []} reload={tasks.reload} />
        </div>
      </Modal>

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

interface SetupProps {
  mode: Mode; minutes: number; setMinutes: (n: number) => void;
  subjects: Subject[]; subjectId: string; setSubjectId: (v: string) => void;
  topicId: string; setTopicId: (v: string) => void; sub?: Subject;
  tasks: Task[]; taskId: string; setTaskId: (v: string) => void;
  intention: string; setIntention: (v: string) => void;
  pc: { short: number; long: number };
}

function SetupFields({ mode, minutes, setMinutes, subjects, subjectId, setSubjectId, topicId, setTopicId, sub, tasks, taskId, setTaskId, intention, setIntention, pc }: SetupProps) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        {mode !== "stopwatch" && (
          <Field label={mode === "pomodoro" ? "مدت تمرکز (دقیقه)" : "مدت (دقیقه)"} hint={mode === "pomodoro" ? `استراحت کوتاه ${fa(pc.short)} و بلند ${fa(pc.long)} دقیقه` : undefined}>
            <input className="input num" type="number" min={1} max={720} value={minutes} onChange={(e) => setMinutes(Math.max(1, Math.min(720, Number(e.target.value) || 1)))} />
          </Field>
        )}
        <Field label="موضوع">
          <select className="input" value={subjectId} onChange={(e) => { setSubjectId(e.target.value); setTopicId(""); }}>
            <option value="">بدون موضوع</option>
            {subjects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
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
            {tasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
          </select>
        </Field>
      </div>
      <Field label="هدف این جلسه" hint="مثال: حل ۱۰ مسئله از مبحث مشتق" className="mt-3">
        <input className="input" maxLength={160} value={intention} onChange={(e) => setIntention(e.target.value)} placeholder="در این جلسه دقیقاً چه کاری انجام می‌دهید؟" />
      </Field>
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
      <form onSubmit={add} className="mb-3 flex gap-2"><input className="input !h-9" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="وظیفه جدید" aria-label="وظیفه جدید" /><Button size="sm" icon="plus" type="submit" aria-label="افزودن" /></form>
      {!tasks.length ? <p className="text-xs text-mute">وظیفه‌ای ندارید.</p> : (
        <ul className="space-y-1">
          {tasks.map((t) => (
            <li key={t.id} className="flex items-center gap-2">
              <button role="checkbox" aria-checked={t.done} aria-label={t.title} className={`grid h-5 w-5 shrink-0 place-items-center rounded border ${t.done ? "border-ok bg-ok/20 text-ok" : "border-line-strong"}`}
                onClick={async () => { await api(`/tasks/${t.id}`, { method: "PATCH", body: { done: !t.done } }); await reload(); }}>{t.done && <Icon name="check" size={13} />}</button>
              <span className={`flex-1 truncate text-xs ${t.done ? "text-dim line-through" : ""}`}>{t.title}</span>
              <Button variant="ghost" size="sm" icon="x" aria-label="حذف" onClick={async () => { await api(`/tasks/${t.id}`, { method: "DELETE" }); await reload(); }} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
