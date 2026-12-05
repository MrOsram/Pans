"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { api, useApi } from "@/lib/client/api";
import { fa, relative } from "@/lib/client/format";
import { AudioMixer } from "./audio-mixer";
import { useApp } from "./app-provider";
import { Icon, type IconName } from "./icons";
import { Dropdown, MenuItem, Modal, Progress } from "./ui";

type NavItem = { href: string; label: string; short: string; icon: IconName; group: "space" | "learn" | "social" | "identity"; mobile?: boolean; badge?: "due" | "live" };

const NAV: NavItem[] = [
  { href: "/", label: "خانه", short: "خانه", icon: "home", group: "space", mobile: true },
  { href: "/focus", label: "مرکز تمرکز", short: "تمرکز", icon: "timer", group: "space", mobile: true },
  { href: "/world", label: "جهان سه‌بعدی", short: "جهان", icon: "cube", group: "space", mobile: true, badge: "live" },
  { href: "/rooms", label: "اتاق‌های مطالعه", short: "اتاق‌ها", icon: "door", group: "space" },
  { href: "/learn", label: "یادگیری", short: "یادگیری", icon: "book", group: "learn", badge: "due" },
  { href: "/stats", label: "آمار و تحلیل", short: "آمار", icon: "chart", group: "learn" },
  { href: "/friends", label: "دوستان و پارتی", short: "دوستان", icon: "users", group: "social", mobile: true },
  { href: "/avatar", label: "آواتار", short: "آواتار", icon: "shirt", group: "identity" },
  { href: "/inventory", label: "فروشگاه و موجودی", short: "فروشگاه", icon: "bag", group: "identity" },
  { href: "/achievements", label: "دستاوردها", short: "دستاوردها", icon: "trophy", group: "identity" },
  { href: "/settings", label: "تنظیمات", short: "تنظیمات", icon: "gear", group: "identity" },
];
const GROUPS: { key: NavItem["group"]; label: string }[] = [
  { key: "space", label: "فضای کار" },
  { key: "learn", label: "یادگیری" },
  { key: "social", label: "اجتماعی" },
  { key: "identity", label: "هویت و رشد" },
];
const isActive = (path: string, href: string) => (href === "/" ? path === "/" : path.startsWith(href));

type LiveSession = { id: string; kind: "focus" | "break"; status: string; plannedSeconds: number | null; elapsedMs: number };

function TimerCard({ s }: { s: LiveSession }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (s.status !== "running") return;
    const t = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [s.status]);
  const remaining = Math.max(0, (s.plannedSeconds ?? 0) - s.elapsedMs / 1000 - tick);
  const mmss = `${String(Math.floor(remaining / 60)).padStart(2, "0")}:${String(Math.floor(remaining % 60)).padStart(2, "0")}`;
  return (
    <Link href="/focus" className="card card-pad group !block !rounded-[14px] !p-3.5 transition-colors hover:border-line-strong" aria-label="جلسه جاری تمرکز">
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-mute">{s.kind === "break" ? "استراحت" : "تمرکز"}</span>
        <span className={`status-dot ${s.status === "running" ? "accent pulse-soft" : "bad"}`} />
      </div>
      <div className="mt-0.5 flex items-end justify-between gap-2">
        <span className="tech text-xl font-semibold tabular-nums text-ink group-hover:text-accent ltr">{mmss}</span>
        <span className="text-[10px] text-dim">{s.status === "running" ? "در حال اجرا" : "متوقف"}</span>
      </div>
    </Link>
  );
}

function SidebarTimer() {
  const { data } = useApi<{ session: LiveSession | null }>("/focus/active", { interval: 20000 });
  const s = data?.session;
  if (!s) {
    return (
      <Link href="/focus" className="card card-pad group !block !rounded-[14px] !p-3.5 transition-colors hover:border-line-strong" aria-label="شروع تمرکز">
        <div className="flex items-center justify-between">
          <span className="text-[11px] text-mute">پومودورو</span>
          <span className="status-dot bad" />
        </div>
        <div className="mt-0.5 flex items-end justify-between gap-2">
          <span className="tech text-xl font-semibold tabular-nums text-ink group-hover:text-accent ltr">25:00</span>
          <span className="text-[10px] text-dim">آماده شروع</span>
        </div>
      </Link>
    );
  }
  return <TimerCard key={`${s.id}:${s.elapsedMs}:${s.status}`} s={s} />;
}

