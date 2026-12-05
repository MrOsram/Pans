"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useApp } from "@/components/app-provider";
import { Icon, type IconName } from "@/components/icons";
import { Badge, Button, Card, Empty, PageHeader, Progress, Skeleton, useToast } from "@/components/ui";
import { api, useApi } from "@/lib/client/api";
import { entryEnabled, hasEntered, markEntered } from "@/lib/client/entry";
import { roomHref } from "@/lib/client/static-mode";
import { clock, compactDuration, dateFa, fa, secondsLabel } from "@/lib/client/format";
import { WEEKDAYS_FA, WEEKDAYS_SHORT } from "@/lib/shared/catalog";
import { daysUntil, groupDeadlines, nextClass, nextExam, usePlanner, weekdayIndex } from "@/lib/client/planner";
import { ENV_META, type EnvId } from "@/lib/shared/world";

interface PlanItem { id: string; weekday: number; subject: string | null; color: string | null; minutes: number; doneMinutes: number | null; note: string }
interface RoomItem { id: string; name: string; environment: EnvId; visibility: string; maxMembers: number; online: number; owner?: string; role?: string }
interface LiveSession { id: string; kind: "focus" | "break"; status: string; plannedSeconds: number | null; elapsedMs: number; intention: string }

const TODAY = new Date();
const DAY_SHORT = WEEKDAYS_SHORT;
const hm = compactDuration;

function RoomThumb({ env }: { env: EnvId }) {
  const accent = ENV_META[env]?.accent ?? "#7CC7EE";
  return (
    <span
      className="relative grid h-[52px] w-[66px] shrink-0 place-items-center overflow-hidden rounded-[10px] border border-line-strong"
      style={{ background: `radial-gradient(circle at 32% 24%, ${accent}30, transparent 66%), linear-gradient(160deg, #16243a, #0b1220)` }}
      aria-hidden="true"
    >
      <Icon name="cube" size={19} style={{ color: accent }} />
      <span className="absolute inset-x-0 bottom-0 h-[2px]" style={{ background: `linear-gradient(90deg, transparent, ${accent}88, transparent)` }} />
    </span>
  );
}

function TimerReadout({ s }: { s: LiveSession }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (s.status !== "running") return;
    const t = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [s.status]);
  const remaining = Math.max(0, (s.plannedSeconds ?? 0) - s.elapsedMs / 1000 - tick);
  const mmss = `${String(Math.floor(remaining / 60)).padStart(2, "0")}:${String(Math.floor(remaining % 60)).padStart(2, "0")}`;
  return <p className="timer-readout ltr" role="timer" aria-live="off">{mmss}</p>;
}

