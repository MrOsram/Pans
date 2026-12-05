"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/client/api";
import { IS_STATIC } from "@/lib/client/static-mode";
import { Icon } from "@/components/icons";
import { Button, Field } from "@/components/ui";

function AuthForm() {
  const router = useRouter();
  const next = useSearchParams().get("next");
  const [mode, setMode] = useState<"login" | "register">("login");
  const [f, setF] = useState({ username: "", password: "", displayName: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      await api(mode === "login" ? "/auth/login" : "/auth/register", { body: mode === "login" ? { username: f.username, password: f.password } : f });
      router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
    } catch (x) {
      setErr((x as Error).message);
      setBusy(false);
    }
  };

  return (
    <main className="relative grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <div className="app-ambient" aria-hidden="true" />
      <section className="relative hidden flex-col justify-between overflow-hidden border-l border-line p-12 lg:flex">
        <div aria-hidden="true" className="pointer-events-none absolute -right-24 top-1/4 h-96 w-96 rounded-full bg-accent/10 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute -left-16 bottom-10 h-80 w-80 rounded-full bg-growth/10 blur-3xl" />
        <div className="relative flex items-center gap-2.5">
          <span className="brand-mark">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.8 2.6 2.8 14.4 0 17M12 3.5c-2.8 2.6-2.8 14.4 0 17" />
            </svg>
          </span>
          <span className="tech text-xl font-bold tracking-wide">La<span className="text-accent">La</span>Moz</span>
          <span className="brand-tag">3D</span>
        </div>
        <div className="relative max-w-md">
          <p className="tech mb-3 text-[11px] tracking-[0.2em] text-dim">VIRTUAL STUDY WORLD</p>
          <h1 className="text-3xl font-bold leading-[1.5]">مطالعه، در فضایی که ذهن را <span className="bg-gradient-to-l from-accent to-growth bg-clip-text text-transparent">آرام</span> می‌کند.</h1>
          <p className="mt-4 text-mute">تایمر تمرکز با زمان معتبر سرور، مرور فاصله‌دار، و اتاق‌های سه‌بعدی چندنفره برای مطالعه همراه دوستان.</p>
          <ul className="mt-8 space-y-3 text-sm text-mute">
            {[
              { icon: "cube" as const, text: "شش محیط سه‌بعدی با نورپردازی و صدای محیطی" },
              { icon: "shield" as const, text: "پاداش فقط برای زمان تمرکز واقعیِ اندازه‌گیری‌شده" },
              { icon: "users" as const, text: "حضور هم‌زمان با دوستان، نشستن واقعی روی صندلی‌ها" },
            ].map((row) => (
              <li key={row.text} className="flex items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] border border-line bg-raised/70 text-accent"><Icon name={row.icon} size={17} /></span>
                {row.text}
              </li>
            ))}
          </ul>
          <div className="mt-9 flex items-center gap-3 text-xs text-dim">
            <span className="flex items-center gap-1.5"><span className="status-dot" />اتاق‌های زنده</span>
            <span className="text-line-strong">|</span>
            <span className="flex items-center gap-1.5"><Icon name="timer" size={13} />تایمر همگام</span>
            <span className="text-line-strong">|</span>
            <span className="flex items-center gap-1.5"><Icon name="cards" size={13} />مرور فاصله‌دار</span>
          </div>
        </div>
        <p className="relative text-xs text-dim">LaLaMoz — فضای مطالعه مجازی</p>
      </section>

      <section className="relative flex items-center justify-center p-6">
        <div className="w-full max-w-[400px]">
          <div className="mb-5 flex items-center gap-2.5 lg:hidden">
            <span className="brand-mark">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.8 2.6 2.8 14.4 0 17M12 3.5c-2.8 2.6-2.8 14.4 0 17" />
              </svg>
            </span>
            <span className="tech text-xl font-bold">La<span className="text-accent">La</span>Moz</span>
            <span className="brand-tag">3D</span>
          </div>
          <form onSubmit={submit} className="card space-y-4 p-6 sm:p-7" noValidate>
            <div>
              <h2 className="h-page">{mode === "login" ? "ورود به حساب" : "ساخت حساب جدید"}</h2>
              <p className="mt-1 text-sm text-mute">{mode === "login" ? "خوش آمدید؛ ادامه مطالعه‌تان آماده است." : "فقط نام کاربری و گذرواژه لازم است."}</p>
            </div>
            {mode === "register" && (
              <Field label="نام نمایشی"><input className="input" value={f.displayName} maxLength={40} onChange={(e) => setF({ ...f, displayName: e.target.value })} autoComplete="nickname" required /></Field>
            )}
            <Field label="نام کاربری" hint="۳ تا ۲۴ نویسه: حروف انگلیسی، عدد و _"><input className="input ltr text-left" value={f.username} maxLength={24} onChange={(e) => setF({ ...f, username: e.target.value })} autoComplete="username" autoCapitalize="none" spellCheck={false} required /></Field>
            <Field label="گذرواژه" hint={mode === "register" ? "حداقل ۸ نویسه" : undefined}><input className="input ltr text-left" type="password" value={f.password} maxLength={72} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete={mode === "login" ? "current-password" : "new-password"} required /></Field>
            {IS_STATIC && (
              <div className="rounded-[10px] border border-accent/30 bg-accent/[.06] px-3 py-2.5 text-xs leading-relaxed text-mute">
                <p className="mb-1 flex items-center gap-1.5 font-semibold text-accent"><Icon name="info" size={13} />نسخه نمایشی روی GitHub Pages</p>
                نام کاربری <span className="tech text-ink">demo</span> و گذرواژه <span className="tech text-ink">demo1234</span> — داده‌ها فقط در همین مرورگر ذخیره می‌شوند.
              </div>
            )}
            {err && <p role="alert" className="rounded-[10px] border border-bad/30 bg-bad/5 px-3 py-2 text-sm text-bad">{err}</p>}
            <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy}>{mode === "login" ? "ورود" : "ساخت حساب"}</Button>
            <p className="text-center text-sm text-mute">
              {mode === "login" ? "حساب ندارید؟" : "حساب دارید؟"}{" "}
              <button type="button" className="font-semibold text-accent" onClick={() => { setMode(mode === "login" ? "register" : "login"); setErr(null); }}>{mode === "login" ? "ثبت‌نام" : "ورود"}</button>
            </p>
          </form>
        </div>
      </section>
    </main>
  );
}
export default function LoginPage() {
  return <Suspense><AuthForm /></Suspense>;
}
