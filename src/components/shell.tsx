"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { api, useApi } from "@/lib/client/api";
import { fa, relative } from "@/lib/client/format";
import { AudioMixer } from "./audio-mixer";
import { useApp } from "./app-provider";
import { Icon, type IconName } from "./icons";
import { Dropdown, MenuItem, Modal, Progress } from "./ui";

const NAV: { href: string; label: string; icon: IconName; mobile?: boolean }[] = [
  { href: "/", label: "خانه", icon: "home", mobile: true },
  { href: "/focus", label: "مرکز تمرکز", icon: "timer", mobile: true },
  { href: "/world", label: "جهان سه‌بعدی", icon: "cube", mobile: true },
  { href: "/rooms", label: "اتاق‌های مطالعه", icon: "door" },
  { href: "/friends", label: "دوستان و پارتی", icon: "users", mobile: true },
  { href: "/learn", label: "یادگیری", icon: "book" },
  { href: "/stats", label: "آمار و تحلیل", icon: "chart" },
  { href: "/avatar", label: "آواتار", icon: "shirt" },
  { href: "/inventory", label: "فروشگاه و موجودی", icon: "bag" },
  { href: "/achievements", label: "دستاوردها", icon: "trophy" },
  { href: "/settings", label: "تنظیمات", icon: "gear" },
];
const isActive = (path: string, href: string) => (href === "/" ? path === "/" : path.startsWith(href));

function NotificationBell() {
  const { me, refresh } = useApp();
  const router = useRouter();
  const { data, reload } = useApi<{ items: { id: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string }[] }>("/notifications");
  return (
    <Dropdown label="اعلان‌ها" align="end" panelClass="!w-80 max-w-[calc(100vw-2rem)]"
      trigger={<span className="btn btn-ghost btn-icon relative" onClick={() => { void reload(); }}>
        <Icon name="bell" />{me.unread > 0 && <span className="num absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-reward px-1 text-[10px] font-bold text-bg">{fa(me.unread)}</span>}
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

  return (
    <div className="min-h-dvh">
      {/* Desktop sidebar — fixed, right side (RTL) */}
      <aside className="fixed inset-y-0 right-0 z-40 hidden w-[228px] flex-col border-l border-line bg-bg px-4 pb-4 pt-5 lg:flex" aria-label="ناوبری اصلی">
        <Link href="/" className="mb-6 flex items-center gap-2 px-2" aria-label="LaLaMoz — خانه">
          <span className="tech text-xl font-bold tracking-wide text-ink">La<span className="text-accent">La</span>Moz</span>
        </Link>
        <nav className="flex-1 space-y-0.5 overflow-y-auto">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className="nav-link" aria-current={isActive(path, n.href) ? "page" : undefined}>
              <Icon name={n.icon} size={18} />{n.label}
              {n.href === "/learn" && me.dueCards > 0 && <span className="num mr-auto rounded-full bg-growth/20 px-1.5 text-[11px] text-growth">{fa(me.dueCards)}</span>}
            </Link>
          ))}
        </nav>
        <div className="mt-3 space-y-3 border-t border-line pt-3">
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs"><span className="text-mute">سطح <span className="num text-ink">{fa(me.user.level)}</span></span><span className="num text-dim">{fa(me.user.xp)} / {fa(me.user.nextLevelXp)}</span></div>
            <Progress value={xpPct} tone="growth" label="پیشرفت سطح" />
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-1.5 text-reward"><Icon name="coin" size={16} /><span className="num font-semibold">{fa(me.user.coins)}</span></span>
            <span className="flex items-center gap-1.5 text-xs text-mute" title="وضعیت ارتباط با سرور LaLaMoz">
              <span className={`h-2 w-2 rounded-full ${connected ? "bg-ok" : "bg-bad"}`} />{connected ? "سرور متصل" : "قطع ارتباط"}
            </span>
          </div>
        </div>
      </aside>

      {/* Main */}
      <div className="lg:pr-[228px]">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-line bg-bg/90 px-4 backdrop-blur lg:px-8">
          <div className="flex items-center gap-2">
            <Link href="/" className="tech text-lg font-bold lg:hidden">La<span className="text-accent">La</span>Moz</Link>
            <span className="hidden text-sm text-mute lg:inline">{current?.label}</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="num ml-1 flex items-center gap-1 rounded-full border border-line px-2.5 py-1 text-xs text-reward lg:hidden"><Icon name="coin" size={14} />{fa(me.user.coins)}</span>
            <span className="num ml-1 hidden items-center gap-1 rounded-full border border-line px-2.5 py-1 text-xs text-mute sm:flex" title="رشته مطالعه پیوسته"><Icon name="flame" size={14} className={me.user.streak ? "text-reward" : ""} />{fa(me.user.streak)} روز</span>
            <Dropdown label="مخلوط صدا" align="end" trigger={<span className={`btn btn-ghost btn-icon ${playing ? "!text-accent" : ""}`}><Icon name="volume" /></span>}>{() => <AudioMixer />}</Dropdown>
            <NotificationBell />
            <Dropdown label="منوی کاربر" align="end" trigger={<span className="btn btn-ghost !px-2"><span className="grid h-7 w-7 place-items-center rounded-full bg-raised text-xs font-bold text-accent">{me.user.displayName.slice(0, 1)}</span><span className="hidden max-w-24 truncate text-sm sm:inline">{me.user.displayName}</span></span>}>
              {(close) => (<>
                <div className="px-2.5 py-2"><p className="text-sm font-semibold">{me.user.displayName}</p><p className="tech text-xs text-dim ltr">@{me.user.username}</p></div>
                <hr className="divider my-1" />
                <MenuItem icon="gear" onClick={() => { close(); router.push("/settings"); }}>تنظیمات</MenuItem>
                <MenuItem icon="logout" danger onClick={logout}>خروج از حساب</MenuItem>
              </>)}
            </Dropdown>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 pb-28 pt-6 lg:px-8 lg:pb-12" key={path}><div className="anim-up">{children}</div></main>
      </div>

      {/* Mobile bottom navigation */}
      <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-bg/95 backdrop-blur lg:hidden" aria-label="ناوبری موبایل">
        {NAV.filter((n) => n.mobile).map((n) => (
          <Link key={n.href} href={n.href} aria-current={isActive(path, n.href) ? "page" : undefined}
            className={`flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] ${isActive(path, n.href) ? "text-accent" : "text-mute"}`}>
            <Icon name={n.icon} size={22} />{n.label.split(" ")[0]}
          </Link>
        ))}
        <button type="button" onClick={() => setMore(true)} className="flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] text-mute"><Icon name="menu" size={22} />بیشتر</button>
      </nav>
      <Modal open={more} onClose={() => setMore(false)} title="بخش‌های بیشتر">
        <div className="grid grid-cols-2 gap-2">
          {NAV.filter((n) => !n.mobile).map((n) => (
            <Link key={n.href} href={n.href} onClick={() => setMore(false)} className="card flex min-h-12 items-center gap-2.5 px-3 text-sm"><Icon name={n.icon} size={18} className="text-accent" />{n.label}</Link>
          ))}
        </div>
      </Modal>
    </div>
  );
}
