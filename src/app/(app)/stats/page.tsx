"use client";
import { useState } from "react";
import { Icon } from "@/components/icons";
import { BarChart, Card, Donut, ErrorState, PageHeader, Progress, Skeleton, Tabs, Tooltip } from "@/components/ui";
import { useApi } from "@/lib/client/api";
import { compactDuration, dateFa, fa, minutesLabel, secondsLabel } from "@/lib/client/format";
import { IS_STATIC } from "@/lib/client/static-mode";

const hm = compactDuration;

const DEF = {
  focus: "مجموع ثانیه‌های واقعیِ تمرکز در جلسه‌های پایان‌یافته (توقف‌ها و استراحت‌ها حساب نمی‌شوند)، به‌تفکیک روزِ محلی پایان جلسه.",
  completed: "جلسه‌ای که تا پایان زمان برنامه‌ریزی‌شده ادامه یافته است.",
  avg: "میانگین مدت واقعی جلسه‌های تمرکز با حداقل ۱ دقیقه.",
  consistency: "تعداد روزهای فعال در ۲۸ روز گذشته تقسیم بر ۲۸. روز فعال: حداقل ۱۰ دقیقه تمرکز.",
  goals: "هدف‌های کامل‌شده تقسیم بر هدف‌هایی که یا کامل شده‌اند یا مهلتشان گذشته (۹۰ روز اخیر).",
  reviews: "تعداد مرورهای فلش‌کارت در هر روز؛ بازیابی = مرورهایی با امتیاز «خوب» یا «آسان» به کل مرورها.",
  progress: "کارت‌های پخته (فاصله مرور ≥ ۲۱ روز) تقسیم بر همه کارت‌ها.",
};
function Metric({ label, value, def, sub }: { label: string; value: string; def: string; sub?: string }) {
  return (
    <div className="stat-cell">
      <div className="stat-label">{label}<Tooltip text={def}><span tabIndex={0} className="cursor-help text-dim" aria-label={`تعریف: ${def}`}><Icon name="info" size={13} /></span></Tooltip></div>
      <p className="stat-value">{value}</p>
      {sub && <p className="text-[10.5px] text-dim">{sub}</p>}
    </div>
  );
}

