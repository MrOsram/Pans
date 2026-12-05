"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useApp } from "@/components/app-provider";
import { AudioMixer } from "@/components/audio-mixer";
import { DisplayModeRows } from "@/components/display-mode";
import { Icon } from "@/components/icons";
import { Badge, Button, Card, Field, PageHeader, Slider, Switch, useToast } from "@/components/ui";
import { api, useApi } from "@/lib/client/api";
import { entryEnabled, setEntryEnabled } from "@/lib/client/entry";
import { IS_STATIC } from "@/lib/client/static-mode";
import { dateFa, fa } from "@/lib/client/format";
import type { UserPrefs } from "@/lib/shared/catalog";

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <div className="flex items-center justify-between gap-4 py-3"><div><p className="text-sm font-medium">{label}</p>{hint && <p className="hint">{hint}</p>}</div>{children}</div>;
}

export default function SettingsPage() {
  const { me, refresh, savePrefs } = useApp();
  const toast = useToast();
  const router = useRouter();
  const [name, setName] = useState(me.user.displayName);
  const [bio, setBio] = useState(me.profile.bio);
  const [pw, setPw] = useState({ current: "", next: "" });
  const [entry, setEntry] = useState(() => entryEnabled());
  const [prefs, setPrefs] = useState<UserPrefs>(me.prefs);
  const reports = useApi<{ items: any[] }>(me.user.role === "admin" ? "/admin/reports" : null);
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); await refresh(); toast(ok, "ok"); } catch (e) { toast((e as Error).message, "bad"); } };
  const setSrs = (p: Partial<UserPrefs["srs"]>) => setPrefs((x) => ({ ...x, srs: { ...x.srs, ...p } }));
  const setPomo = (p: Partial<UserPrefs["pomodoro"]>) => setPrefs((x) => ({ ...x, pomodoro: { ...x.pomodoro, ...p } }));
  const num = (v: string, min: number, max: number) => Math.max(min, Math.min(max, Number(v) || min));
  return (
    <>
      <PageHeader title="تنظیمات" />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="space-y-4"><h2 className="h-section">پروفایل</h2>
          <Field label="نام نمایشی"><input className="input" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="درباره من"><textarea className="input min-h-20" maxLength={200} value={bio} onChange={(e) => setBio(e.target.value)} /></Field>
          <p className="hint">نام کاربری: <span className="tech ltr inline-block">@{me.user.username}</span> · عضویت از {me.user.xp >= 0 && dateFa((me.user as any).createdAt ?? Date.now(), { year: "numeric", month: "long", day: "numeric" })}</p>
          <Button variant="primary" onClick={() => run(() => api("/profile", { method: "PATCH", body: { displayName: name, bio } }), "پروفایل ذخیره شد.")}>ذخیره</Button>
        </Card>
        <Card><h2 className="h-section mb-1">شروع و نمایش</h2>
          <div className="divide-y divide-line">
            <Row label="شروع از سالن سه‌بعدی" hint="اپ داخل سالن مطالعه گروهی باز می‌شود و با نشستن روی صندلی وارد برنامه می‌شوید.">
              <Switch label="شروع از سالن سه‌بعدی" checked={entry} onChange={(v) => { setEntry(v); setEntryEnabled(v); toast(v ? "از این پس با سالن سه‌بعدی شروع می‌شود." : "شروع مستقیم از داشبورد.", "ok"); }} />
            </Row>
          </div>
          <div className="mt-3 space-y-2">
            <DisplayModeRows />
            <Link href="/rooms" className="btn btn-sm w-full"><Icon name="door" size={14} />سالن مطالعه و اتاق‌ها</Link>
          </div>
        </Card>
        <Card><h2 className="h-section mb-1">حریم خصوصی</h2><div className="divide-y divide-line">
          <Row label="نمایش وضعیت آنلاین" hint="دوستان بتوانند آنلاین بودن شما را ببینند."><Switch label="نمایش آنلاین" checked={me.profile.showOnline} onChange={(v) => run(() => api("/profile", { method: "PATCH", body: { showOnline: v } }), "ذخیره شد.")} /></Row>
          <Row label="پذیرش درخواست دوستی"><Switch label="پذیرش درخواست دوستی" checked={me.profile.allowFriendRequests} onChange={(v) => run(() => api("/profile", { method: "PATCH", body: { allowFriendRequests: v } }), "ذخیره شد.")} /></Row>
          <Row label="پروفایل خصوصی" hint="در جست‌وجو فقط با نام کاربری دقیق پیدا می‌شوید."><Switch label="پروفایل خصوصی" checked={me.profile.isPrivate} onChange={(v) => run(() => api("/profile", { method: "PATCH", body: { isPrivate: v } }), "ذخیره شد.")} /></Row>
        </div><p className="hint mt-3">کاربران مسدودشده را در <Link className="text-accent" href="/friends">بخش دوستان</Link> مدیریت کنید.</p></Card>

        <Card className="space-y-4"><h2 className="h-section">پومودورو</h2>
          <div className="grid grid-cols-2 gap-3">
            <Field label="تمرکز (دقیقه)"><input className="input num" type="number" value={prefs.pomodoro.focus} onChange={(e) => setPomo({ focus: num(e.target.value, 1, 180) })} /></Field>
            <Field label="استراحت کوتاه"><input className="input num" type="number" value={prefs.pomodoro.short} onChange={(e) => setPomo({ short: num(e.target.value, 1, 60) })} /></Field>
            <Field label="استراحت بلند"><input className="input num" type="number" value={prefs.pomodoro.long} onChange={(e) => setPomo({ long: num(e.target.value, 1, 90) })} /></Field>
            <Field label="تعداد دور تا استراحت بلند"><input className="input num" type="number" value={prefs.pomodoro.cycles} onChange={(e) => setPomo({ cycles: num(e.target.value, 2, 8) })} /></Field>
          </div>
          <Button variant="primary" onClick={() => run(() => savePrefs({ pomodoro: prefs.pomodoro }), "ذخیره شد.")}>ذخیره</Button>
        </Card>
        <Card className="space-y-4"><h2 className="h-section">مرور فاصله‌دار</h2>
          <p className="hint">الگوریتم از نوع SM-2 است. فاصله‌های ابتدایی و ضرایب را می‌توانید تنظیم کنید.</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="فاصله اول (روز)"><input className="input num" type="number" step="0.5" value={prefs.srs.firstIntervals[0]} onChange={(e) => setSrs({ firstIntervals: [Number(e.target.value) || 1, prefs.srs.firstIntervals[1]] })} /></Field>
            <Field label="فاصله دوم (روز)"><input className="input num" type="number" step="0.5" value={prefs.srs.firstIntervals[1]} onChange={(e) => setSrs({ firstIntervals: [prefs.srs.firstIntervals[0], Number(e.target.value) || 3] })} /></Field>
            <Field label="ضریب آسانی اولیه"><input className="input num" type="number" step="0.1" value={prefs.srs.startEase} onChange={(e) => setSrs({ startEase: num(e.target.value, 1.3, 3.5) })} /></Field>
            <Field label="پاداش «آسان»"><input className="input num" type="number" step="0.05" value={prefs.srs.easyBonus} onChange={(e) => setSrs({ easyBonus: num(e.target.value, 1.1, 2) })} /></Field>
            <Field label="ضریب «سخت»"><input className="input num" type="number" step="0.05" value={prefs.srs.hardFactor} onChange={(e) => setSrs({ hardFactor: num(e.target.value, 1, 1.5) })} /></Field>
            <Field label="حداکثر فاصله (روز)"><input className="input num" type="number" value={prefs.srs.maxIntervalDays} onChange={(e) => setSrs({ maxIntervalDays: num(e.target.value, 7, 1000) })} /></Field>
          </div>
          <Button variant="primary" onClick={() => run(() => savePrefs({ srs: prefs.srs }), "ذخیره شد.")}>ذخیره</Button>
        </Card>

        <Card><h2 className="h-section mb-1">محیط سه‌بعدی</h2><p className="hint mb-2">زمان روز، شدت نور و افکت‌ها را هم‌چنین داخل اتاق (پنل «نما») تنظیم کنید.</p><div className="divide-y divide-line">
          <Row label="کیفیت گرافیک"><select className="input !w-40" value={prefs.quality} onChange={(e) => { const q = e.target.value as UserPrefs["quality"]; setPrefs({ ...prefs, quality: q }); void run(() => savePrefs({ quality: q }), "ذخیره شد."); }}><option value="auto">خودکار</option><option value="low">کم</option><option value="medium">متوسط</option><option value="high">بالا</option></select></Row>
          <Row label="شدت افکت‌ها"><div className="w-40"><Slider label="شدت افکت" value={prefs.effects} onChange={(v) => setPrefs({ ...prefs, effects: v })} /></div></Row>
          <Row label="حساسیت دوربین"><div className="w-40"><Slider label="حساسیت دوربین" min={0.4} max={2} step={0.05} value={prefs.cameraSensitivity} onChange={(v) => setPrefs({ ...prefs, cameraSensitivity: v })} /></div></Row>
          <Row label="انیمیشن محیط"><Switch label="انیمیشن محیط" checked={prefs.ambientAnimation} onChange={(v) => setPrefs({ ...prefs, ambientAnimation: v })} /></Row>
        </div><Button className="mt-3" variant="primary" onClick={() => run(() => savePrefs({ effects: prefs.effects, cameraSensitivity: prefs.cameraSensitivity, ambientAnimation: prefs.ambientAnimation }), "ذخیره شد.")}>ذخیره</Button></Card>
        <Card><h2 className="h-section mb-3">صدا</h2><div className="flex justify-center"><AudioMixer /></div></Card>

        <Card className="space-y-4"><h2 className="h-section">تغییر گذرواژه</h2>
          <Field label="گذرواژه فعلی"><input className="input ltr text-left" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
          <Field label="گذرواژه جدید" hint="حداقل ۸ نویسه. پس از تغییر، نشست‌های دیگر بسته می‌شوند."><input className="input ltr text-left" type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></Field>
          <Button onClick={() => run(async () => { await api("/auth/password", { body: pw }); setPw({ current: "", next: "" }); }, "گذرواژه تغییر کرد.")}>تغییر گذرواژه</Button>
        </Card>
        <Card className="space-y-3"><h2 className="h-section">حساب</h2><p className="text-sm text-mute">سطح <span className="num">{fa(me.user.level)}</span> · <span className="num">{fa(me.user.xp)}</span> امتیاز · <span className="num">{fa(me.user.coins)}</span> سکه</p>
          <Button variant="danger" icon="logout" onClick={async () => { await api("/auth/logout", { body: {} }); router.replace("/login"); }}>خروج از حساب</Button></Card>

        {IS_STATIC && (
          <Card className="space-y-3"><h2 className="h-section">نسخه نمایشی (GitHub Pages)</h2>
            <p className="hint">این سایت به‌صورت ایستا روی GitHub Pages اجرا می‌شود؛ داده‌ها فقط در همین مرورگر (localStorage) ذخیره می‌شوند و بین دستگاه‌ها هم‌گام نمی‌شوند. نسخه اصلی، داده‌ها را در PostgreSQL نگه می‌دارد.</p>
            <Button variant="danger" icon="reset" onClick={async () => { const m = await import("@/lib/client/demo/store"); m.reset(); location.reload(); }}>بازنشانی داده‌های نمایشی</Button>
          </Card>
        )}

        {me.user.role === "admin" && (
          <Card className="lg:col-span-2"><h2 className="h-section mb-3">گزارش‌های کاربران <Badge tone="accent">مدیر</Badge></h2>
            {!reports.data?.items.length ? <p className="text-sm text-mute">گزارشی ثبت نشده است.</p> : (
              <ul className="divide-y divide-line">{reports.data.items.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="text-sm"><span className="tech">@{r.reporter}</span> ← <span className="tech">@{r.target}</span></p><p className="text-sm text-mute">{r.reason}</p>{r.resolution && <p className="text-xs text-ok">نتیجه: {r.resolution}</p>}</div>
                  {r.status === "open" ? <Button size="sm" onClick={async () => { const res = prompt("توضیح رسیدگی:"); if (res) { await api(`/admin/reports/${r.id}/resolve`, { body: { resolution: res } }); void reports.reload(); } }}>رسیدگی شد</Button> : <Badge tone="ok">بسته شد</Badge>}</li>
              ))}</ul>
            )}
          </Card>
        )}
      </div>
    </>
  );
}
