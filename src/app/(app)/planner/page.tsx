"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Icon } from "@/components/icons";
import { Badge, Button, Card, Empty, Field, Modal, PageHeader, Tabs, useToast } from "@/components/ui";
import { dateFa, fa, minutesLabel } from "@/lib/client/format";
import { WEEKDAYS_FA } from "@/lib/shared/catalog";
import {
  DEADLINE_KINDS, classesOn, daysUntil, gradeAverage, groupDeadlines, nextClass, nextExam, planner, usePlanner,
  weekdayIndex, type DeadlineKind,
} from "@/lib/client/planner";

type Tab = "exams" | "tasks" | "classes" | "grades";
type Form = "exam" | "task" | "class" | "grade";

const todayKey = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const shamsi = (date: string) => (date ? dateFa(new Date(`${date}T00:00:00`), { weekday: "short", day: "numeric", month: "long" }) : "—");

function CountPill({ days }: { days: number }) {
  const late = days < 0;
  const hot = days >= 0 && days <= 2;
  const tone = late ? "!border-bad/50 !bg-bad/12 !text-bad" : hot ? "!border-reward/50 !bg-reward/12 !text-reward" : "!border-accent/40 !bg-accent/10 !text-accent";
  return <span className={`chip !h-7 shrink-0 !px-2.5 tabular-nums ${tone}`}>{late ? `${fa(Math.abs(days))} روز تأخیر` : days === 0 ? "امروز" : `${fa(days)} روز`}</span>;
}

