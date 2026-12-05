"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/client/api";
import { IS_STATIC } from "@/lib/client/static-mode";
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
    <main className="grid min-h-dvh lg:grid-cols-2">
      <section className="relative hidden flex-col justify-between border-l border-line bg-card p-12 lg:flex">
        <span className="tech text-2xl font-bold">La<span className="text-accent">La</span>Moz</span>
        <div className="max-w-md">
          <h1 className="text-3xl font-bold leading-snug">مطالعه، در فضایی که ذهن را آرام می‌کند.</h1>
          <p className="mt-4 text-mute">تایمر تمرکز با زمان معتبر سرور، مرور فاصله‌دار، و اتاق‌های سه‌بعدی چندنفره برای مطالعه همراه دوستان.</p>
          <ul className="mt-8 space-y-3 text-sm text-mute">
            <li className="flex gap-3"><span className="mt-2 h-1.5 w-1.5 rounded-full bg-accent" />شش محیط سه‌بعدی با نورپردازی و صدای محیطی</li>
            <li className="flex gap-3"><span className="mt-2 h-1.5 w-1.5 rounded-full bg-growth" />پاداش فقط برای زمان تمرکز واقعیِ اندازه‌گیری‌شده</li>
            <li className="flex gap-3"><span className="mt-2 h-1.5 w-1.5 rounded-full bg-reward" />حضور هم‌زمان با دوستان، نشستن واقعی روی صندلی‌ها</li>
          </ul>
        </div>
        <p className="text-xs text-dim">LaLaMoz</p>
      </section>
      <section className="flex items-center justify-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm space-y-4" noValidate>
          <span className="tech block text-xl font-bold lg:hidden">La<span className="text-accent">La</span>Moz</span>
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
            <p className="rounded-md border border-accent/30 bg-accent/5 px-3 py-2 text-xs text-accent">
              نسخه نمایشی روی GitHub Pages: نام کاربری <span className="tech">demo</span> و گذرواژه <span className="tech">demo1234</span> — داده‌ها فقط در همین مرورگر ذخیره می‌شوند.
            </p>
          )}
          {err && <p role="alert" className="rounded-md border border-bad/30 bg-bad/5 px-3 py-2 text-sm text-bad">{err}</p>}
          <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy}>{mode === "login" ? "ورود" : "ساخت حساب"}</Button>
          <p className="text-center text-sm text-mute">
            {mode === "login" ? "حساب ندارید؟" : "حساب دارید؟"}{" "}
            <button type="button" className="font-semibold text-accent" onClick={() => { setMode(mode === "login" ? "register" : "login"); setErr(null); }}>{mode === "login" ? "ثبت‌نام" : "ورود"}</button>
          </p>
        </form>
      </section>
    </main>
  );
}
export default function LoginPage() {
  return <Suspense><AuthForm /></Suspense>;
}
