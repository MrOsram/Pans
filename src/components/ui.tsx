"use client";
import {
  createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState,
  type ButtonHTMLAttributes, type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./icons";

/* ───────── Button ───────── */
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "default" | "primary" | "ghost" | "danger" | "reward";
  size?: "sm" | "md" | "lg";
  icon?: IconName;
  loading?: boolean;
};
export function Button({ variant = "default", size = "md", icon, loading, children, className = "", disabled, ...p }: BtnProps) {
  const v = { default: "", primary: "btn-primary", ghost: "btn-ghost", danger: "btn-danger", reward: "btn-reward" }[variant];
  const s = { sm: "btn-sm", md: "", lg: "btn-lg" }[size];
  return (
    <button type="button" {...p} disabled={disabled || loading} className={`btn ${v} ${s} ${!children ? "btn-icon" : ""} ${className}`}>
      {loading ? <Spinner size={16} /> : icon ? <Icon name={icon} size={size === "sm" ? 15 : 18} /> : null}
      {children}
    </button>
  );
}

/* ───────── Form ───────── */
export function Field({ label, hint, error, children, className = "" }: { label?: string; hint?: string; error?: string | null; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      {label && <span className="label">{label}</span>}
      {children}
      {error ? <span role="alert" className="mt-1 block text-xs text-bad">{error}</span> : hint ? <span className="hint mt-1 block">{hint}</span> : null}
    </label>
  );
}
export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors ${checked ? "border-accent bg-accent/30" : "border-line-strong bg-input"}`}>
      <span className={`absolute top-0.5 h-4.5 w-4.5 rounded-full transition-all ${checked ? "right-[1.4rem] bg-accent" : "right-0.5 bg-mute"}`} style={{ width: 18, height: 18 }} />
    </button>
  );
}
export function Slider({ value, onChange, min = 0, max = 1, step = 0.01, label }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; label: string }) {
  return <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} dir="ltr" />;
}

/* ───────── Surfaces ───────── */
export function Card({ children, className = "", pad = true, ...rest }: { children: ReactNode; className?: string; pad?: boolean } & React.HTMLAttributes<HTMLDivElement>) {
  return <div {...rest} className={`card ${pad ? "card-pad" : ""} ${className}`}>{children}</div>;
}
export function Badge({ children, tone = "default" }: { children: ReactNode; tone?: "default" | "ok" | "bad" | "reward" | "accent" | "growth" }) {
  const c = {
    default: "",
    ok: "!border-ok/35 !text-ok !bg-ok/10",
    bad: "!border-bad/35 !text-bad !bg-bad/10",
    reward: "!border-reward/35 !text-reward !bg-reward/10",
    accent: "!border-accent/35 !text-accent !bg-accent/10",
    growth: "!border-growth/35 !text-growth !bg-growth/10",
  }[tone];
  return <span className={`chip ${c}`}>{children}</span>;
}

/** KPI tile used across dashboards — reference-inspired card + tag + big value + footer. */
export function Kpi({ label, value, tag, foot, children, className = "" }: { label: string; value: ReactNode; tag?: ReactNode; foot?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={`card card-hover card-pad ${className}`}>
      <div className="kpi-label"><span>{label}</span>{tag}</div>
      <div className="kpi-value">{value}</div>
      {children}
      {foot && <div className="kpi-foot">{foot}</div>}
    </div>
  );
}
export function Progress({ value, tone = "accent", label }: { value: number; tone?: "accent" | "reward" | "ok" | "growth"; label?: string }) {
  const pct = Math.max(0, Math.min(100, value * 100));
  const bg = {
    accent: "bg-gradient-to-l from-accent/45 to-accent shadow-[0_0_12px_rgba(124,199,238,.45)]",
    reward: "bg-gradient-to-l from-reward/45 to-reward shadow-[0_0_12px_rgba(223,193,132,.4)]",
    ok: "bg-gradient-to-l from-ok/45 to-ok shadow-[0_0_12px_rgba(138,200,172,.4)]",
    growth: "bg-gradient-to-l from-growth/45 to-growth shadow-[0_0_12px_rgba(169,155,232,.45)]",
  }[tone];
  return (
    <div role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={label} className="h-1.5 w-full overflow-hidden rounded-full bg-input">
      <div className={`h-full rounded-full ${bg} transition-[width] duration-500`} style={{ width: `${pct}%` }} />
    </div>
  );
}
export function PageHeader({ title, sub, actions, eyebrow }: { title: string; sub?: string; actions?: ReactNode; eyebrow?: string }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <div className="mb-2 flex items-center gap-2">
          <span className="h-[3px] w-7 rounded-full bg-gradient-to-l from-accent to-growth" />
          {eyebrow && <span className="tech text-[10px] tracking-[0.18em] text-dim">{eyebrow}</span>}
        </div>
        <h1 className="h-page">{title}</h1>
        {sub && <p className="mt-1 max-w-2xl text-sm text-mute">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/* ───────── States ───────── */
export function Spinner({ size = 20 }: { size?: number }) {
  return <svg className="spin" width={size} height={size} viewBox="0 0 24 24" fill="none" role="status" aria-label="در حال بارگذاری"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".25" strokeWidth="3" /><path d="M21 12a9 9 0 00-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>;
}
export function Skeleton({ className = "h-20" }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />;
}
export function Empty({ icon = "info", title, text, action }: { icon?: IconName; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong px-6 py-10 text-center">
      <span className="grid h-11 w-11 place-items-center rounded-full bg-raised text-mute"><Icon name={icon} /></span>
      <p className="font-semibold">{title}</p>
      {text && <p className="max-w-sm text-sm text-mute">{text}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
export function ErrorState({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-2 rounded-lg border border-bad/30 bg-bad/5 px-6 py-8 text-center">
      <p className="font-semibold text-bad">مشکلی پیش آمد</p>
      <p className="text-sm text-mute">{message}</p>
      {retry && <Button size="sm" onClick={retry}>تلاش دوباره</Button>}
    </div>
  );
}

/* ───────── Tabs ───────── */
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { key: T; label: string; badge?: number }[]; value: T; onChange: (k: T) => void }) {
  return (
    <div role="tablist" className="seg">
      {tabs.map((t) => (
        <button key={t.key} role="tab" type="button" aria-selected={value === t.key} className="tab" onClick={() => onChange(t.key)}>
          {t.label}
          {!!t.badge && <span className="num mr-1.5 rounded-full bg-accent/20 px-1.5 text-[11px] text-accent">{t.badge}</span>}
        </button>
      ))}
    </div>
  );
}

/* ───────── Modal ───────── */
export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const node = ref.current;
    const focusables = () => Array.from(node?.querySelectorAll<HTMLElement>('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])') ?? []).filter((e) => !e.hasAttribute("disabled"));
    setTimeout(() => (focusables()[1] ?? focusables()[0])?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); }
      if (e.key === "Tab") {
        const f = focusables();
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; prev?.focus(); };
  }, [open, onClose]);
  if (!open || !mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 p-0 anim-in sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} className={`card anim-pop flex max-h-[92dvh] w-full flex-col rounded-b-none sm:rounded-b-[16px] ${wide ? "sm:max-w-2xl" : "sm:max-w-md"}`}>
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <h2 id={titleId} className="h-section">{title}</h2>
          <Button variant="ghost" size="sm" icon="x" aria-label="بستن" onClick={onClose} />
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-start gap-2 border-t border-line px-5 py-3.5">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/* ───────── Dropdown ───────── */
export function Dropdown({ trigger, children, align = "start", label, panelClass = "" }: { trigger: ReactNode; children: (close: () => void) => ReactNode; align?: "start" | "end"; label: string; panelClass?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={() => setOpen((o) => !o)} className="contents">{trigger}</button>
      {open && (
        <div role="menu" className={`card anim-pop absolute top-full z-50 mt-2 min-w-52 p-1.5 shadow-2xl shadow-black/40 ${align === "end" ? "left-0" : "right-0"} ${panelClass}`}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}
export function MenuItem({ children, icon, onClick, danger }: { children: ReactNode; icon?: IconName; onClick?: () => void; danger?: boolean }) {
  return (
    <button role="menuitem" type="button" onClick={onClick} className={`flex min-h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-start text-sm hover:bg-white/5 ${danger ? "text-bad" : "text-ink"}`}>
      {icon && <Icon name={icon} size={16} />}
      {children}
    </button>
  );
}

/* ───────── Tooltip ───────── */
export function Tooltip({ text, children }: { text: string; children: ReactNode }) {
  const id = useId();
  return (
    <span className="group relative inline-flex" aria-describedby={id}>
      {children}
      <span id={id} role="tooltip" className="pointer-events-none absolute right-1/2 top-full z-50 mt-1.5 w-max max-w-64 translate-x-1/2 rounded-md border border-line-strong bg-raised px-2.5 py-1.5 text-xs leading-relaxed text-ink opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">{text}</span>
    </span>
  );
}

/* ───────── Toasts ───────── */
type Toast = { id: number; text: string; tone: "ok" | "bad" | "info" };
const ToastCtx = createContext<(text: string, tone?: Toast["tone"]) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: Toast["tone"] = "info") => {
    const id = Date.now() + Math.random();
    setItems((l) => [...l.slice(-3), { id, text, tone }]);
    setTimeout(() => setItems((l) => l.filter((t) => t.id !== id)), 4200);
  }, []);
  const value = useMemo(() => push, [push]);
  return (
    <ToastCtx.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-[90] flex flex-col items-center gap-2 px-4 lg:bottom-6">
        {items.map((t) => (
          <div key={t.id} className={`card anim-up pointer-events-auto flex items-center gap-2 px-4 py-2.5 text-sm shadow-2xl shadow-black/40 ${t.tone === "ok" ? "!border-ok/40" : t.tone === "bad" ? "!border-bad/40" : ""}`}>
            <Icon name={t.tone === "ok" ? "check" : t.tone === "bad" ? "x" : "info"} size={16} className={t.tone === "ok" ? "text-ok" : t.tone === "bad" ? "text-bad" : "text-accent"} />
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ───────── Charts (SVG, data-driven) ───────── */
export function BarChart({ data, unit = "دقیقه", height = 140, labelEvery = 5, color = "var(--color-accent)", format }: { data: { label: string; value: number }[]; unit?: string; height?: number; labelEvery?: number; color?: string; format?: (v: number) => string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const W = 100 / data.length;
  const rawId = useId();
  const gid = `bar-${rawId.replace(/[:]/g, "")}`;
  const vbH = height / 4;
  return (
    <div>
      <svg viewBox={`0 0 ${100} ${vbH}`} preserveAspectRatio="none" className="w-full" style={{ height }} role="img" aria-label={`نمودار ستونی (${unit})`}>
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2={vbH} gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={color} stopOpacity="0.95" />
            <stop offset="100%" stopColor={color} stopOpacity="0.22" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((g) => <line key={g} x1="0" x2="100" y1={vbH * g} y2={vbH * g} stroke="rgba(168,182,202,.08)" strokeWidth="0.3" vectorEffect="non-scaling-stroke" />)}
        <line x1="0" x2="100" y1={vbH} y2={vbH} stroke="rgba(124,199,238,.18)" strokeWidth="0.3" vectorEffect="non-scaling-stroke" />
        {data.map((d, i) => {
          const h = (d.value / max) * (vbH - 1.5);
          const last = i === 0 || i === data.length - 1;
          return (
            <rect key={i} x={100 - (i + 1) * W + W * 0.2} width={W * 0.6} y={vbH - h} height={Math.max(h, d.value > 0 ? 0.7 : 0)} rx="0.9" fill={`url(#${gid})`} opacity={d.value ? (last ? 1 : 0.9) : 0}>
              <title>{`${d.label}: ${format ? format(d.value) : d.value} ${unit}`}</title>
            </rect>
          );
        })}
      </svg>
      <div className="mt-1 flex justify-between text-[10px] text-dim" dir="rtl">
        {data.map((d, i) => <span key={i} className="min-w-0 flex-1 text-center">{i % labelEvery === 0 || i === data.length - 1 ? d.label : ""}</span>)}
      </div>
    </div>
  );
}
export function Donut({ data, size = 140 }: { data: { label: string; value: number; color: string }[]; size?: number }) {
  const total = data.reduce((a, d) => a + d.value, 0);
  const R = 40, C = 2 * Math.PI * R;
  let off = 0;
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} role="img" aria-label="نمودار توزیع">
      <circle cx="50" cy="50" r={R} fill="none" stroke="var(--color-input)" strokeWidth="12" />
      {total > 0 && data.map((d, i) => {
        const len = (d.value / total) * C;
        const el = <circle key={i} cx="50" cy="50" r={R} fill="none" stroke={d.color} strokeWidth="12" strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-off} transform="rotate(-90 50 50)"><title>{`${d.label}: ${d.value}`}</title></circle>;
        off += len;
        return el;
      })}
    </svg>
  );
}