export default function StatsPage() {
  const { data, error, loading, reload } = useApi<any>("/stats");
  const [range, setRange] = useState<"daily" | "weekly" | "monthly">("daily");
  if (error) return <ErrorState message={error} retry={reload} />;
  if (loading || !data) return <><PageHeader title="آمار و تحلیل" /><div className="grid gap-4 sm:grid-cols-3"><Skeleton className="h-28" /><Skeleton className="h-28" /><Skeleton className="h-28" /></div></>;
  const series = data[range] as { date: string; minutes: number }[];
  const chart = series.map((d) => ({ label: range === "monthly" ? dateFa(d.date, { month: "short" }) : dateFa(d.date, { month: "numeric", day: "numeric" }), value: d.minutes }));
  const subs = data.subjects as { name: string; color: string; minutes: number }[];
  const totalSubj = subs.reduce((a, s) => a + s.minutes, 0);
  const noData = !data.sessions.finished && !data.learning.cards && !data.reviews.last14;
  return (
    <>
      {/* Mobile: one screen */}
      <div className="m-page lg:hidden">
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10.5px] text-dim">۲۸ روز اخیر</p>
            <h1 className="tech truncate text-[19px] font-semibold leading-snug text-ink">آمار و تحلیل</h1>
          </div>
          <span className="chip !h-8 !border-line !bg-raised">{fa(Math.round(data.consistency.ratio * 100))}٪ ثبات</span>
        </div>

        <div className="today-strip !py-2.5">
          <div><span className="strip-val text-accent ltr">{hm(data.focus.todaySeconds)}</span><span className="strip-lbl">امروز</span></div>
          <div><span className="strip-val text-growth ltr">{hm(data.focus.weekSeconds)}</span><span className="strip-lbl">این هفته</span></div>
          <div><span className="strip-val text-reward">{fa(data.sessions.completed)}</span><span className="strip-lbl">جلسه کامل</span></div>
        </div>

        <div className="m-card m-grow flex min-h-0 flex-col p-3">
          <div className="mb-1 flex shrink-0 items-center justify-between gap-2">
            <h2 className="section-title">زمان تمرکز</h2>
            <div className="flex gap-1">
              {([["daily", "۳۰ روز"], ["weekly", "۸ هفته"], ["monthly", "۶ ماه"]] as const).map(([k, l]) => (
                <button key={k} type="button" aria-pressed={range === k} onClick={() => setRange(k)}
                  className={`chip !h-6 !px-2 !text-[10px] ${range === k ? "!border-accent/60 !bg-accent/12 !text-accent" : ""}`}>{l}</button>
              ))}
            </div>
          </div>
          <div className="m-grow flex min-h-0 flex-col justify-center">
            <BarChart data={chart} height={132} labelEvery={range === "daily" ? 5 : 1} format={(v) => fa(v)} />
          </div>
        </div>

        <div className="m-card p-3">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <h2 className="section-title">توزیع موضوع‌ها</h2>
            <span className="text-[10px] text-dim">۳۰ روز</span>
          </div>
          {!subs.length ? <p className="text-[11px] text-mute">داده‌ای ثبت نشده.</p> : (
            <div className="space-y-1.5">
              {subs.slice(0, 4).map((x) => (
                <div key={x.name}>
                  <div className="flex items-center justify-between gap-2 text-[10.5px]">
                    <span className="flex min-w-0 items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: x.color }} /><span className="truncate text-ink">{x.name}</span></span>
                    <span className="tech shrink-0 text-dim">{fa(Math.round((x.minutes / Math.max(1, totalSubj)) * 100))}٪</span>
                  </div>
                  <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-bg"><div className="h-full rounded-full" style={{ width: `${(x.minutes / Math.max(1, totalSubj)) * 100}%`, background: x.color }} /></div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Desktop */}
      <div className="hidden lg:block">
      <PageHeader title="آمار و تحلیل" sub={IS_STATIC
        ? "همه اعداد از جلسه‌ها و مرورهای واقعیِ ذخیره‌شده در همین مرورگر محاسبه می‌شوند. روی نماد ⓘ تعریف هر شاخص را ببینید."
        : "همه اعداد از جلسه‌ها و مرورهای واقعی ثبت‌شده در پایگاه داده محاسبه می‌شوند. روی نماد ⓘ تعریف هر شاخص را ببینید."} />
      {noData && <p className="mb-5 rounded-lg border border-line bg-card p-4 text-sm text-mute">هنوز داده‌ای ثبت نشده است. پس از نخستین جلسه تمرکز یا مرور فلش‌کارت، نمودارها پر می‌شوند.</p>}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label="تمرکز امروز" value={secondsLabel(data.focus.todaySeconds)} def={DEF.focus} />
        <Metric label="تمرکز هفته" value={secondsLabel(data.focus.weekSeconds)} def={DEF.focus} sub="از شنبه" />
        <Metric label="تمرکز ماه" value={secondsLabel(data.focus.monthSeconds)} def={DEF.focus} />
        <Metric label="جلسه‌های کامل" value={fa(data.sessions.completed)} def={DEF.completed} sub="۶ ماه اخیر" />
        <Metric label="میانگین مدت جلسه" value={minutesLabel(data.sessions.avgMinutes)} def={DEF.avg} />
        <Metric label="ثبات مطالعه" value={`${fa(Math.round(data.consistency.ratio * 100))}٪`} def={DEF.consistency} sub={`${fa(data.consistency.activeDays)} روز فعال از ۲۸`} />
        <Metric label="تکمیل اهداف" value={data.goals.ratio === null ? "—" : `${fa(Math.round(data.goals.ratio * 100))}٪`} def={DEF.goals} sub={data.goals.total ? `${fa(data.goals.completed)} از ${fa(data.goals.total)}` : "هدفی ثبت نشده"} />
        <Metric label="پیشرفت یادگیری" value={data.learning.ratio === null ? "—" : `${fa(Math.round(data.learning.ratio * 100))}٪`} def={DEF.progress} sub={`${fa(data.learning.mature)} از ${fa(data.learning.cards)} کارت پخته`} />
      </div>
      <Card className="mb-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="h-section">زمان تمرکز</h2><div className="-mb-4"><Tabs tabs={[{ key: "daily", label: "۳۰ روز" }, { key: "weekly", label: "۸ هفته" }, { key: "monthly", label: "۶ ماه" }]} value={range} onChange={setRange} /></div></div>
        <BarChart data={chart} labelEvery={range === "daily" ? 5 : 1} format={(v) => fa(v)} />
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <h2 className="h-section mb-4">توزیع موضوع‌ها <span className="text-xs font-normal text-dim">(۳۰ روز)</span></h2>
          {!subs.length ? <p className="text-sm text-mute">داده‌ای نیست.</p> : (
            <div className="flex flex-wrap items-center gap-6"><Donut data={subs.map((s) => ({ label: s.name, value: s.minutes, color: s.color }))} />
              <ul className="min-w-40 flex-1 space-y-2">{subs.map((s, i) => <li key={i} className="flex items-center justify-between gap-2 text-sm"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />{s.name}</span><span className="num text-mute">{fa(Math.round((s.minutes / Math.max(1, totalSubj)) * 100))}٪ · {minutesLabel(s.minutes)}</span></li>)}</ul></div>
          )}
        </Card>
        <Card>
          <h2 className="h-section mb-4">توزیع مبحث‌ها <span className="text-xs font-normal text-dim">(۳۰ روز)</span></h2>
          {!data.topics.length ? <p className="text-sm text-mute">جلسه‌ای با مبحث مشخص ثبت نشده است.</p> : (
            <ul className="space-y-3">{data.topics.map((t: any) => <li key={t.id}><div className="mb-1 flex justify-between text-sm"><span>{t.name}</span><span className="num text-mute">{minutesLabel(t.minutes)}</span></div><Progress value={t.minutes / data.topics[0].minutes} tone="growth" label={t.name} /></li>)}</ul>
          )}
        </Card>
        <Card className="lg:col-span-2">
          <div className="mb-3 flex items-center justify-between"><h2 className="h-section">فعالیت مرور (۱۴ روز)</h2><div className="text-xs text-mute">{data.reviews.retention === null ? "—" : `بازیابی: ${fa(Math.round(data.reviews.retention * 100))}٪`} · موعددار: {fa(data.learning.due)}</div></div>
          <BarChart data={data.reviews.daily.map((d: any) => ({ label: dateFa(d.date, { day: "numeric" }), value: d.count }))} unit="مرور" color="var(--color-growth)" height={110} labelEvery={2} format={(v) => fa(v)} />
        </Card>
      </div>
      </div>
    </>
  );
}