function NotificationBell() {
  const { me, refresh } = useApp();
  const router = useRouter();
  const { data, reload } = useApi<{ items: { id: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string }[] }>("/notifications");
  return (
    <Dropdown label="اعلان‌ها" align="end" panelClass="!w-80 max-w-[calc(100vw-2rem)]"
      trigger={<span className="icon-btn" onClick={() => { void reload(); }}>
        <Icon name="bell" size={18} />{me.unread > 0 && <span className="num absolute -left-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-bad px-1 text-[10px] font-bold text-bg">{fa(me.unread)}</span>}
      </span>}>
      {(close) => (
        <div>
          <div className="flex items-center justify-between px-2.5 py-1.5">
            <span className="text-sm font-semibold">اعلان‌ها</span>
            {me.unread > 0 && <button className="text-xs text-accent" onClick={async () => { await api("/notifications/read", { body: {} }); await reload(); await refresh(); }}>خوانده شد</button>}
          </div>
          <div className="max-h-80 overflow-y-auto">
            {!data?.items.length && <p className="px-3 py-6 text-center text-sm text-mute">اعلانی ندارید.</p>}
            {data?.items.map((n) => (
              <button key={n.id} role="menuitem" className="block w-full rounded-md px-3 py-2 text-start hover:bg-white/5" onClick={() => { close(); if (n.link) router.push(n.link); }}>
                <div className="flex items-start gap-2">
                  {!n.readAt && <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />}
                  <div className="min-w-0"><p className="text-sm">{n.title}</p>{n.body && <p className="truncate text-xs text-mute">{n.body}</p>}<p className="text-[11px] text-dim">{relative(n.createdAt)}</p></div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </Dropdown>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const { me, connected, audio } = useApp();
  const [more, setMore] = useState(false);
  const immersive = /^\/rooms\/(view\/?|[^/]+\/?)$/.test(path);
  if (immersive) return <>{children}</>;
  const current = NAV.find((n) => isActive(path, n.href));
  const xpPct = (me.user.xp - me.user.levelStartXp) / Math.max(1, me.user.nextLevelXp - me.user.levelStartXp);
  const logout = async () => { await api("/auth/logout", { method: "POST", body: {} }); router.replace("/login"); };
  const playing = audio.armed && (audio.mix.ambience !== "none" || audio.mix.music !== "none");
  const xpInLevel = Math.max(0, me.user.xp - me.user.levelStartXp);

  return (
    <div className="relative min-h-dvh">
      <div className="app-ambient" aria-hidden="true" />

      {/* Desktop sidebar — fixed, right side (RTL) */}
      <aside className="sidebar fixed inset-y-0 right-0 z-40 hidden w-[248px] flex-col border-l border-line bg-input/85 backdrop-blur-xl lg:flex" aria-label="ناوبری اصلی">
        <Link href="/" className="flex h-16 shrink-0 items-center gap-2.5 border-b border-line px-4" aria-label="LaLaMoz — خانه">
          <span className="brand-mark">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.8 2.6 2.8 14.4 0 17M12 3.5c-2.8 2.6-2.8 14.4 0 17" />
            </svg>
          </span>
          <span className="tech text-lg font-bold tracking-wide text-ink">La<span className="text-accent">La</span>Moz</span>
          <span className="brand-tag">3D</span>
        </Link>

        <nav className="flex-1 overflow-y-auto px-3 pb-2 pt-1">
          {GROUPS.map((g) => (
            <div key={g.key}>
              <p className="nav-group-label">{g.label}</p>
              <div className="space-y-0.5">
                {NAV.filter((n) => n.group === g.key).map((n) => (
                  <Link key={n.href} href={n.href} className="nav-link" aria-current={isActive(path, n.href) ? "page" : undefined}>
                    <Icon name={n.icon} size={18} />
                    <span className="truncate">{n.label}</span>
                    {n.badge === "due" && me.dueCards > 0 && <span className="nav-badge warm">{fa(me.dueCards)}</span>}
                    {n.badge === "live" && <span className="nav-badge live">LIVE</span>}
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <div className="shrink-0 space-y-2.5 border-t border-line p-3">
          <SidebarTimer />
          <div className="card card-pad !rounded-[14px] !p-3.5">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="text-mute">سطح <span className="num text-ink">{fa(me.user.level)}</span></span>
              <span className="tech text-[11px] text-dim" dir="ltr">{fa(xpInLevel)} / {fa(me.user.nextLevelXp - me.user.levelStartXp)} XP</span>
            </div>
            <Progress value={xpPct} tone="growth" label="پیشرفت سطح" />
            <div className="mt-3 flex items-center justify-between border-t border-line pt-2.5">
              <span className="flex items-center gap-1.5 text-sm text-reward"><Icon name="coin" size={16} /><span className="num font-semibold">{fa(me.user.coins)}</span></span>
              <span className="flex items-center gap-1.5 text-[11px] text-mute" title="وضعیت ارتباط با سرور LaLaMoz">
                <span className={`status-dot ${connected ? "" : "bad"}`} />{connected ? "سرور متصل" : "قطع ارتباط"}
              </span>
            </div>
          </div>
        </div>
      </aside>

      {/* Main */}
      <div className="relative z-10 lg:pr-[248px]">
        <header className="topbar sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-line bg-bg/75 px-4 backdrop-blur-xl lg:px-7">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link href="/" className="tech text-lg font-bold lg:hidden">La<span className="text-accent">La</span>Moz</Link>
            <div className="hidden min-w-0 lg:block">
              <h2 className="tech truncate text-[17px] font-semibold leading-tight text-ink">{current?.label ?? "خانه"}</h2>
              <p className="truncate text-[10.5px] text-dim">فضای مطالعه مجازی</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="pill hidden md:inline-flex" title="وضعیت اتصال"><span className={`status-dot ${connected ? "accent" : "bad"}`} />{connected ? "برخط" : "آفلاین"}</span>
            <span className="num hidden items-center gap-1.5 rounded-full border border-line bg-card/80 px-2.5 py-1 text-xs text-reward sm:flex" title="سکه‌های شما"><Icon name="coin" size={14} />{fa(me.user.coins)}</span>
            <span className="num hidden items-center gap-1.5 rounded-full border border-line bg-card/80 px-2.5 py-1 text-xs text-mute xs:flex" title="رشته مطالعه پیوسته"><Icon name="flame" size={14} className={me.user.streak ? "text-reward" : ""} />{fa(me.user.streak)} روز</span>
            <Dropdown label="مخلوط صدا" align="end" trigger={<span className={`icon-btn ${playing ? "!text-accent !border-accent/40" : ""}`}><Icon name="volume" size={18} /></span>}>{() => <AudioMixer />}</Dropdown>
            <NotificationBell />
            <Dropdown label="منوی کاربر" align="end" trigger={<span className="user-chip">
              <span className="avatar-circle h-8 w-8 text-xs">{me.user.displayName.slice(0, 1)}</span>
              <span className="hidden text-start sm:block">
                <span className="block max-w-24 truncate text-[13px] font-semibold leading-tight">{me.user.displayName}</span>
                <span className="tech block text-[10px] leading-tight text-dim" dir="ltr">LVL {fa(me.user.level)} · {fa(me.user.xp)} XP</span>
              </span>
              <Icon name="chevron" size={14} className="hidden text-dim sm:block" />
            </span>}>
              {(close) => (<>
                <div className="px-2.5 py-2"><p className="text-sm font-semibold">{me.user.displayName}</p><p className="tech text-xs text-dim ltr">@{me.user.username}</p></div>
                <hr className="divider my-1" />
                <MenuItem icon="gear" onClick={() => { close(); router.push("/settings"); }}>تنظیمات</MenuItem>
                <MenuItem icon="logout" danger onClick={logout}>خروج از حساب</MenuItem>
              </>)}
            </Dropdown>
          </div>
        </header>

        <main className="mx-auto max-w-[1400px] px-4 pb-28 pt-6 lg:px-7 lg:pb-10" key={path}><div className="anim-up">{children}</div></main>
      </div>

      {/* Mobile bottom navigation */}
      <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-bg/95 backdrop-blur-xl lg:hidden" aria-label="ناوبری موبایل">
        {NAV.filter((n) => n.mobile).map((n) => {
          const active = isActive(path, n.href);
          return (
            <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined}
              className={`relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] ${active ? "text-accent" : "text-mute"}`}>
              {active && <span className="absolute inset-x-5 top-0 h-[2px] rounded-full bg-gradient-to-l from-accent to-growth" />}
              <Icon name={n.icon} size={22} />{n.short}
            </Link>
          );
        })}
        <button type="button" onClick={() => setMore(true)} className="flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] text-mute"><Icon name="menu" size={22} />بیشتر</button>
      </nav>
      <Modal open={more} onClose={() => setMore(false)} title="بخش‌های بیشتر">
        <div className="grid grid-cols-2 gap-2">
          {NAV.filter((n) => !n.mobile).map((n) => (
            <Link key={n.href} href={n.href} onClick={() => setMore(false)} className="card card-muted flex min-h-12 items-center gap-2.5 px-3 text-sm"><Icon name={n.icon} size={18} className="text-accent" />{n.label}</Link>
          ))}
        </div>
      </Modal>
    </div>
  );
}
