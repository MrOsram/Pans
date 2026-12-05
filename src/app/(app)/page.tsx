"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useApp } from "@/components/app-provider";
import { Icon } from "@/components/icons";
import { Badge, Button, Card, Empty, PageHeader, Progress, Skeleton, useToast } from "@/components/ui";
import { api, useApi } from "@/lib/client/api";
import { roomHref } from "@/lib/client/static-mode";
import { dateFa, fa, secondsLabel } from "@/lib/client/format";
import { WEEKDAYS_FA } from "@/lib/shared/catalog";
import { ENV_META, type EnvId } from "@/lib/shared/world";

interface PlanItem { id: string; weekday: number; subject: string | null; color: string | null; minutes: number; doneMinutes: number | null; note: string }
interface RoomItem { id: string; name: string; environment: EnvId; visibility: string; maxMembers: number; online: number; owner?: string; role?: string }
interface LiveSession { id: string; kind: "focus" | "break"; status: string; plannedSeconds: number | null; elapsedMs: number; intention: string }

const TODAY = new Date();
const DAY_SHORT = ["شن", "یک", "دو", "سه", "چه", "پن", "جم"];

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

  return (
    <>
      <PageHeader
        title={`${greet}، ${me.user.displayName}`}
        sub="برنامه این هفته‌ات آماده است؛ یک جلسه انتخاب کن و تمرکز را شروع کن."
        actions={<>
          <Link href="/learn?tab=plan" className="btn btn-outline btn-sm"><Icon name="calendar" size={14} />برنامه هفتگی</Link>
          <Link href="/focus" className="btn btn-primary btn-sm"><Icon name="play" size={13} />شروع تمرکز</Link>
        </>}
      />

      {/* Mobile lead card — active room + live timer (reference-inspired) */}
      {(() => {
        const heroRoom = activeRooms.find((r) => r.online > 0) ?? activeRooms[0];
        const frac = session?.plannedSeconds ? Math.min(1, session.elapsedMs / 1000 / session.plannedSeconds) : 0;
        return (
          <div className="m-card mb-4 overflow-hidden lg:hidden">
            <div className="room-stage !h-[150px]">
              <div className="room-overlay">
                <h1 className="room-title">{heroRoom?.name ?? "سالن مطالعه"}</h1>
                <span className="room-presence">
                  <span className="presence-dot" />
                  {fa(heroRoom?.online ?? online.length)} آنلاین
                </span>
              </div>
            </div>
            <div className="flex flex-col gap-3 p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] text-dim">{session ? (session.kind === "break" ? "استراحت" : session.intention || "جلسه تمرکز") : "پومودورو · ۲۵ دقیقه"}</p>
                  {session ? <TimerReadout key={`${session.id}:${session.elapsedMs}:${session.status}`} s={session} /> : <p className="timer-readout ltr">25:00</p>}
                </div>
                <span className="relative grid h-12 w-12 shrink-0 place-items-center" aria-hidden="true">
                  <svg width="48" height="48" viewBox="0 0 48 48" className="-rotate-90">
                    <circle cx="24" cy="24" r="20" fill="none" stroke="var(--color-line)" strokeWidth="3" />
                    <circle cx="24" cy="24" r="20" fill="none" stroke="var(--color-accent)" strokeWidth="3" strokeLinecap="round" strokeDasharray={125.66} strokeDashoffset={125.66 * (1 - frac)} />
                  </svg>
                  <span className="absolute h-1.5 w-1.5 rounded-full bg-accent" />
                </span>
              </div>
              <Link href="/focus" className="cta"><Icon name="play" size={15} />{session ? "بازگشت به جلسه" : "شروع تمرکز"}</Link>
            </div>
          </div>
        );
      })()}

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
              {session ? <TimerReadout key={`${session.id}:${session.elapsedMs}:${session.status}`} s={session} /> : <p className="timer-readout ltr">25:00</p>}
              <p className="timer-label">{session?.intention || (session ? "جلسه جاری" : "پومودورو · ۲۵ دقیقه تمرکز")}</p>
            </div>
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <Link href="/focus" className="btn btn-primary">{session ? "بازگشت به جلسه" : "شروع تمرکز"}</Link>
              <Link href="/stats" className="btn" aria-label="آمار تمرکز"><Icon name="chart" size={15} /></Link>
            </div>
          </Card>

          {!dismissed && (
            <div className="ai-card">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="ai-icon" aria-hidden="true"><Icon name="cards" size={15} /></span>
                  <span className="text-[13px] font-semibold">مرور هوشمند</span>
                </div>
                <span className="ai-status"><span className="ai-dot" />فعال</span>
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
    </>
  );
}