export default function PlannerPage() {
  const { exams, deadlines, classes, courses } = usePlanner();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("exams");
  const [form, setForm] = useState<Form | null>(null);
  const [now] = useState(() => new Date());

  // exam form
  const [exTitle, setExTitle] = useState("");
  const [exSubject, setExSubject] = useState("");
  const [exDate, setExDate] = useState("");
  const [exTime, setExTime] = useState("");
  const [exPlace, setExPlace] = useState("");
  // deadline form
  const [tTitle, setTTitle] = useState("");
  const [tSubject, setTSubject] = useState("");
  const [tDue, setTDue] = useState("");
  const [tKind, setTKind] = useState<DeadlineKind>("homework");
  const [tMinutes, setTMinutes] = useState("45");
  // class form
  const [cTitle, setCTitle] = useState("");
  const [cPlace, setCPlace] = useState("");
  const [cDay, setCDay] = useState(() => String(weekdayIndex(new Date())));
  const [cStart, setCStart] = useState("08:00");
  const [cEnd, setCEnd] = useState("09:30");
  // grade form
  const [gName, setGName] = useState("");
  const [gCredits, setGCredits] = useState("3");
  const [gGrade, setGGrade] = useState("");

  const upcoming = useMemo(() => nextExam(exams), [exams]);
  const groups = useMemo(() => groupDeadlines(deadlines), [deadlines]);
  const openTasks = deadlines.filter((d) => !d.done);
  const today = weekdayIndex(now);
  const todayClasses = classesOn(classes, today);
  const next = useMemo(() => nextClass(classes, now), [classes, now]);
  const lateCount = openTasks.filter((d) => daysUntil(d.due) < 0).length;
  const examDays = upcoming ? daysUntil(upcoming.date) : null;
  const average = gradeAverage(courses);
  const isEmpty = !exams.length && !deadlines.length && !classes.length && !courses.length;

  const reset = () => {
    setExTitle(""); setExSubject(""); setExDate(""); setExTime(""); setExPlace("");
    setTTitle(""); setTSubject(""); setTDue(""); setTKind("homework"); setTMinutes("45");
    setCTitle(""); setCPlace(""); setCDay(String(weekdayIndex(new Date()))); setCStart("08:00"); setCEnd("09:30");
    setGName(""); setGCredits("3"); setGGrade("");
  };

  const submit = () => {
    if (form === "exam") {
      if (!exTitle.trim() || !exDate) { toast("عنوان و تاریخ امتحان لازم است.", "bad"); return; }
      plannerAddExam();
      toast("امتحان اضافه شد.", "ok");
    } else if (form === "task") {
      if (!tTitle.trim() || !tDue) { toast("عنوان و موعد تحویل لازم است.", "bad"); return; }
      plannerAddTask();
      toast("تکلیف اضافه شد.", "ok");
    } else if (form === "class") {
      if (!cTitle.trim()) { toast("نام درس لازم است.", "bad"); return; }
      plannerAddClass();
      toast("کلاس به برنامه هفتگی اضافه شد.", "ok");
    } else {
      if (!gName.trim()) { toast("نام درس لازم است.", "bad"); return; }
      plannerAddCourse();
      toast("درس اضافه شد.", "ok");
    }
    setForm(null);
    reset();
  };
  const { addExam, addDeadline, addClass, addCourse, removeExam, toggleDeadline, removeDeadline, removeClass, removeCourse, seedSample } = planner;
  function plannerAddExam() {
    addExam({ title: exTitle.trim(), subject: exSubject.trim(), date: exDate, time: exTime, place: exPlace.trim(), notes: "" });
  }
  function plannerAddTask() {
    addDeadline({ title: tTitle.trim(), subject: tSubject.trim(), due: tDue, kind: tKind, minutes: Math.max(0, Number(tMinutes) || 0) });
  }
  function plannerAddClass() {
    addClass({ title: cTitle.trim(), place: cPlace.trim(), weekday: Number(cDay), start: cStart, end: cEnd });
  }
  function plannerAddCourse() {
    const g = gGrade.trim() === "" ? null : Math.min(20, Math.max(0, Number(gGrade)));
    addCourse({ name: gName.trim(), credits: Math.round(Number(gCredits) || 0), grade: g });
  }

  const summary = (
    <>
      <div className="m-tile px-3 py-2">
        <span className="block text-[10px] text-dim">نزدیکترین امتحان</span>
        <span className="block truncate text-[12.5px] font-semibold text-ink">{upcoming ? upcoming.title : "ثبت نشده"}</span>
        <span className="text-[10px] text-accent">{examDays === null ? "—" : examDays === 0 ? "امروز" : `${fa(examDays)} روز`}</span>
      </div>
      <div className="m-tile px-3 py-2">
        <span className="block text-[10px] text-dim">تکالیف باز</span>
        <span className="block text-[12.5px] font-semibold text-ink">{fa(openTasks.length)} مورد</span>
        <span className="text-[10px] text-dim">{lateCount ? `${fa(lateCount)} عقبافتاده` : "بدون تأخیر"}</span>
      </div>
      <div className="m-tile px-3 py-2">
        <span className="block text-[10px] text-dim">کلاس امروز</span>
        <span className="block text-[12.5px] font-semibold text-ink">{fa(todayClasses.length)} کلاس</span>
        <span className="block truncate text-[10px] text-dim">{next ? `${next.slot.title} · ${next.inDays === 0 ? "امروز" : `${fa(next.inDays)} روز دیگر`}` : "برنامهای نیست"}</span>
      </div>
    </>
  );

  return (
    <>
      {/* ══ Mobile ══ */}
      <div className="m-page lg:hidden">
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10.5px] text-dim">{shamsi(todayKey())}</p>
            <h1 className="tech truncate text-[19px] font-semibold leading-snug text-ink">برنامهریزی</h1>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {isEmpty && <button type="button" onClick={() => { seedSample(); toast("نمونه اضافه شد؛ آزادانه ویرایش یا حذف کنید.", "ok"); }}
              className="chip !h-9 !px-2.5 !text-[11px]"><Icon name="copy" size={13} />نمونه</button>}
            <button type="button" onClick={() => setForm(tab === "exams" ? "exam" : tab === "tasks" ? "task" : tab === "classes" ? "class" : "grade")}
              className="cta !h-9 shrink-0 !px-3 !text-[12px]"><Icon name="plus" size={15} />افزودن</button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">{summary}</div>

        <div className="flex gap-1">
          {([["exams", `امتحانها (${fa(exams.length)})`], ["tasks", `تکالیف (${fa(openTasks.length)})`], ["classes", `کلاسها (${fa(classes.length)})`]] as const).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}
              className={`chip !h-7 flex-1 !px-2 !text-[10.5px] ${tab === k ? "!border-accent/60 !bg-accent/12 !text-accent" : ""}`}>{l}</button>
          ))}
        </div>

        <div className="m-card m-grow m-scroll min-h-0 p-3">
          {tab === "exams" && (exams.length === 0 ? (
            <Empty icon="calendar" title="امتحانی ثبت نشده" text="تاریخ امتحانها را وارد کنید تا شمارش معکوس و برنامه مرور داشته باشید." action={<Button size="sm" onClick={() => setForm("exam")}>افزودن امتحان</Button>} />
          ) : (
            <ul className="space-y-2">
              {[...exams].sort((a, b) => a.date.localeCompare(b.date)).map((e) => {
                const d = daysUntil(e.date);
                return (
                  <li key={e.id} className="rounded-[12px] border border-line bg-raised/50 p-2.5">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-[12.5px] font-semibold text-ink">{e.title}</p>
                          <CountPill days={d} />
                        </div>
                        <p className="mt-0.5 truncate text-[10.5px] text-dim">{e.subject || "بدون درس"} · {shamsi(e.date)}{e.time ? ` · ${fa(e.time)}` : ""}{e.place ? ` · ${e.place}` : ""}</p>
                      </div>
                      <button type="button" aria-label="حذف امتحان" onClick={() => removeExam(e.id)} className="m-icon-btn !h-7 !w-7 shrink-0 !text-dim"><Icon name="trash" size={13} /></button>
                    </div>
                    {d >= 0 && (
                      <div className="mt-2 grid grid-cols-2 gap-1.5">
                        <Link href="/learn?tab=review" className="btn btn-sm !h-7 !text-[10.5px]"><Icon name="cards" size={12} />مرور</Link>
                        <Link href="/focus" className="btn btn-primary btn-sm !h-7 !text-[10.5px]"><Icon name="play" size={12} />تمرکز</Link>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ))}

          {tab === "tasks" && (openTasks.length === 0 && !deadlines.some((d) => d.done) ? (
            <Empty icon="note" title="تکلیفی ثبت نشده" text="موعد تحویل تکالیف و پروژهها را وارد کنید تا عقب نمانید." action={<Button size="sm" onClick={() => setForm("task")}>افزودن تکلیف</Button>} />
          ) : (
            <div className="space-y-2.5">
              {groups.map((g) => (
                <div key={g.key}>
                  <p className={`mb-1 text-[10.5px] font-semibold ${g.key === "late" ? "text-bad" : g.key === "today" ? "text-reward" : "text-mute"}`}>{g.label}</p>
                  <ul className="space-y-1.5">
                    {g.items.map((d) => (
                      <li key={d.id} className="flex items-center gap-2 rounded-[10px] border border-line bg-raised/40 px-2 py-1.5">
                        <button type="button" aria-label="انجام شد" onClick={() => toggleDeadline(d.id)} className="grid h-5 w-5 shrink-0 place-items-center rounded-[6px] border border-line-strong text-transparent"><Icon name="check" size={12} /></button>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12px] text-ink">{d.title}</span>
                          <span className="block truncate text-[10px] text-dim">{d.subject || "عمومی"} · {shamsi(d.due)}{d.minutes ? ` · ${minutesLabel(d.minutes)}` : ""}</span>
                        </span>
                        <CountPill days={daysUntil(d.due)} />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {deadlines.filter((d) => d.done).length > 0 && (
                <div>
                  <p className="mb-1 text-[10.5px] font-semibold text-dim">انجامشده</p>
                  <ul className="space-y-1">
                    {deadlines.filter((d) => d.done).slice(0, 6).map((d) => (
                      <li key={d.id} className="flex items-center gap-2 px-1 text-[11px] text-mute">
                        <button type="button" aria-label="برگرداندن" onClick={() => toggleDeadline(d.id)} className="grid h-5 w-5 place-items-center rounded-[6px] border border-ok bg-ok/15 text-ok"><Icon name="check" size={12} /></button>
                        <span className="flex-1 truncate line-through">{d.title}</span>
                        <button type="button" aria-label="حذف" onClick={() => removeDeadline(d.id)} className="text-dim"><Icon name="trash" size={12} /></button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ))}

          {tab === "grades" && (courses.length === 0 ? (
            <Empty icon="target" title="درسی ثبت نشده" text="درس‌ها و نمره‌ها را وارد کنید تا معدل وزنی ترم را ببینید." action={<Button size="sm" onClick={() => setForm("grade")}>افزودن درس</Button>} />
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between rounded-[10px] border border-growth/30 bg-growth/8 px-2.5 py-2">
                <span className="text-[11px] text-mute">معدل وزنی</span>
                <span className="tech text-[15px] font-semibold text-growth">{average === null ? "—" : fa(Math.round(average * 100) / 100)}</span>
              </div>
              <ul className="space-y-1">
                {courses.map((c) => (
                  <li key={c.id} className="flex items-center gap-2 rounded-[10px] border border-line bg-raised/40 px-2 py-1.5 text-[11.5px]">
                    <span className="min-w-0 flex-1 truncate text-ink">{c.name}</span>
                    <span className="shrink-0 text-[10px] text-dim">{fa(c.credits)} واحد</span>
                    <span className={`tech shrink-0 text-[12px] ${c.grade === null ? "text-dim" : c.grade >= 10 ? "text-ok" : "text-bad"}`}>{c.grade === null ? "—" : fa(c.grade)}</span>
                    <button type="button" aria-label="حذف درس" onClick={() => removeCourse(c.id)} className="text-dim"><Icon name="trash" size={12} /></button>
                  </li>
                ))}
              </ul>
            </div>
          ))}

          {tab === "classes" && (classes.length === 0 ? (
            <Empty icon="clock" title="برنامه کلاسی خالی است" text="کلاسهای هفته را وارد کنید تا بدانید کِی وقت آزاد دارید." action={<Button size="sm" onClick={() => setForm("class")}>افزودن کلاس</Button>} />
          ) : (
            <div className="space-y-2">
              {[today, ...Array.from({ length: 7 }, (_, i) => (today + i) % 7)].filter((v, i, a) => a.indexOf(v) === i).map((day) => {
                const list = classesOn(classes, day);
                if (!list.length) return null;
                return (
                  <div key={day}>
                    <p className="mb-1 flex items-center gap-1.5 text-[10.5px] font-semibold text-mute">{WEEKDAYS_FA[day]}{day === today && <span className="chip !h-5 !px-1.5 !text-[9px] !text-accent">امروز</span>}</p>
                    <ul className="space-y-1">
                      {list.map((c) => (
                        <li key={c.id} className="flex items-center gap-2 rounded-[10px] border border-line bg-raised/40 px-2 py-1.5 text-[11.5px]">
                          <span className="tech shrink-0 text-[10.5px] text-accent ltr">{fa(c.start)}–{fa(c.end)}</span>
                          <span className="min-w-0 flex-1 truncate text-ink">{c.title}{c.place ? <span className="text-dim"> · {c.place}</span> : null}</span>
                          <button type="button" aria-label="حذف کلاس" onClick={() => removeClass(c.id)} className="text-dim"><Icon name="trash" size={12} /></button>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        <p className="pb-1 text-center text-[10px] text-dim">این بخش روی همین دستگاه ذخیره میشود.</p>
      </div>

      {/* ══ Desktop ══ */}
      <div className="hidden lg:block">
        <PageHeader
          title="برنامهریزی"
          sub="امتحانها، موعد تکالیف و برنامه کلاسی — همه در یک جا، با شمارش معکوس و برآورد زمان. روی همین دستگاه ذخیره میشود."
          actions={<>
            {isEmpty && <Button size="sm" icon="copy" onClick={() => { seedSample(); toast("نمونه اضافه شد؛ آزادانه ویرایش یا حذف کنید.", "ok"); }}>بارگذاری نمونه</Button>}
            <Link href="/learn?tab=plan" className="btn btn-sm"><Icon name="calendar" size={14} />برنامه مطالعه</Link>
            <Button variant="primary" icon="plus" onClick={() => setForm(tab === "exams" ? "exam" : tab === "tasks" ? "task" : tab === "classes" ? "class" : "grade")}>افزودن</Button>
          </>}
        />

        <div className="mb-5 grid grid-cols-3 gap-3">{summary}</div>

        <div className="mb-5"><Tabs tabs={[{ key: "exams", label: "امتحانها", badge: exams.length }, { key: "tasks", label: "تکالیف", badge: openTasks.length }, { key: "classes", label: "کلاسها", badge: classes.length }]} value={tab} onChange={setTab} /></div>

        {tab === "exams" && (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {exams.length === 0 && <Card className="sm:col-span-2 xl:col-span-3"><Empty icon="calendar" title="امتحانی ثبت نشده" text="با ثبت تاریخ امتحانها، شمارش معکوس و میانبر مرور و تمرکز برای هر امتحان ساخته میشود." action={<Button size="sm" onClick={() => setForm("exam")}>افزودن امتحان</Button>} /></Card>}
            {[...exams].sort((a, b) => a.date.localeCompare(b.date)).map((e) => {
              const d = daysUntil(e.date);
              return (
                <Card key={e.id} className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{e.title}</p>
                      <p className="text-xs text-mute">{e.subject || "بدون درس"}</p>
                    </div>
                    <CountPill days={d} />
                  </div>
                  <p className="text-sm text-mute">{shamsi(e.date)}{e.time ? ` · ${fa(e.time)}` : ""}{e.place ? ` · ${e.place}` : ""}</p>
                  <div className="flex gap-2">
                    <Link href="/focus" className="btn btn-sm flex-1"><Icon name="play" size={13} />شروع تمرکز</Link>
                    <Link href="/learn?tab=review" className="btn btn-sm flex-1"><Icon name="cards" size={13} />مرور کارتها</Link>
                    <Button variant="ghost" size="sm" icon="trash" aria-label="حذف امتحان" onClick={() => removeExam(e.id)} />
                  </div>
                </Card>
              );
            })}
          </div>
        )}

        {tab === "tasks" && (
          <div className="space-y-4">
            {openTasks.length === 0 && <Card><Empty icon="note" title="تکلیف بازی نیست" text="تکالیف، پروژهها و خواندنیها را با موعد تحویل ثبت کنید تا گروهبندی عقبافتاده/امروز/۷ روز آینده بسازیم." action={<Button size="sm" onClick={() => setForm("task")}>افزودن تکلیف</Button>} /></Card>}
            {groups.map((g) => (
              <Card key={g.key}>
                <h2 className={`mb-2 text-sm font-semibold ${g.key === "late" ? "text-bad" : g.key === "today" ? "text-reward" : "text-mute"}`}>{g.label} <span className="text-xs font-normal text-dim">({fa(g.items.length)})</span></h2>
                <ul className="divide-y divide-line">
                  {g.items.map((d) => (
                    <li key={d.id} className="flex items-center gap-3 py-2">
                      <button type="button" aria-label="انجام شد" onClick={() => toggleDeadline(d.id)} className="grid h-5 w-5 shrink-0 place-items-center rounded-[6px] border border-line-strong text-transparent hover:border-ok hover:text-ok/40"><Icon name="check" size={12} /></button>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm">{d.title}</span>
                        <span className="block truncate text-[11px] text-dim">{DEADLINE_KINDS.find((k) => k.key === d.kind)?.label} · {d.subject || "عمومی"} · {shamsi(d.due)}{d.minutes ? ` · برآورد ${minutesLabel(d.minutes)}` : ""}</span>
                      </span>
                      <CountPill days={daysUntil(d.due)} />
                      <Button variant="ghost" size="sm" icon="trash" aria-label="حذف تکلیف" onClick={() => removeDeadline(d.id)} />
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
        )}

        {tab === "grades" && (
          <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
            <Card className="space-y-2">
              <h2 className="h-section">معدل وزنی ترم</h2>
              <p className="text-3xl font-semibold text-growth">{average === null ? "—" : fa(Math.round(average * 100) / 100)}</p>
              <p className="text-xs text-mute">بر پایه {fa(courses.filter((c) => c.grade !== null).length)} درس نمره‌دار از {fa(courses.length)} درس، با وزن واحدها.</p>
              <Button size="sm" icon="plus" onClick={() => setForm("grade")}>افزودن درس</Button>
            </Card>
            <Card>
              {courses.length === 0 ? <Empty icon="target" title="درسی ثبت نشده" text="درس و نمره را وارد کنید تا معدل محاسبه شود." action={<Button size="sm" onClick={() => setForm("grade")}>افزودن درس</Button>} /> : (
                <ul className="divide-y divide-line">
                  {courses.map((c) => (
                    <li key={c.id} className="flex items-center gap-3 py-2 text-sm">
                      <span className="min-w-0 flex-1 truncate">{c.name}</span>
                      <span className="text-[11px] text-dim">{fa(c.credits)} واحد</span>
                      <span className={`tech w-10 text-end ${c.grade === null ? "text-dim" : c.grade >= 10 ? "text-ok" : "text-bad"}`}>{c.grade === null ? "—" : fa(c.grade)}</span>
                      <Button variant="ghost" size="sm" icon="trash" aria-label="حذف درس" onClick={() => removeCourse(c.id)} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        )}

        {tab === "classes" && (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {classes.length === 0 && <Card className="md:col-span-2 xl:col-span-4"><Empty icon="clock" title="برنامه کلاسی خالی است" text="کلاسهای هفته را وارد کنید تا ببینید کدام روزها وقت آزاد دارید." action={<Button size="sm" onClick={() => setForm("class")}>افزودن کلاس</Button>} /></Card>}
            {Array.from({ length: 7 }, (_, day) => day).map((day) => {
              const list = classesOn(classes, day);
              if (!list.length) return null;
              return (
                <Card key={day} className="space-y-2">
                  <p className="flex items-center gap-1.5 text-sm font-semibold">{WEEKDAYS_FA[day]}{day === today && <Badge tone="accent">امروز</Badge>}</p>
                  <ul className="space-y-1.5">
                    {list.map((c) => (
                      <li key={c.id} className="flex items-center gap-2 rounded-[10px] border border-line bg-bg/40 px-2 py-1.5 text-xs">
                        <span className="tech shrink-0 text-[11px] text-accent ltr">{fa(c.start)}–{fa(c.end)}</span>
                        <span className="min-w-0 flex-1 truncate">{c.title}{c.place ? <span className="text-dim"> · {c.place}</span> : null}</span>
                        <Button variant="ghost" size="sm" icon="trash" aria-label="حذف کلاس" onClick={() => removeClass(c.id)} />
                      </li>
                    ))}
                  </ul>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      <Modal open={!!form} onClose={() => { setForm(null); reset(); }} title={form === "exam" ? "افزودن امتحان" : form === "task" ? "افزودن تکلیف" : form === "class" ? "افزودن کلاس" : "افزودن درس و نمره"}
        footer={<><Button variant="primary" onClick={submit}>ذخیره</Button><Button variant="ghost" onClick={() => { setForm(null); reset(); }}>انصراف</Button></>}>
        {form === "exam" && (
          <div className="space-y-3">
            <Field label="عنوان"><input className="input" value={exTitle} maxLength={80} onChange={(e) => setExTitle(e.target.value)} placeholder="مثلاً امتحان میانترم ریاضی" /></Field>
            <Field label="درس"><input className="input" value={exSubject} maxLength={40} onChange={(e) => setExSubject(e.target.value)} placeholder="ریاضی ۲" /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="تاریخ"><input className="input ltr" type="date" value={exDate} onChange={(e) => setExDate(e.target.value)} /></Field>
              <Field label="ساعت (اختیاری)"><input className="input ltr" type="time" value={exTime} onChange={(e) => setExTime(e.target.value)} /></Field>
            </div>
            <Field label="محل (اختیاری)"><input className="input" value={exPlace} maxLength={40} onChange={(e) => setExPlace(e.target.value)} /></Field>
            <p className="hint">در کارتها تاریخ شمسی نمایش داده میشود؛ راهنمای «۱۲ روز تا امتحان» روی خانه هم میآید.</p>
          </div>
        )}
        {form === "task" && (
          <div className="space-y-3">
            <Field label="عنوان"><input className="input" value={tTitle} maxLength={90} onChange={(e) => setTTitle(e.target.value)} placeholder="مثلاً حل تمرینهای فصل ۳" /></Field>
            <Field label="درس"><input className="input" value={tSubject} maxLength={40} onChange={(e) => setTSubject(e.target.value)} /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="موعد تحویل"><input className="input ltr" type="date" value={tDue} onChange={(e) => setTDue(e.target.value)} /></Field>
              <Field label="نوع">
                <select className="input" value={tKind} onChange={(e) => setTKind(e.target.value as DeadlineKind)}>
                  {DEADLINE_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
                </select>
              </Field>
            </div>
            <Field label="برآورد زمان (دقیقه)" hint="دانشجوها معمولاً زمان لازم را کم برآورد میکنند؛ سخاوتمندانهتر بگذارید.">
              <input className="input ltr" type="number" min={0} step={15} value={tMinutes} onChange={(e) => setTMinutes(e.target.value)} />
            </Field>
          </div>
        )}
        {form === "grade" && (
          <div className="space-y-3">
            <Field label="نام درس"><input className="input" value={gName} maxLength={60} onChange={(e) => setGName(e.target.value)} placeholder="مثلاً حساب دیفرانسیل" /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="واحد"><input className="input ltr" type="number" min={0} max={30} value={gCredits} onChange={(e) => setGCredits(e.target.value)} /></Field>
              <Field label="نمره (از ۲۰)" hint="خالی بگذارید اگر هنوز نمره نیامده."><input className="input ltr" type="number" min={0} max={20} step={0.25} value={gGrade} onChange={(e) => setGGrade(e.target.value)} /></Field>
            </div>
          </div>
        )}
        {form === "class" && (
          <div className="space-y-3">
            <Field label="نام درس"><input className="input" value={cTitle} maxLength={60} onChange={(e) => setCTitle(e.target.value)} placeholder="مثلاً فیزیک ۱" /></Field>
            <Field label="روز هفته">
              <select className="input" value={cDay} onChange={(e) => setCDay(e.target.value)}>
                {WEEKDAYS_FA.map((w, i) => <option key={w} value={i}>{w}</option>)}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="شروع"><input className="input ltr" type="time" value={cStart} onChange={(e) => setCStart(e.target.value)} /></Field>
              <Field label="پایان"><input className="input ltr" type="time" value={cEnd} onChange={(e) => setCEnd(e.target.value)} /></Field>
            </div>
            <Field label="کلاس / استاد (اختیاری)"><input className="input" value={cPlace} maxLength={40} onChange={(e) => setCPlace(e.target.value)} /></Field>
          </div>
        )}
      </Modal>
    </>
  );
}
