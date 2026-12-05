const faNum = new Intl.NumberFormat("fa-IR");
export const fa = (n: number | string) => (typeof n === "number" ? faNum.format(Math.round(n * 100) / 100) : String(n).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d]));

export function clock(totalSeconds: number) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function minutesLabel(totalMinutes: number) {
  const m = Math.round(totalMinutes);
  if (m < 60) return `${fa(m)} دقیقه`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${fa(h)} ساعت و ${fa(r)} دقیقه` : `${fa(h)} ساعت`;
}
export const secondsLabel = (s: number) => (s < 60 ? `${fa(Math.floor(s))} ثانیه` : minutesLabel(s / 60));

/** Compact duration for tight UI: "2h 14m" / "45m". */
export function compactDuration(seconds: number): string {
  const m = Math.round(Math.max(0, seconds) / 60);
  return m >= 60 ? `${fa(Math.floor(m / 60))}h ${fa(m % 60)}m` : `${fa(m)}m`;
}

export function dateFa(d: string | number | Date, opts: Intl.DateTimeFormatOptions = { month: "long", day: "numeric" }) {
  return new Intl.DateTimeFormat("fa-IR-u-ca-persian", opts).format(new Date(d));
}
export const timeFa = (d: string | number | Date) => new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit" }).format(new Date(d));

export function relative(d: string | number | Date) {
  const diff = (Date.now() - new Date(d).getTime()) / 1000;
  if (diff < 60) return "همین الان";
  if (diff < 3600) return `${fa(Math.floor(diff / 60))} دقیقه پیش`;
  if (diff < 86400) return `${fa(Math.floor(diff / 3600))} ساعت پیش`;
  return `${fa(Math.floor(diff / 86400))} روز پیش`;
}
