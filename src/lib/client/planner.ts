"use client";
import { useSyncExternalStore } from "react";

/**
 * Student planner: exams, assignment deadlines and the weekly class timetable.
 * Stored on the device (localStorage) so it works offline and without a school account.
 */

export type DeadlineKind = "homework" | "project" | "reading" | "other";

export interface Exam {
  id: string;
  title: string;
  subject: string;
  date: string; // YYYY-MM-DD (local)
  time: string; // HH:MM, optional
  place: string;
  notes: string;
}

export interface Deadline {
  id: string;
  title: string;
  subject: string;
  due: string; // YYYY-MM-DD (local)
  kind: DeadlineKind;
  minutes: number; // estimated effort
  done: boolean;
}

export interface ClassSlot {
  id: string;
  title: string;
  place: string;
  weekday: number; // 0 = Saturday … 6 = Friday
  start: string; // HH:MM
  end: string; // HH:MM
}

export interface Course {
  id: string;
  name: string;
  credits: number;
  grade: number | null; // out of 20
}

export interface PlannerState {
  exams: Exam[];
  deadlines: Deadline[];
  classes: ClassSlot[];
  courses: Course[];
}

export const DEADLINE_KINDS: { key: DeadlineKind; label: string; icon: "note" | "flag" | "book" | "target" }[] = [
  { key: "homework", label: "تکلیف", icon: "note" },
  { key: "project", label: "پروژه", icon: "flag" },
  { key: "reading", label: "خواندن", icon: "book" },
  { key: "other", label: "دیگر", icon: "target" },
];

const KEY = "lalamoz.planner.v1";
const EMPTY: PlannerState = { exams: [], deadlines: [], classes: [], courses: [] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const str = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback);
const num = (v: unknown, fallback = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);

function parse(raw: string | null): PlannerState {
  if (!raw) return EMPTY;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return EMPTY;
  }
  if (!isObj(data)) return EMPTY;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter(isObj) : []);
  return {
    exams: list(data.exams).map((x) => ({
      id: str(x.id),
      title: str(x.title),
      subject: str(x.subject),
      date: str(x.date),
      time: str(x.time),
      place: str(x.place),
      notes: str(x.notes),
    })).filter((x) => x.id && x.title && x.date),
    deadlines: list(data.deadlines).map((x) => ({
      id: str(x.id),
      title: str(x.title),
      subject: str(x.subject),
      due: str(x.due),
      kind: (DEADLINE_KINDS.some((k) => k.key === x.kind) ? x.kind : "homework") as DeadlineKind,
      minutes: num(x.minutes),
      done: x.done === true,
    })).filter((x) => x.id && x.title && x.due),
    classes: list(data.classes).map((x) => ({
      id: str(x.id),
      title: str(x.title),
      place: str(x.place),
      weekday: Math.min(6, Math.max(0, Math.round(num(x.weekday)))),
      start: str(x.start, "08:00"),
      end: str(x.end, "09:30"),
    })).filter((x) => x.id && x.title),
    courses: list(data.courses).map((x) => ({
      id: str(x.id),
      name: str(x.name),
      credits: Math.min(30, Math.max(0, Math.round(num(x.credits, 0)))),
      grade: typeof x.grade === "number" && Number.isFinite(x.grade) ? Math.min(20, Math.max(0, x.grade)) : null,
    })).filter((x) => x.id && x.name),
  };
}

let state: PlannerState | null = null;
const listeners = new Set<() => void>();

function current(): PlannerState {
  if (state) return state;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    raw = null;
  }
  state = parse(raw);
  return state;
}

function commit(next: PlannerState) {
  state = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage full or blocked — keep the in-memory copy */
  }
  listeners.forEach((l) => l());
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export function usePlanner(): PlannerState {
  return useSyncExternalStore(subscribe, current, () => EMPTY);
}

