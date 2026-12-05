"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { api, useApi } from "@/lib/client/api";
import { dateFa, fa, relative } from "@/lib/client/format";
import { AudioMixer } from "./audio-mixer";
import { useApp } from "./app-provider";
import { Icon, type IconName } from "./icons";
import { Dropdown, MenuItem, Modal } from "./ui";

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
const TODAY = new Date();

function BrandMark() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" strokeLinejoin="miter" className="shrink-0 text-ink" aria-hidden="true">
      <path d="M4 18h5v-5h5V8h6" />
    </svg>
  );
}

interface PlanItem { id: string; weekday: number; subject: string | null; color: string | null; minutes: number; doneMinutes: number | null }

function SidebarSubjects() {
  const { data } = useApi<{ items: PlanItem[] }>("/plan", { interval: 60000 });
  const groups = new Map<string, { name: string; color: string | null; total: number; done: number }>();
  for (const p of data?.items ?? []) {
    const key = p.subject ?? "عمومی";
    const g = groups.get(key) ?? { name: key, color: p.color, total: 0, done: 0 };
    g.total += p.minutes;
    g.done += Math.min(p.minutes, p.doneMinutes ?? 0);
    groups.set(key, g);
  }
  const items = [...groups.values()].sort((a, b) => b.total - a.total).slice(0, 3);
  return (
    <div className="mt-auto shrink-0 border-t border-line pt-4">
      <p className="nav-group-label">درس‌های فعال</p>
      {!items.length ? (
        <Link href="/learn?tab=plan" className="text-xs text-accent hover:underline">برنامه هفتگی بسازید →</Link>
      ) : (
        <div className="space-y-2">
          {items.map((s) => {
            const pct = Math.min(100, Math.round((s.done / Math.max(1, s.total)) * 100));
            return (
              <Link key={s.name} href="/learn?tab=plan" className="card-muted block rounded-[12px] border p-2.5 transition-colors hover:border-line-strong">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-semibold text-ink">{s.name}</span>
                  <span className="tech text-[11px] text-accent">{fa(pct)}٪</span>
                </div>
                <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-bg">
                  <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${pct}%`, background: s.color ?? "var(--color-accent)" }} />
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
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
  const logout = async () => { await api("/auth/logout", { method: "POST", body: {} }); router.replace("/login"); };
  const playing = audio.armed && (audio.mix.ambience !== "none" || audio.mix.music !== "none");

  return (
    <div className="relative min-h-dvh">
      <div className="app-ambient" aria-hidden="true" />

      {/* Desktop sidebar — fixed, right side (RTL) */}
      <aside className="fixed inset-y-0 right-0 z-40 hidden w-[224px] flex-col gap-6 border-l border-line bg-card px-4 py-5 lg:flex" aria-label="ناوبری اصلی">
        <Link href="/" className="flex shrink-0 items-center gap-2.5 px-2" aria-label="LaLaMoz — خانه">
          <BrandMark />
          <span className="tech text-lg font-medium tracking-[0.04em] text-ink">LaLaMoz</span>
        </Link>

        <nav className="flex-1 overflow-y-auto">
          {GROUPS.map((g) => (
            <div key={g.key} className="mb-1.5">
              <p className="nav-group-label">{g.label}</p>
              <div className="space-y-0.5">
                {NAV.filter((n) => n.group === g.key).map((n) => (
                  <Link key={n.href} href={n.href} className="nav-link" aria-current={isActive(path, n.href) ? "page" : undefined}>
                    <Icon name={n.icon} size={16} />
                    <span className="truncate">{n.label}</span>
                    {n.badge === "due" && me.dueCards > 0 && <span className="nav-badge">{fa(me.dueCards)}</span>}
                    {n.badge === "live" && <span className="nav-badge live">LIVE</span>}
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <SidebarSubjects />
        <Dropdown label="منوی کاربر" align="start" trigger={<span className="flex w-full shrink-0 items-center gap-2.5 border-t border-line pt-4 text-start">
          <span className="relative">
            <span className="avatar-circle h-[34px] w-[34px] text-xs">{me.user.displayName.slice(0, 1)}</span>
            <span className={`absolute -bottom-0.5 -left-0.5 h-2.5 w-2.5 rounded-full border-2 border-card ${connected ? "bg-ok" : "bg-bad"}`} title={connected ? "متصل" : "قطع ارتباط"} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium text-ink">{me.user.displayName}</span>
            <span className="tech block text-[10.5px] text-dim ltr">LVL {fa(me.user.level)} · {fa(me.user.xp)} XP</span>
          </span>
          <Icon name="chevron" size={14} className="text-dim" />
        </span>}>
          {(close) => (<>
            <div className="px-2.5 py-2"><p className="text-sm font-semibold">{me.user.displayName}</p><p className="tech text-xs text-dim ltr">@{me.user.username}</p></div>
            <hr className="divider my-1" />
            <MenuItem icon="gear" onClick={() => { close(); router.push("/settings"); }}>تنظیمات</MenuItem>
            <MenuItem icon="logout" danger onClick={logout}>خروج از حساب</MenuItem>
          </>)}
        </Dropdown>
      </aside>

      {/* Main */}
      <div className="dot-grid relative z-10 lg:pr-[224px]">
        <header className="sticky top-0 z-30 flex h-[68px] items-center justify-between gap-3 border-b border-line bg-bg/85 px-4 backdrop-blur-lg lg:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/" className="flex items-center gap-2 lg:hidden"><BrandMark /><span className="text-lg font-bold">LaLaMoz</span></Link>
            <h2 className="tech hidden items-center gap-2 truncate text-[18px] font-medium tracking-[0.02em] text-ink lg:flex">
              <Icon name={current?.icon ?? "home"} size={18} />{current?.label ?? "خانه"}
            </h2>
            <span className={`sync-pill hidden md:inline-flex`} title="همگام با ساعت سرور"><span className={`sync-dot ${connected ? "" : "!bg-bad"}`} />{connected ? "همگام" : "آفلاین"}</span>
            <span suppressHydrationWarning className="tech hidden rounded-lg border border-line bg-raised px-2.5 py-1 text-[11.5px] text-mute xl:inline-block ltr">{dateFa(TODAY, { weekday: "short", day: "numeric", month: "short" })}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="num hidden items-center gap-1.5 rounded-full border border-line bg-raised px-2.5 py-1 text-xs text-reward sm:flex" title="سکه‌های شما"><Icon name="coin" size={14} />{fa(me.user.coins)}</span>
            <span className="num hidden items-center gap-1.5 rounded-full border border-line bg-raised px-2.5 py-1 text-xs text-mute xs:flex" title="رشته مطالعه پیوسته"><Icon name="flame" size={14} className={me.user.streak ? "text-reward" : ""} />{fa(me.user.streak)}</span>
            <Link href="/focus" className="btn btn-primary btn-sm hidden sm:inline-flex"><Icon name="play" size={13} />تمرکز</Link>
            <Dropdown label="مخلوط صدا" align="end" trigger={<span className={`icon-btn ${playing ? "!text-accent !border-accent/60" : ""}`}><Icon name="volume" size={17} /></span>}>{() => <AudioMixer />}</Dropdown>
            <NotificationBell />
            <Dropdown label="منوی کاربر" align="end" trigger={<span className="icon-btn lg:hidden"><span className="avatar-circle h-6 w-6 text-[10px]">{me.user.displayName.slice(0, 1)}</span></span>}>
              {(close) => (<>
                <div className="px-2.5 py-2"><p className="text-sm font-semibold">{me.user.displayName}</p><p className="tech text-xs text-dim ltr">@{me.user.username} · {fa(me.user.xp)} XP</p></div>
                <hr className="divider my-1" />
                <MenuItem icon="gear" onClick={() => { close(); router.push("/settings"); }}>تنظیمات</MenuItem>
                <MenuItem icon="logout" danger onClick={logout}>خروج از حساب</MenuItem>
              </>)}
            </Dropdown>
          </div>
        </header>

        <main className="mx-auto max-w-[1400px] px-4 pb-28 pt-5 lg:px-7 lg:pb-8" key={path}><div className="anim-up">{children}</div></main>
      </div>

      {/* Mobile bottom navigation */}
      <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-card/95 backdrop-blur-xl lg:hidden" aria-label="ناوبری موبایل">
        {NAV.filter((n) => n.mobile).map((n) => {
          const active = isActive(path, n.href);
          return (
            <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined}
              className={`relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] ${active ? "text-growth" : "text-mute"}`}>
              {active && <span className="absolute inset-x-5 top-0 h-[2px] rounded-full bg-growth" />}
              <Icon name={n.icon} size={21} />{n.short}
            </Link>
          );
        })}
        <button type="button" onClick={() => setMore(true)} className="flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] text-mute"><Icon name="menu" size={21} />بیشتر</button>
      </nav>
      <Modal open={more} onClose={() => setMore(false)} title="بخش‌های بیشتر">
        <div className="grid grid-cols-2 gap-2">
          {NAV.filter((n) => !n.mobile).map((n) => (
            <Link key={n.href} href={n.href} onClick={() => setMore(false)} className="card-muted flex min-h-12 items-center gap-2.5 rounded-[12px] border px-3 text-sm"><Icon name={n.icon} size={18} className="text-growth" />{n.label}</Link>
          ))}
        </div>
      </Modal>
    </div>
  );
}