export default function HomePage() {
  const { me } = useApp();
  const router = useRouter();
  const toast = useToast();
  const stats = useApi<any>("/stats");
  const plan = useApi<{ today: number; items: PlanItem[] }>("/plan", { interval: 60000 });
  const active = useApi<{ session: LiveSession | null }>("/focus/active", { interval: 20000 });
  const friends = useApi<{ friends: any[] }>("/friends", { interval: 20000 });
  const rooms = useApi<{ items: RoomItem[] }>("/rooms?scope=public", { interval: 12000 });
  const [picked, setPicked] = useState<number | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [gate, setGate] = useState<"idle" | "entering">("idle");
  const gateRan = useRef(false);

  /* Entry flow: open inside the 3D group hall, enter the app by sitting down. */
  useEffect(() => {
    if (gateRan.current || !entryEnabled() || hasEntered()) return;
    gateRan.current = true;
    setGate("entering");
    void (async () => {
      try {
        const list = await api<{ items: { id: string; environment: string; role?: string }[] }>("/rooms?scope=public");
        const hall = list.items.find((r) => r.environment === "group_hall");
        let id: string;
        if (hall) {
          id = hall.role ? hall.id : (await api<{ roomId: string }>(`/rooms/${hall.id}/join`, { body: {} })).roomId;
        } else {
          id = (await api<{ roomId: string }>("/rooms/solo", { body: { environment: "group_hall" } })).roomId;
        }
        router.replace(`${roomHref(id)}&intro=1`);
      } catch {
        markEntered();
        setGate("idle");
      }
    })();
  }, [router]);

  const today = plan.data?.today ?? 0;
  const day = picked ?? today;
  const items = plan.data?.items ?? [];
  const dayItems = items.filter((p) => p.weekday === day);
  const dayMinutes = dayItems.reduce((a, p) => a + p.minutes, 0);
  const online = (friends.data?.friends ?? []).filter((f) => f.online);
  const activeRooms = (rooms.data?.items ?? []).slice(0, 3);
  const session = active.data?.session ?? null;
  const hour = new Date().getHours();
  const greet = hour < 5 ? "شب بخیر" : hour < 12 ? "صبح بخیر" : hour < 18 ? "روز بخیر" : "عصر بخیر";
  const weekDates = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(TODAY);
    d.setDate(TODAY.getDate() + (i - today));
    return d;
  });
  const subjects = [...new Map(items.map((p) => [p.subject ?? "عمومی", p.color ?? "var(--color-accent)"])).entries()].slice(0, 4);
  const due = me.dueCards;

  const join = async (room: RoomItem) => {
    try {
      if (room.role) { router.push(roomHref(room.id)); return; }
      const r = await api<{ roomId: string }>(`/rooms/${room.id}/join`, { body: {} });
      router.push(roomHref(r.roomId));
    } catch (e) { toast((e as Error).message, "bad"); }
  };

  if (gate === "entering") {
    return (
      <div className="grid h-full min-h-[60dvh] place-items-center">
        <div className="flex flex-col items-center gap-3 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-full bg-white text-[#090F1A] shadow-[0_10px_30px_rgba(9,15,26,.6)]" aria-hidden="true">
            <svg width="30" height="30" viewBox="0 0 30 30" fill="none">
              <path d="M9 20V11.5L15 16.5L21 11.5V20" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="11.5" cy="8.2" r="1.4" fill="currentColor" />
              <circle cx="18.5" cy="8.2" r="1.4" fill="currentColor" />
            </svg>
          </span>
          <p className="text-sm font-medium text-ink">در حال ورود به سالن مطالعه…</p>
          <p className="max-w-64 text-[11px] leading-relaxed text-mute">به یک صندلی نزدیک شوید و «نشستن» را بزنید؛ همان لحظه وارد برنامه می‌شوید.</p>
          <span className="h-1 w-28 overflow-hidden rounded-full bg-line"><span className="block h-full w-1/2 animate-pulse rounded-full bg-accent" /></span>
          <button type="button" onClick={() => { markEntered(); setGate("idle"); }} className="mt-1 text-[10.5px] text-dim underline">ورود مستقیم به داشبورد</button>
        </div>
      </div>
    );
  }

  const plannerState = usePlanner();
  const exam = nextExam(plannerState.exams);
  const examDays = exam ? daysUntil(exam.date) : null;
  const deadlineGroups = groupDeadlines(plannerState.deadlines);
  const lateTasks = deadlineGroups.find((g) => g.key === "late")?.items ?? [];
  const nextOpenTask = deadlineGroups[0]?.items[0] ?? null;
  const classNext = nextClass(plannerState.classes, new Date());
  const todayClasses = plannerState.classes.filter((c) => c.weekday === weekdayIndex(new Date())).length;

  /* One clear "do this next" answer, so the dashboard never asks the user to decide. */
  const nextAction: { href: string; icon: IconName; tone: string; title: string; sub: string; cta: string } = (() => {
    if (lateTasks.length) {
      const t = lateTasks[0];
      return { href: "/planner", icon: "flag", tone: "text-bad", title: `${fa(lateTasks.length)} تکلیف عقب‌افتاده`, sub: `${t.title} · ${fa(Math.abs(daysUntil(t.due)))} روز تأخیر`, cta: "پیگیری" };
    }
    if (exam && examDays !== null && examDays <= 10) {
      return { href: "/focus", icon: "calendar", tone: "text-reward", title: `تا ${exam.title}: ${examDays === 0 ? "امروز" : `${fa(examDays)} روز`}`, sub: "مرور و تمرین برای امتحان", cta: "تمرکز" };
    }
    if (due > 0) {
      return { href: "/learn?tab=review", icon: "cards", tone: "text-growth", title: `${fa(due)} کارت آماده مرور`, sub: "مرور فاصله‌دار امروز", cta: "مرور" };
    }
    if (nextOpenTask) {
      return { href: "/planner", icon: "note", tone: "text-accent", title: nextOpenTask.title, sub: `تحویل ${daysUntil(nextOpenTask.due) === 0 ? "امروز" : `${fa(Math.max(0, daysUntil(nextOpenTask.due)))} روز دیگر`} · ${nextOpenTask.subject || "عمومی"}`, cta: "تکالیف" };
    }
    if (classNext) {
      return { href: "/planner", icon: "clock", tone: "text-accent", title: `کلاس بعدی: ${classNext.slot.title}`, sub: `${classNext.inDays === 0 ? "امروز" : `${fa(classNext.inDays)} روز دیگر`} · ${fa(classNext.slot.start)}`, cta: "برنامه" };
    }
    return { href: "/focus", icon: "timer", tone: "text-accent", title: "یک جلسه تمرکز شروع کن", sub: dayItems.length ? `${fa(dayItems.length)} جلسه برای امروز` : "برنامه امروز خالی است", cta: "شروع" };
  })();
  const heroFrac = session?.plannedSeconds ? Math.min(1, session.elapsedMs / 1000 / session.plannedSeconds) : 0;
  const doneToday = dayItems.filter((p) => (p.doneMinutes ?? 0) >= p.minutes).length;
  const focusMinutes = me.prefs.pomodoro.focus;
  const quick = [
    { href: "/learn", icon: "book" as const, label: "یادگیری", meta: due ? `${fa(due)} مرور` : "برنامه هفته", tone: "text-growth" },
    { href: "/planner", icon: "calendar" as const, label: "برنامه", meta: exam ? `${fa(examDays ?? 0)} روز تا امتحان` : `${fa(todayClasses)} کلاس امروز`, tone: "text-reward" },
    { href: "/rooms", icon: "door" as const, label: "اتاق‌ها", meta: rooms.data?.items.length ? `${fa(rooms.data.items.length)} اتاق` : "ساخت اتاق", tone: "text-accent" },
    { href: "/stats", icon: "chart" as const, label: "آمار", meta: stats.data?.sessions.completed ? `${fa(stats.data.sessions.completed)} جلسه` : "روند هفته", tone: "text-ok" },
  ];

  return (
    <>
      {/* ══ Mobile: single screen dashboard ══ */}
      <div className="m-page lg:hidden">
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10.5px] text-dim">{dateFa(TODAY, { weekday: "long", day: "numeric", month: "long" })}</p>
            <h1 className="tech truncate text-[19px] font-semibold leading-snug text-ink">{greet}، {me.user.displayName}</h1>
          </div>
          {due > 0 && <Link href="/learn?tab=review" className="chip !border-reward/40 !bg-reward/10 !text-reward">{fa(due)} کارت مرور</Link>}
        </div>

        <div className="m-card shrink-0 overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-3.5 py-3">
            <div className="min-w-0">
              <p className="truncate text-[10.5px] text-dim">{session ? (session.kind === "break" ? "استراحت — نفس بگیر" : session.intention || "جلسه تمرکز") : `پومودورو · ${fa(focusMinutes)} دقیقه`}</p>
              {session ? <TimerReadout key={`${session.id}:${session.elapsedMs}:${session.status}`} s={session} /> : <p className="timer-readout ltr">{clock(focusMinutes * 60)}</p>}
            </div>
            <span className="relative grid h-11 w-11 shrink-0 place-items-center" aria-hidden="true">
              <svg width="44" height="44" viewBox="0 0 48 48" className="-rotate-90">
                <circle cx="24" cy="24" r="20" fill="none" stroke="var(--color-line)" strokeWidth="3" />
                <circle cx="24" cy="24" r="20" fill="none" stroke="var(--color-accent)" strokeWidth="3" strokeLinecap="round" strokeDasharray={125.66} strokeDashoffset={125.66 * (1 - heroFrac)} />
              </svg>
              <Icon name="play" size={13} className="absolute text-accent" />
            </span>
            <Link href="/focus" className="cta !w-auto shrink-0 !px-4 !text-[13px]"><Icon name={session ? "pause" : "play"} size={14} />{session ? "ادامه" : "شروع"}</Link>
          </div>
        </div>

        <Link href={nextAction.href} className="m-tile flex items-center gap-2.5 px-3 py-2">
          <Icon name={nextAction.icon} size={16} className={`shrink-0 ${nextAction.tone}`} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[12px] font-medium text-ink">{nextAction.title}</span>
            <span className="block truncate text-[10px] text-dim">{nextAction.sub}</span>
          </span>
          <span className="chip !h-6 shrink-0 !px-2 !text-[10px]">{nextAction.cta}</span>
        </Link>

        <div className="today-strip !py-2.5">
          <div><span className="strip-val text-accent ltr">{hm(stats.data?.focus.todaySeconds ?? 0)}</span><span className="strip-lbl">تمرکز امروز</span></div>
          <div><span className="strip-val text-growth">{fa(doneToday)}<span className="text-[11px] text-mute">/{fa(dayItems.length)}</span></span><span className="strip-lbl">جلسه انجام‌شده</span></div>
          <div><span className="strip-val text-reward ltr">{hm(stats.data?.focus.weekSeconds ?? 0)}</span><span className="strip-lbl">تمرکز این هفته</span></div>
        </div>

        <div className="grid grid-cols-4 gap-2">
          {quick.map((q) => (
            <Link key={q.href} href={q.href} className="m-tile flex flex-col items-center gap-1 px-1 py-2.5">
              <Icon name={q.icon} size={18} className={q.tone} />
              <span className="text-[11px] font-medium text-ink">{q.label}</span>
              <span className="w-full truncate text-center text-[9.5px] text-dim">{q.meta}</span>
            </Link>
          ))}
        </div>

        <div className="m-card m-grow flex min-h-0 flex-col p-3">
          <div className="mb-1.5 flex shrink-0 items-center justify-between gap-2">
            <h2 className="section-title">جلسات امروز</h2>
            <Link href="/learn" className="section-link !min-h-0 !px-0">برنامه<Icon name="chevron" size={13} /></Link>
          </div>
          {plan.loading ? <Skeleton className="h-16" /> : !dayItems.length ? (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1.5 text-center">
              <p className="text-xs text-mute">برای امروز جلسه‌ای ثبت نشده.</p>
              <Link href="/learn" className="btn btn-sm btn-outline">افزودن به برنامه</Link>
            </div>
          ) : (
            <ul className="m-scroll -mx-0.5 min-h-0 flex-1 space-y-1.5 px-0.5">
              {dayItems.map((p) => {
                const done = (p.doneMinutes ?? 0) >= p.minutes;
                const current = (p.doneMinutes ?? 0) > 0 && !done;
                return (
                  <li key={p.id}>
                    <Link href="/focus" className="m-tile flex items-center gap-2 px-2.5 py-2">
                      <span className="h-7 w-1 shrink-0 rounded-full" style={{ background: p.color ?? "var(--color-accent)" }} />
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-[12px] font-medium ${done ? "text-mute line-through" : "text-ink"}`}>{p.note || p.subject || "جلسه مطالعه"}</span>
                        <span className="block truncate text-[10px] text-dim">{p.subject ?? "عمومی"} · {fa(p.minutes)} دقیقه{done ? " · انجام شد" : current ? " · در حال انجام" : ""}</span>
                      </span>
                      <Icon name={done ? "check" : "play"} size={13} className={done ? "text-ok" : "text-accent"} />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* ══ Desktop ══ */}
      <div className="hidden lg:block">
      <PageHeader
        title={`${greet}، ${me.user.displayName}`}
        sub="امروز چه کاری از همه مهم‌تر است: مرور موعددار، تکلیف نزدیک، یا یک جلسه تمرکز؟"
        actions={<>
          <Link href="/planner" className="btn btn-outline btn-sm"><Icon name="calendar" size={14} />برنامه‌ریزی</Link>
          <Link href="/learn?tab=plan" className="btn btn-outline btn-sm"><Icon name="book" size={14} />برنامه مطالعه</Link>
          <Link href="/focus" className="btn btn-primary btn-sm"><Icon name="play" size={13} />شروع تمرکز</Link>
        </>}
      />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_348px]">
        {/* Primary column */}
        <div className="min-w-0 space-y-5">
          <Card>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <h2 className="h-section">برنامه هفتگی</h2>
                <span className="text-xs text-mute">{WEEKDAYS_FA[day]} · {dateFa(weekDates[day], { day: "numeric", month: "long" })}</span>
              </div>
              {picked !== null && picked !== today && <button onClick={() => setPicked(null)} className="text-xs text-accent">بازگشت به امروز</button>}
            </div>

            {plan.loading ? <Skeleton className="h-24" /> : (
              <>
                <div className="week-grid" role="tablist" aria-label="روزهای هفته">
                  {weekDates.map((d, i) => {
                    const cellItems = items.filter((p) => p.weekday === i);
                    const doneAll = i === today && cellItems.length > 0 && cellItems.every((p) => (p.doneMinutes ?? 0) >= p.minutes);
                    return (
                      <button key={i} type="button" role="tab" aria-selected={day === i} className="day-cell" onClick={() => setPicked(i)}>
                        <span className="day-letter">{DAY_SHORT[i]}</span>
                        <span className="day-num">{dateFa(d, { day: "numeric" })}</span>
                        {doneAll ? (
                          <span className="day-tag !bg-ok/15 !text-ok">انجام شد</span>
                        ) : i === today ? (
                          <span className="day-tag">امروز</span>
                        ) : (
                          <span className="day-dots">
                            {cellItems.slice(0, 3).map((p) => <span key={p.id} className="dot" style={{ background: p.color ?? "var(--color-accent)" }} />)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line pt-3.5">
                  {subjects.length ? subjects.map(([name, color]) => (
                    <span key={name} className="legend-item"><span className="dot" style={{ background: color }} />{name}</span>
                  )) : <span className="legend-item"><span className="dot bg-dim" />برنامه‌ای ثبت نشده</span>}
                </div>
              </>
            )}
          </Card>

          <Card>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <h2 className="h-section">جلسات {day === today ? "امروز" : WEEKDAYS_FA[day]}</h2>
                <span className="tech text-xs text-mute" dir="rtl">{fa(dayItems.length)} جلسه · {fa(dayMinutes)} دقیقه</span>
              </div>
              <Link href="/focus" className="text-xs text-accent">افزودن جلسه</Link>
            </div>

            {plan.loading ? <Skeleton className="h-32" /> : !dayItems.length ? (
              <Empty icon="calendar" title="برای این روز جلسه‌ای نیست" text="از برنامه هفتگی، جلسه‌های مطالعه را اضافه کنید." action={<Link href="/learn?tab=plan"><Button size="sm">ویرایش برنامه</Button></Link>} />
            ) : (
              <div className="session-well">
                {dayItems.map((p) => {
                  const done = p.doneMinutes ?? 0;
                  const complete = day === today && done >= p.minutes;
                  const current = day === today && done > 0 && !complete;
                  return (
                    <div key={p.id} className={`session-row ${current ? "current" : ""}`}>
                      <span aria-hidden="true" className={`grid h-5 w-5 shrink-0 place-items-center rounded-[6px] border ${complete ? "border-ok bg-ok/15 text-ok" : "border-line-strong bg-raised text-transparent"}`}>
                        <Icon name="check" size={12} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className={`session-title ${complete ? "text-mute line-through" : ""}`}>{p.note || p.subject || "جلسه مطالعه"}</p>
                        <p className="session-meta">{p.subject ?? "عمومی"}{day === today && done > 0 ? ` · ${fa(done)} از ${fa(p.minutes)} دقیقه` : ""}</p>
                      </div>
                      <span className={`hidden shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] sm:inline ${complete ? "bg-ok/12 text-ok" : current ? "bg-growth/14 text-growth" : "bg-accent/12 text-accent"}`}>
                        {complete ? "انجام شد" : current ? "در حال انجام" : "برنامه"}
                      </span>
                      <span className="session-time hidden sm:inline">{fa(p.minutes)} دقیقه</span>
                      <Link href="/focus" className="focus-trigger" aria-label={`شروع تمرکز برای ${p.note || p.subject}`}><Icon name="play" size={13} /></Link>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>

        {/* Right rail */}
        <aside className="min-w-0 space-y-5">
          <Card className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="h-section">مرکز تمرکز</h2>
              <span className="tag">{session ? (session.status === "running" ? "در حال اجرا" : "متوقف") : "آماده"}</span>
            </div>
            <div className="timer-display">
              {session ? <TimerReadout key={`${session.id}:${session.elapsedMs}:${session.status}`} s={session} /> : <p className="timer-readout ltr">{clock(focusMinutes * 60)}</p>}
              <p className="timer-label">{session?.intention || (session ? "جلسه جاری" : `پومودورو · ${fa(focusMinutes)} دقیقه تمرکز`)}</p>
            </div>
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <Link href="/focus" className="btn btn-primary">{session ? "بازگشت به جلسه" : "شروع تمرکز"}</Link>
              <Link href="/stats" className="btn" aria-label="آمار تمرکز"><Icon name="chart" size={15} /></Link>
            </div>
          </Card>

          <Card>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="h-section">برنامه‌ریزی</h2>
              <Link href="/planner" className="text-xs text-accent">مدیریت</Link>
            </div>
            {exam ? (
              <div className="mb-3 rounded-[14px] border border-reward/30 bg-reward/8 px-3 py-2.5">
                <p className="flex items-center justify-between gap-2 text-[13px] font-semibold text-ink">
                  <span className="min-w-0 truncate">{exam.title}</span>
                  <span className="chip !h-6 shrink-0 !border-transparent !bg-reward/15 !px-2 !text-[10.5px] !text-reward">{examDays === 0 ? "امروز" : `${fa(examDays ?? 0)} روز`}</span>
                </p>
                <p className="mt-0.5 text-[11px] text-dim">{exam.subject || "بدون درس"} · {dateFa(new Date(`${exam.date}T00:00:00`), { weekday: "short", day: "numeric", month: "long" })}{exam.time ? ` · ${fa(exam.time)}` : ""}</p>
              </div>
            ) : (
              <p className="mb-3 text-xs text-mute">امتحانی ثبت نشده؛ با ثبت تاریخ، شمارش معکوس اینجا می‌آید.</p>
            )}
            {deadlineGroups.length ? (
              <ul className="space-y-1.5">
                {deadlineGroups.flatMap((g) => g.items).slice(0, 3).map((t) => {
                  const d = daysUntil(t.due);
                  return (
                    <li key={t.id} className="flex items-center gap-2 text-xs">
                      <Icon name="note" size={13} className={d < 0 ? "text-bad" : d === 0 ? "text-reward" : "text-accent"} />
                      <span className="min-w-0 flex-1 truncate text-ink">{t.title}</span>
                      <span className={`shrink-0 text-[10.5px] ${d < 0 ? "text-bad" : "text-dim"}`}>{d < 0 ? `${fa(Math.abs(d))} روز تأخیر` : d === 0 ? "امروز" : `${fa(d)} روز`}</span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-xs text-mute">تکلیفی در صف نیست.</p>
            )}
            {classNext && <p className="mt-3 flex items-center gap-1.5 border-t border-line pt-2.5 text-[11px] text-dim"><Icon name="clock" size={12} />کلاس بعدی: {classNext.slot.title} · {classNext.inDays === 0 ? "امروز" : `${fa(classNext.inDays)} روز دیگر`} {fa(classNext.slot.start)}</p>}
          </Card>

          {!dismissed && (
            <div className="ai-card">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="ai-icon" aria-hidden="true"><Icon name="cards" size={15} /></span>
                  <span className="text-[13px] font-semibold">مرور فاصله‌دار</span>
                </div>
                <span className="pill !border-transparent !bg-growth/10 !px-2 !text-[10px] !text-growth">قاعده‌بنیاد</span>
              </div>
              <div className="ai-notch">
                <strong className="text-ink">مرور فاصله‌دار:</strong>{" "}
                {due ? <>{fa(due)} کارت امروز موعد مرور دارند؛ یک جلسه مرور کوتاه برای تثبیت حافظه اضافه کنیم؟</> : <>همه کارت‌ها مرور شده‌اند. یک جلسه مرور آزاد برای تثبیت بهتر پیشنهاد می‌شود.</>}
              </div>
              <div className="flex items-center gap-2">
                <Link href="/learn?tab=review" className="btn btn-primary btn-sm flex-1">شروع مرور</Link>
                <button type="button" className="btn btn-sm" onClick={() => setDismissed(true)}>بعداً</button>
              </div>
            </div>
          )}

          <Card>
            <div className="mb-3.5 flex items-center justify-between">
              <h2 className="h-section">پیشرفت هفته</h2>
              <Link href="/stats" className="text-xs text-accent">جزئیات</Link>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="stat-cell">
                <span className="stat-label"><Icon name="check" size={13} />جلسات کامل</span>
                <span className="stat-value">{fa(stats.data?.sessions.completed ?? 0)}</span>
              </div>
              <div className="stat-cell">
                <span className="stat-label"><Icon name="clock" size={13} />زمان مطالعه</span>
                <span className="stat-value">{fa(Math.round((stats.data?.focus.weekSeconds ?? 0) / 60))}<span className="stat-unit">دقیقه</span></span>
              </div>
              <div className="stat-cell">
                <span className="stat-label"><Icon name="flame" size={13} />رشته پیوسته</span>
                <span className="stat-value">{fa(me.user.streak)}<span className="stat-unit">روز</span></span>
              </div>
              <div className="stat-cell">
                <span className="stat-label"><Icon name="target" size={13} />ثبات مطالعه</span>
                <span className="stat-value">{fa(Math.round((stats.data?.consistency.ratio ?? 0) * 100))}<span className="stat-unit">٪</span></span>
              </div>
            </div>
            <div className="mt-3.5 border-t border-line pt-3">
              <div className="mb-1.5 flex items-center justify-between text-[11px] text-mute"><span>سطح {fa(me.user.level)}</span><span className="tech ltr">{fa(me.user.xp)} / {fa(me.user.nextLevelXp)} XP</span></div>
              <Progress value={(me.user.xp - me.user.levelStartXp) / Math.max(1, me.user.nextLevelXp - me.user.levelStartXp)} tone="growth" label="پیشرفت سطح" />
            </div>
          </Card>
        </aside>
      </div>

      {/* Social + rooms */}
      <div className="mt-5 grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Card>
          <div className="mb-3.5 flex items-start justify-between gap-2">
            <div>
              <h2 className="h-section">اتاق‌های فعال</h2>
              <p className="text-xs text-mute">با تایمر همگام، مستقیم وارد محیط سه‌بعدی شوید</p>
            </div>
            <Link href="/rooms" className="btn btn-sm">همه اتاق‌ها</Link>
          </div>
          {rooms.loading ? <Skeleton className="h-24" /> : !activeRooms.length ? <Empty icon="door" title="اتاق عمومی فعالی نیست" text="اولین اتاق را بسازید و دوستانتان را دعوت کنید." action={<Link href="/rooms"><Button size="sm">ساخت اتاق</Button></Link>} /> : (
            <div className="space-y-2">
              {activeRooms.map((r) => (
                <div key={r.id} className="session-row">
                  <RoomThumb env={r.environment} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="session-title">{r.name}</p>
                      {r.role === "owner" && <Badge tone="accent">مالک</Badge>}
                    </div>
                    <p className="session-meta">{ENV_META[r.environment]?.name}{r.owner ? ` · ${r.owner}` : ""}</p>
                    <span className="mt-1 flex items-center gap-1.5 text-[10.5px] text-ok"><span className="status-dot" /><span className="num">{fa(r.online)}</span> آنلاین</span>
                  </div>
                  <Button size="sm" variant={r.online ? "primary" : "default"} onClick={() => join(r)}>ورود</Button>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <div className="mb-3.5 flex items-start justify-between gap-2">
            <div>
              <h2 className="h-section">دوستان آنلاین</h2>
              <p className="text-xs text-mute">حضور زنده دوستان شما</p>
            </div>
            <Link href="/friends" className="text-xs text-accent">مدیریت</Link>
          </div>
          {friends.loading ? <Skeleton className="h-20" /> : !online.length ? <p className="text-sm text-mute">اکنون دوستی آنلاین نیست.</p> : (
            <ul className="space-y-2">
              {online.slice(0, 3).map((f) => (
                <li key={f.id} className="flex items-center gap-2.5 rounded-[12px] border border-line bg-bg/40 px-2.5 py-2">
                  <span className="avatar-circle h-8 w-8 text-[11px]">{f.displayName.slice(0, 1)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-medium">{f.displayName}</span>
                    <span className="flex items-center gap-1.5 text-[10.5px] text-dim"><span className="status-dot" />{f.room ? "در حال مطالعه" : "آنلاین"}</span>
                  </span>
                  {f.room ? <Link href={roomHref(f.room.id)} className="btn btn-sm">پیوستن</Link> : <span className="text-[11px] text-dim">آنلاین</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <p className="mt-5 text-[11px] text-dim">امروز {secondsLabel(stats.data?.focus.todaySeconds ?? 0)} تمرکز ثبت‌شده — فقط زمان واقعی تمرکز شمرده می‌شود.</p>
      </div>
    </>
  );
}