const uid = () => (globalThis.crypto?.randomUUID?.() ?? `id-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

export const planner = {
  addExam(v: Omit<Exam, "id">) {
    commit({ ...current(), exams: [...current().exams, { ...v, id: uid() }] });
  },
  removeExam(id: string) {
    commit({ ...current(), exams: current().exams.filter((x) => x.id !== id) });
  },
  addDeadline(v: Omit<Deadline, "id" | "done">) {
    commit({ ...current(), deadlines: [...current().deadlines, { ...v, id: uid(), done: false }] });
  },
  toggleDeadline(id: string) {
    commit({ ...current(), deadlines: current().deadlines.map((x) => (x.id === id ? { ...x, done: !x.done } : x)) });
  },
  removeDeadline(id: string) {
    commit({ ...current(), deadlines: current().deadlines.filter((x) => x.id !== id) });
  },
  addClass(v: Omit<ClassSlot, "id">) {
    commit({ ...current(), classes: [...current().classes, { ...v, id: uid() }] });
  },
  removeClass(id: string) {
    commit({ ...current(), classes: current().classes.filter((x) => x.id !== id) });
  },
  /** A small, realistic starter set — helps a first-time visitor see how the page works. */
  seedSample() {
    const day = (offset: number) => {
      const d = new Date();
      d.setDate(d.getDate() + offset);
      return dateKey(d);
    };
    commit({
      exams: [
        { id: uid(), title: "میان‌ترم ریاضی", subject: "ریاضی ۲", date: day(12), time: "10:00", place: "سالن ۳", notes: "" },
        { id: uid(), title: "امتحان زبان", subject: "زبان انگلیسی", date: day(26), time: "09:00", place: "", notes: "" },
      ],
      deadlines: [
        { id: uid(), title: "حل تمرین‌های فصل ۴", subject: "ریاضی ۲", due: day(-1), kind: "homework", minutes: 90, done: false },
        { id: uid(), title: "تحویل گزارش آزمایشگاه", subject: "فیزیک", due: day(0), kind: "project", minutes: 120, done: false },
        { id: uid(), title: "خواندن مقاله", subject: "روان‌شناسی", due: day(5), kind: "reading", minutes: 60, done: false },
      ],
      classes: [
        { id: uid(), title: "ریاضی ۲", place: "سالن ۳", weekday: 0, start: "08:00", end: "09:30" },
        { id: uid(), title: "فیزیک ۱", place: "آزمایشگاه", weekday: 1, start: "10:00", end: "11:30" },
        { id: uid(), title: "زبان انگلیسی", place: "", weekday: 3, start: "14:00", end: "15:30" },
      ],
      courses: [
        { id: uid(), name: "ریاضی ۲", credits: 4, grade: 17.5 },
        { id: uid(), name: "فیزیک ۱", credits: 3, grade: 15 },
        { id: uid(), name: "زبان انگلیسی", credits: 2, grade: null },
      ],
    });
  },
  addCourse(v: Omit<Course, "id">) {
    commit({ ...current(), courses: [...current().courses, { ...v, id: uid() }] });
  },
  removeCourse(id: string) {
    commit({ ...current(), courses: current().courses.filter((x) => x.id !== id) });
  },
};

/* ───────── helpers ───────── */

export const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Local calendar date as YYYY-MM-DD. */
export function dateKey(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Persian week index: 0 = Saturday … 6 = Friday. */
export function weekdayIndex(d: Date = new Date()): number {
  return (d.getDay() + 1) % 7;
}

/** Whole days from today to `date`. 0 = today, 1 = tomorrow, -2 = two days late. */
export function daysUntil(date: string): number {
  const [y, m, dd] = date.split("-").map(Number);
  if (!y || !m || !dd) return NaN;
  const target = new Date(y, m - 1, dd);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}

export function dayLabel(days: number): string {
  if (Number.isNaN(days)) return "بدون تاریخ";
  if (days === 0) return "امروز";
  if (days === 1) return "فردا";
  if (days === -1) return "دیروز";
  return days > 0 ? `${days} روز دیگر` : `${Math.abs(days)} روز گذشته`;
}

export const byDate = <T extends { date?: string; due?: string }>(items: T[], key: "date" | "due") =>
  [...items].sort((a, b) => String(a[key]).localeCompare(String(b[key])));

export function nextExam(exams: Exam[]): Exam | null {
  const upcoming = exams
    .filter((e) => daysUntil(e.date) >= 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  return upcoming[0] ?? null;
}

export interface DeadlineGroup {
  key: "late" | "today" | "soon" | "later";
  label: string;
  items: Deadline[];
}

export function groupDeadlines(deadlines: Deadline[]): DeadlineGroup[] {
  const open = deadlines.filter((d) => !d.done);
  const bucket = (d: Deadline) => {
    const n = daysUntil(d.due);
    if (Number.isNaN(n)) return "later" as const;
    if (n < 0) return "late" as const;
    if (n === 0) return "today" as const;
    if (n <= 7) return "soon" as const;
    return "later" as const;
  };
  const groups: { key: DeadlineGroup["key"]; label: string }[] = [
    { key: "late", label: "عقب‌افتاده" },
    { key: "today", label: "امروز" },
    { key: "soon", label: "۷ روز آینده" },
    { key: "later", label: "بعدتر" },
  ];
  return groups
    .map((g) => ({ ...g, items: byDate(open.filter((d) => bucket(d) === g.key), "due") }))
    .filter((g) => g.items.length > 0);
}

export function classesOn(classes: ClassSlot[], weekday: number): ClassSlot[] {
  return classes.filter((c) => c.weekday === weekday).sort((a, b) => a.start.localeCompare(b.start));
}

/** Credit-weighted average (Iranian 0–20 scale); null when no grade is entered. */
export function gradeAverage(courses: Course[]): number | null {
  const graded = courses.filter((c) => c.grade !== null && c.credits > 0);
  const credits = graded.reduce((a, c) => a + c.credits, 0);
  if (!credits) return null;
  return graded.reduce((a, c) => a + (c.grade as number) * c.credits, 0) / credits;
}

/** The class that comes next: today's remaining classes first, then the following day. */
export function nextClass(classes: ClassSlot[], now: Date = new Date()): { slot: ClassSlot; inDays: number } | null {
  if (!classes.length) return null;
  const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const today = weekdayIndex(now);
  for (let i = 0; i <= 7; i += 1) {
    const day = (today + i) % 7;
    const list = classesOn(classes, day).filter((c) => i > 0 || c.end > hhmm);
    if (list.length) return { slot: list[0], inDays: i };
  }
  return null;
}
