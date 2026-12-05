"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useApp } from "@/components/app-provider";
import { Icon } from "@/components/icons";
import { Badge, Button, Card, Empty, Kpi, PageHeader, Progress, Skeleton, useToast } from "@/components/ui";
import { api, useApi } from "@/lib/client/api";
import { roomHref } from "@/lib/client/static-mode";
import { fa, secondsLabel } from "@/lib/client/format";
import { WEEKDAYS_FA } from "@/lib/shared/catalog";
import { ENV_META, type EnvId } from "@/lib/shared/world";

interface RoomItem { id: string; name: string; environment: EnvId; visibility: string; maxMembers: number; online: number; owner?: string; role?: string }

function RoomThumb({ env }: { env: EnvId }) {
  const accent = ENV_META[env]?.accent ?? "#7CC7EE";
  return (
    <span
      className="relative grid h-[58px] w-[74px] shrink-0 place-items-center overflow-hidden rounded-[10px] border border-line"
      style={{ background: `radial-gradient(circle at 32% 24%, ${accent}38, transparent 66%), linear-gradient(160deg, #16243a, #0d1522)` }}
      aria-hidden="true"
    >
      <Icon name="cube" size={20} style={{ color: accent }} />
      <span className="absolute inset-x-0 bottom-0 h-1" style={{ background: `linear-gradient(90deg, transparent, ${accent}66, transparent)` }} />
    </span>
  );
}

