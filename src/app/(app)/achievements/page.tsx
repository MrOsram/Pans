"use client";
import { useApp } from "@/components/app-provider";
import { Icon } from "@/components/icons";
import { Badge, Card, ErrorState, PageHeader, Progress, Skeleton } from "@/components/ui";
import { useApi } from "@/lib/client/api";
import { dateFa, fa } from "@/lib/client/format";

export default function AchievementsPage() {
  const { me } = useApp();
  const { data, error, loading, reload } = useApi<{ items: { key: string; title: string; desc: string; coins: number; xp: number; unlockedAt: string | null }[] }>("/achievements");
  if (error) return <ErrorState message={error} retry={reload} />;
  const done = data?.items.filter((a) => a.unlockedAt).length ?? 0;
  return (
    <>
      <PageHeader title="دستاوردها" sub="دستاوردها فقط از فعالیت واقعی (تمرکز، مرور، هدف و ارتباط اجتماعی) باز می‌شوند و هرکدام یک بار پاداش می‌دهند." />
      <Card className="mb-5 flex flex-wrap items-center gap-6">
        <div><p className="eyebrow">سطح</p><p className="num text-3xl font-semibold text-growth">{fa(me.user.level)}</p></div>
        <div><p className="eyebrow">بیشترین رشته پیوسته</p><p className="num text-3xl font-semibold text-reward">{fa(me.user.bestStreak)} <span className="text-base text-mute">روز</span></p></div>
        <div className="min-w-48 flex-1"><div className="mb-1 flex justify-between text-xs text-mute"><span>دستاوردهای بازشده</span><span className="num">{fa(done)} / {fa(data?.items.length ?? 0)}</span></div><Progress value={done / Math.max(1, data?.items.length ?? 1)} tone="reward" label="دستاوردها" /></div>
      </Card>
      {loading ? <Skeleton className="h-64" /> : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data?.items.map((a) => (
            <Card key={a.key} className={a.unlockedAt ? "!border-reward/30" : "opacity-70"}>
              <div className="flex items-start gap-3">
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${a.unlockedAt ? "bg-reward/15 text-reward" : "bg-raised text-dim"}`}><Icon name={a.unlockedAt ? "trophy" : "lock"} size={18} /></span>
                <div className="min-w-0"><p className="font-semibold">{a.title}</p><p className="text-sm text-mute">{a.desc}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5"><Badge tone="reward">+{fa(a.coins)} سکه</Badge>{a.xp > 0 && <Badge tone="growth">+{fa(a.xp)} امتیاز</Badge>}{a.unlockedAt && <Badge tone="ok">{dateFa(a.unlockedAt)}</Badge>}</div></div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
