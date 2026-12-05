"use client";
import Link from "next/link";
import { useApp } from "@/components/app-provider";
import { Icon } from "@/components/icons";
import { Badge, Button, Card, Empty, PageHeader, Progress, Skeleton } from "@/components/ui";
import { useApi } from "@/lib/client/api";
import { roomHref } from "@/lib/client/static-mode";
import { fa, minutesLabel, secondsLabel } from "@/lib/client/format";
import { WEEKDAYS_FA } from "@/lib/shared/catalog";

export default function HomePage() {
  const { me } = useApp();
  const stats = useApi<any>("/stats");
  const goals = useApi<{ items: any[] }>("/goals");
  const plan = useApi<{ today: number; items: any[] }>("/plan");
  const active = useApi<{ session: any }>("/focus/active");
  const friends = useApi<{ friends: any[] }>("/friends", { interval: 20000 });
  const hour = new Date().getHours();
  const greet = hour < 5 ? "شب بخیر" : hour < 12 ? "صبح بخیر" : hour < 18 ? "روز بخیر" : "عصر بخیر";
  const todayPlan = plan.data?.items.filter((p) => p.weekday === plan.data!.today) ?? [];
  const openGoals = (goals.data?.items ?? []).filter((g) => !g.completedAt && !g.expired).slice(0, 4);
  const online = (friends.data?.friends ?? []).filter((f) => f.online);
  const tiles = [
    { label: "تمرکز امروز", value: stats.data ? secondsLabel(stats.data.focus.todaySeconds) : null, icon: "timer" as const, tone: "text-accent" },
    { label: "تمرکز این هفته", value: stats.data ? secondsLabel(stats.data.focus.weekSeconds) : null, icon: "calendar" as const, tone: "text-growth" },
    { label: "رشته پیوسته", value: `${fa(me.user.streak)} روز`, icon: "flame" as const, tone: "text-reward" },
    { label: "کارت‌های موعددار", value: fa(me.dueCards), icon: "cards" as const, tone: "text-ok" },
  ];
  return (
    <>
      <PageHeader title={`${greet}، ${me.user.displayName}`} sub="از اینجا می‌توانید در کمترین زمان کار بعدی‌تان را شروع کنید." />
      {active.data?.session && (
        <Link href="/focus" className="card mb-5 flex items-center justify-between gap-3 !border-accent/40 px-5 py-4 hover:bg-raised">
          <div className="flex items-center gap-3"><span className="h-2.5 w-2.5 animate-pulse rounded-full bg-accent" /><div><p className="font-semibold">جلسه {active.data.session.kind === "break" ? "استراحت" : "تمرکز"} در جریان است</p><p className="text-sm text-mute">{active.data.session.intention || "برای ادامه به مرکز تمرکز بروید"}</p></div></div>
          <Icon name="chevron" className="rotate-90" />
        </Link>
      )}
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Link href="/focus" className="card flex items-center gap-4 p-5 transition-colors hover:bg-raised"><span className="grid h-11 w-11 place-items-center rounded-full bg-accent/15 text-accent"><Icon name="timer" /></span><div><p className="font-semibold">شروع تمرکز</p><p className="text-xs text-mute">پومودورو، کرنومتر یا تایمر دلخواه</p></div></Link>
        <Link href="/world" className="card flex items-center gap-4 p-5 transition-colors hover:bg-raised"><span className="grid h-11 w-11 place-items-center rounded-full bg-reward/15 text-reward"><Icon name="cube" /></span><div><p className="font-semibold">ورود به جهان سه‌بعدی</p><p className="text-xs text-mute">شش محیط مطالعه</p></div></Link>
        <Link href="/learn?tab=review" className="card flex items-center gap-4 p-5 transition-colors hover:bg-raised"><span className="grid h-11 w-11 place-items-center rounded-full bg-growth/15 text-growth"><Icon name="cards" /></span><div><p className="font-semibold">مرور فلش‌کارت‌ها</p><p className="text-xs text-mute">{me.dueCards ? `${fa(me.dueCards)} کارت منتظر مرور است` : "کارتی برای مرور نیست"}</p></div></Link>
      </div>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <Card key={t.label}>
            <div className={`mb-2 flex items-center gap-2 text-xs text-mute`}><Icon name={t.icon} size={16} className={t.tone} />{t.label}</div>
            {t.value === null ? <Skeleton className="h-7" /> : <p className="num text-xl font-semibold">{t.value}</p>}
          </Card>
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="mb-3 flex items-center justify-between"><h2 className="h-section">برنامه امروز ({WEEKDAYS_FA[plan.data?.today ?? 0]})</h2><Link className="text-sm text-accent" href="/learn?tab=plan">ویرایش برنامه</Link></div>
          {plan.loading ? <Skeleton className="h-24" /> : !todayPlan.length ? <Empty icon="calendar" title="برای امروز برنامه‌ای ندارید" text="در بخش یادگیری، برنامه هفتگی بسازید." /> : (
            <ul className="space-y-3">{todayPlan.map((p) => (
              <li key={p.id}><div className="mb-1 flex justify-between text-sm"><span>{p.subject ?? "عمومی"}{p.note ? ` — ${p.note}` : ""}</span><span className="num text-mute">{fa(p.doneMinutes ?? 0)} / {fa(p.minutes)} دقیقه</span></div><Progress value={(p.doneMinutes ?? 0) / p.minutes} tone="ok" label={p.subject ?? "برنامه"} /></li>
            ))}</ul>
          )}
        </Card>
        <Card>
          <h2 className="h-section mb-3">دوستان آنلاین</h2>
          {friends.loading ? <Skeleton className="h-24" /> : !online.length ? <p className="text-sm text-mute">اکنون دوستی آنلاین نیست.</p> : (
            <ul className="space-y-2">{online.slice(0, 6).map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-2 text-sm"><span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-ok" />{f.displayName}</span>{f.room ? <Link href={roomHref(f.room.id)} className="text-xs text-accent">پیوستن</Link> : <span className="text-xs text-dim">آنلاین</span>}</li>
            ))}</ul>
          )}
        </Card>
        <Card className="lg:col-span-3">
          <div className="mb-3 flex items-center justify-between"><h2 className="h-section">اهداف فعال</h2><Link className="text-sm text-accent" href="/learn?tab=goals">همه اهداف</Link></div>
          {goals.loading ? <Skeleton className="h-20" /> : !openGoals.length ? <Empty icon="target" title="هدف فعالی ندارید" action={<Link href="/learn?tab=goals"><Button size="sm">ساخت هدف</Button></Link>} /> : (
            <div className="grid gap-4 sm:grid-cols-2">{openGoals.map((g) => (
              <div key={g.id}><div className="mb-1 flex items-center justify-between text-sm"><span className="truncate">{g.title}</span><Badge>{g.kind === "daily" ? "روزانه" : g.kind === "weekly" ? "هفتگی" : "بلندمدت"}</Badge></div><Progress value={g.progress / g.target} tone="accent" label={g.title} /><p className="num mt-1 text-xs text-dim">{fa(g.progress)} از {fa(g.target)} {g.metric === "focus_minutes" ? "دقیقه" : g.metric === "manual" ? "" : "مورد"}</p></div>
            ))}</div>
          )}
        </Card>
      </div>
      <p className="mt-6 text-xs text-dim">امروز: {minutesLabel((stats.data?.focus.todaySeconds ?? 0) / 60)} تمرکز ثبت‌شده — فقط زمان واقعی تمرکز شمرده می‌شود.</p>
    </>
  );
}