export default function HomePage() {
  const { me } = useApp();
  const router = useRouter();
  const toast = useToast();
  const stats = useApi<any>("/stats");
  const goals = useApi<{ items: any[] }>("/goals");
  const plan = useApi<{ today: number; items: any[] }>("/plan");
  const active = useApi<{ session: any }>("/focus/active");
  const friends = useApi<{ friends: any[] }>("/friends", { interval: 20000 });
  const rooms = useApi<{ items: RoomItem[] }>("/rooms?scope=public", { interval: 12000 });
  const hour = new Date().getHours();
  const greet = hour < 5 ? "شب بخیر" : hour < 12 ? "صبح بخیر" : hour < 18 ? "روز بخیر" : "عصر بخیر";
  const todayPlan = plan.data?.items.filter((p) => p.weekday === plan.data!.today) ?? [];
  const plannedMinutes = todayPlan.reduce((a, p) => a + (p.minutes ?? 0), 0);
  const todayMinutes = (stats.data?.focus.todaySeconds ?? 0) / 60;
  const openGoals = (goals.data?.items ?? []).filter((g) => !g.completedAt && !g.expired).slice(0, 4);
  const online = (friends.data?.friends ?? []).filter((f) => f.online);
  const activeRooms = (rooms.data?.items ?? []).slice(0, 3);

  const join = async (room: RoomItem) => {
    try {
      if (room.role) { router.push(roomHref(room.id)); return; }
      const r = await api<{ roomId: string }>(`/rooms/${room.id}/join`, { body: {} });
      router.push(roomHref(r.roomId));
    } catch (e) { toast((e as Error).message, "bad"); }
  };

  return (
    <>
      <PageHeader eyebrow="نمای کلی امروز" title={`${greet}، ${me.user.displayName}`} sub="از اینجا می‌توانید در کمترین زمان کار بعدی‌تان را شروع کنید." />

      {active.data?.session && (
        <Link href="/focus" className="card card-hover mb-5 flex items-center justify-between gap-3 !border-accent/40 px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="relative grid h-9 w-9 place-items-center rounded-full bg-accent/12 text-accent">
              <Icon name="timer" size={18} /><span className="absolute inset-0 animate-ping rounded-full border border-accent/30" />
            </span>
            <div>
              <p className="font-semibold">جلسه {active.data.session.kind === "break" ? "استراحت" : "تمرکز"} در جریان است</p>
              <p className="text-sm text-mute">{active.data.session.intention || "برای ادامه به مرکز تمرکز بروید"}</p>
            </div>
          </div>
          <Icon name="chevron" className="-rotate-90 text-accent" />
        </Link>
      )}

      {/* KPI row */}
      <div className="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi
          label="تمرکز امروز"
          tag={<span className="tag">{plannedMinutes ? `هدف ${fa(plannedMinutes)} دقیقه` : "امروز"}</span>}
          value={stats.data ? secondsLabel(stats.data.focus.todaySeconds) : <Skeleton className="h-8 w-20" />}
          foot={plannedMinutes ? `${Math.round(Math.min(100, (todayMinutes / plannedMinutes) * 100))}٪ از برنامه امروز` : "جلسات تکمیل‌شده شمرده می‌شوند"}
        >
          {plannedMinutes > 0 && <div className="mt-3"><Progress value={todayMinutes / plannedMinutes} tone="accent" label="پیشرفت هدف امروز" /></div>}
        </Kpi>
        <Kpi
          label="رشته پیوسته"
          tag={<span className={`tag ${me.user.streak ? "!border-reward/35 !bg-reward/12 !text-reward" : ""}`}>{me.user.streak ? "فعال" : "شروع"}</span>}
          value={<>{fa(me.user.streak)} <span className="text-sm font-medium text-mute">روز</span></>}
          foot={me.user.streak ? "برای حفظ رشته امروز یک جلسه ثبت کنید" : "با یک جلسه تمرکز امروز شروع کنید"}
        />
        <Kpi
          label="تمرکز این ماه"
          tag={<span className="tag !border-growth/30 !bg-growth/12 !text-growth">مجموع</span>}
          value={stats.data ? secondsLabel(stats.data.focus.monthSeconds) : <Skeleton className="h-8 w-20" />}
          foot={`میانگین هر جلسه ${fa(stats.data?.sessions.avgMinutes ?? 0)} دقیقه`}
        />
        <Kpi
          label="کارت‌های مرور"
          tag={<span className="tag !border-ok/30 !bg-ok/12 !text-ok">فاصله‌دار</span>}
          value={<>{fa(me.dueCards)} <span className="text-sm font-medium text-mute">کارت</span></>}
          foot={me.dueCards ? "امروز موعد مرور این کارت‌هاست" : "همه کارت‌ها مرور شده‌اند"}
        >
          <div className="mt-3">
            <Link href="/learn?tab=review" className="btn btn-primary btn-sm w-full">
              <Icon name="cards" size={14} />{me.dueCards ? "شروع مرور" : "مرور آزاد"}
            </Link>
          </div>
        </Kpi>
      </div>

      {/* Rooms + side column */}
      <div className="mb-5 grid gap-4 lg:grid-cols-[1.55fr_1fr]">
        <Card pad={false} className="p-5">
          <div className="mb-3.5 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="h-section">اتاق‌های فعال</h2>
              <p className="text-xs text-mute">با تایمر همگام، مستقیم وارد محیط سه‌بعدی شوید</p>
            </div>
            <Link href="/rooms" className="btn btn-sm">همه اتاق‌ها<Icon name="chevron" size={14} className="-rotate-90" /></Link>
          </div>
          {rooms.loading ? <div className="space-y-2.5"><Skeleton className="h-[74px]" /><Skeleton className="h-[74px]" /></div>
            : !activeRooms.length ? <Empty icon="door" title="اتاق عمومی فعالی نیست" text="اولین اتاق را بسازید و دوستانتان را دعوت کنید." action={<Link href="/rooms"><Button size="sm">ساخت اتاق</Button></Link>} />
            : (
              <div className="space-y-2.5">
                {activeRooms.map((r) => (
                  <div key={r.id} className="flex items-center gap-3 rounded-[12px] border border-line bg-raised/40 p-2.5 transition-colors hover:border-line-strong">
                    <RoomThumb env={r.environment} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-[13.5px] font-semibold">{r.name}</p>
                        {r.role === "owner" && <Badge tone="accent">مالک</Badge>}
                      </div>
                      <p className="truncate text-[11px] text-mute">{ENV_META[r.environment]?.name}{r.owner ? ` · ${r.owner}` : ""}</p>
                      <div className="mt-1 flex items-center gap-2 text-[11px]">
                        <span className="flex items-center gap-1.5 text-ok"><span className="status-dot" /><span className="num">{fa(r.online)}</span> آنلاین</span>
                        <span className="text-dim">از <span className="num">{fa(r.maxMembers)}</span> نفر</span>
                      </div>
                    </div>
                    <Button size="sm" variant={r.online ? "primary" : "default"} onClick={() => join(r)}>ورود</Button>
                  </div>
                ))}
              </div>
            )}
        </Card>

        <div className="flex flex-col gap-4">
          <Card pad={false} className="p-5">
            <div className="mb-3 flex items-start justify-between gap-2">
              <div>
                <h2 className="h-section">دوستان آنلاین</h2>
                <p className="text-xs text-mute">حضور زنده دوستان شما</p>
              </div>
              <Link href="/friends" className="text-xs text-accent">مدیریت</Link>
            </div>
            {friends.loading ? <Skeleton className="h-20" /> : !online.length ? <p className="text-sm text-mute">اکنون دوستی آنلاین نیست.</p> : (
              <ul className="space-y-2">
                {online.slice(0, 3).map((f) => (
                  <li key={f.id} className="flex items-center gap-2.5 rounded-[10px] border border-line bg-raised/40 px-2.5 py-2">
                    <span className="avatar-circle h-8 w-8 text-[11px]">{f.displayName.slice(0, 1)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-medium">{f.displayName}</span>
                      <span className="flex items-center gap-1.5 text-[10.5px] text-dim"><span className="status-dot" />{f.room ? "در حال مطالعه" : "آنلاین"}</span>
                    </span>
                    {f.room ? <Link href={roomHref(f.room.id)} className="btn btn-sm">پیوستن</Link> : <span className="text-[11px] text-dim">آنلاین</span>}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="relative flex-1 overflow-hidden">
            <div aria-hidden="true" className="pointer-events-none absolute -left-8 -top-10 h-36 w-36 rounded-full bg-growth/12 blur-2xl" />
            <div className="relative">
              <div className="flex items-center justify-between">
                <h2 className="h-section">شروع سریع تمرکز</h2>
                <span className="tag">پومودورو</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-mute">یک بلوک ۲۵ دقیقه‌ای تمرکز عمیق شروع کنید؛ پیشرفت به‌صورت خودکار در آمار ثبت می‌شود.</p>
              <div className="mt-3.5 flex flex-wrap gap-2">
                <Link href="/focus" className="btn btn-primary btn-sm"><Icon name="play" size={14} />شروع ۲۵ دقیقه</Link>
                <Link href="/rooms" className="btn btn-sm">پیوستن به اتاق</Link>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Plan + goals */}
      <div className="grid gap-4 lg:grid-cols-[1.55fr_1fr]">
        <Card>
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="h-section">برنامه امروز <span className="text-sm font-normal text-dim">({WEEKDAYS_FA[plan.data?.today ?? 0]})</span></h2>
              <p className="text-xs text-mute">جلسات پیشنهادی امروز از برنامه هفتگی</p>
            </div>
            <Link className="btn btn-sm" href="/learn?tab=plan">ویرایش</Link>
          </div>
          {plan.loading ? <Skeleton className="h-24" /> : !todayPlan.length ? <Empty icon="calendar" title="برای امروز برنامه‌ای ندارید" text="در بخش یادگیری، برنامه هفتگی بسازید." action={<Link href="/learn?tab=plan"><Button size="sm">ساخت برنامه</Button></Link>} /> : (
            <ul className="space-y-3.5">
              {todayPlan.map((p) => (
                <li key={p.id}>
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
                    <span className="truncate">{p.subject ?? "عمومی"}{p.note ? ` — ${p.note}` : ""}</span>
                    <span className="num shrink-0 text-xs text-mute">{fa(p.doneMinutes ?? 0)} / {fa(p.minutes)} دقیقه</span>
                  </div>
                  <Progress value={(p.doneMinutes ?? 0) / p.minutes} tone="ok" label={p.subject ?? "برنامه"} />
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="h-section">اهداف فعال</h2>
              <p className="text-xs text-mute">پیشرفت اهداف اخیر شما</p>
            </div>
            <Link className="text-xs text-accent" href="/learn?tab=goals">همه</Link>
          </div>
          {goals.loading ? <Skeleton className="h-20" /> : !openGoals.length ? <Empty icon="target" title="هدف فعالی ندارید" action={<Link href="/learn?tab=goals"><Button size="sm">ساخت هدف</Button></Link>} /> : (
            <div className="space-y-3.5">
              {openGoals.map((g) => (
                <div key={g.id}>
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
                    <span className="truncate">{g.title}</span>
                    <Badge tone={g.kind === "weekly" ? "growth" : "accent"}>{g.kind === "daily" ? "روزانه" : g.kind === "weekly" ? "هفتگی" : "بلندمدت"}</Badge>
                  </div>
                  <Progress value={g.progress / g.target} tone="accent" label={g.title} />
                  <p className="num mt-1 text-[11px] text-dim">{fa(g.progress)} از {fa(g.target)} {g.metric === "focus_minutes" ? "دقیقه" : g.metric === "manual" ? "" : "مورد"}</p>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-xs text-dim">
        <span>امروز {secondsLabel(stats.data?.focus.todaySeconds ?? 0)} تمرکز ثبت‌شده — فقط زمان واقعی تمرکز شمرده می‌شود.</span>
        <span className="flex items-center gap-1.5"><Icon name="shield" size={14} />پیشرفت شما روی این دستگاه ذخیره می‌شود</span>
      </div>
    </>
  );
}
