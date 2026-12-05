"use client";
import { useState } from "react";
import { useApp } from "@/components/app-provider";
import { Icon } from "@/components/icons";
import { Badge, Button, Card, ErrorState, PageHeader, Skeleton, Tabs, useToast } from "@/components/ui";
import { api, useApi } from "@/lib/client/api";
import { dateFa, fa } from "@/lib/client/format";
import type { Slot } from "@/lib/shared/catalog";
import { ENV_IDS, ENV_META } from "@/lib/shared/world";

const SLOTS: { key: Slot; label: string }[] = [{ key: "hair", label: "مو" }, { key: "top", label: "لباس بالاتنه" }, { key: "bottom", label: "لباس پایین‌تنه" }, { key: "accessory", label: "اکسسوری" }];

export default function InventoryPage() {
  const { me, refresh } = useApp();
  const toast = useToast();
  const shop = useApi<{ items: { key: string; slot: Slot; name: string; price: number; unlockLevel: number; owned: boolean; locked: boolean }[] }>("/shop");
  const tx = useApi<{ items: { id: string; kind: string; coins: number; xp: number; note: string; createdAt: string }[] }>("/transactions");
  const [tab, setTab] = useState<"shop" | "unlocks" | "history">("shop");
  const buy = async (key: string) => {
    try { await api("/shop/buy", { body: { key } }); toast("خرید انجام شد.", "ok"); await Promise.all([shop.reload(), tx.reload(), refresh()]); }
    catch (e) { toast((e as Error).message, "bad"); }
  };
  if (shop.error) return <ErrorState message={shop.error} retry={shop.reload} />;
  const kinds: Record<string, string> = { focus: "جلسه تمرکز", review: "مرور", goal: "هدف", achievement: "دستاورد", purchase: "خرید" };
  return (
    <>
      <PageHeader title="فروشگاه و موجودی" sub="سکه‌ها فقط از فعالیت معتبر به دست می‌آیند و موجودی سمت سرور مدیریت می‌شود." actions={<Badge tone="reward"><Icon name="coin" size={14} /><span className="num">{fa(me.user.coins)}</span> سکه</Badge>} />
      <Tabs tabs={[{ key: "shop", label: "آیتم‌های آواتار" }, { key: "unlocks", label: "محیط‌ها" }, { key: "history", label: "تراکنش‌ها" }]} value={tab} onChange={setTab} />
      {tab === "shop" && (shop.loading ? <Skeleton className="h-64" /> : SLOTS.map((s) => (
        <section key={s.key} className="mb-6"><h2 className="h-section mb-3">{s.label}</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {shop.data?.items.filter((i) => i.slot === s.key).map((i) => (
              <Card key={i.key} className={`flex flex-col gap-3 !p-4 ${i.owned ? "!border-ok/30" : ""}`}>
                <p className="font-medium">{i.name}</p>
                {i.owned ? <Badge tone="ok"><Icon name="check" size={13} />در اختیار شما</Badge>
                  : i.locked ? <Badge tone="reward"><Icon name="lock" size={13} />سطح {fa(i.unlockLevel)}</Badge>
                  : <Button size="sm" variant="reward" disabled={me.user.coins < i.price} onClick={() => buy(i.key)}><Icon name="coin" size={14} /><span className="num">{fa(i.price)}</span></Button>}
              </Card>
            ))}
          </div></section>
      )))}
      {tab === "unlocks" && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {ENV_IDS.map((id) => { const m = ENV_META[id]; const ok = me.user.level >= m.unlockLevel; return (
            <Card key={id} className={`flex items-center justify-between ${ok ? "" : "opacity-70"}`}><div><p className="font-semibold" style={{ color: m.accent }}>{m.name}</p><p className="text-xs text-mute">ظرفیت {fa(m.capacity)} نفر</p></div>{ok ? <Badge tone="ok">باز شده</Badge> : <Badge tone="reward"><Icon name="lock" size={13} />سطح {fa(m.unlockLevel)}</Badge>}</Card>
          ); })}
        </div>
      )}
      {tab === "history" && (
        <Card>{tx.loading ? <Skeleton className="h-32" /> : !tx.data?.items.length ? <p className="text-sm text-mute">تراکنشی ثبت نشده است.</p> : (
          <ul className="divide-y divide-line">{tx.data.items.map((t) => (
            <li key={t.id} className="flex items-center justify-between py-2.5 text-sm"><div><p>{kinds[t.kind] ?? t.kind}{t.note ? ` — ${t.note}` : ""}</p><p className="text-xs text-dim">{dateFa(t.createdAt, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</p></div>
              <div className="num flex gap-3">{t.xp !== 0 && <span className="text-growth">{t.xp > 0 ? "+" : ""}{fa(t.xp)} XP</span>}{t.coins !== 0 && <span className={t.coins > 0 ? "text-reward" : "text-bad"}>{t.coins > 0 ? "+" : ""}{fa(t.coins)}</span>}</div></li>
          ))}</ul>
        )}</Card>
      )}
    </>
  );
}
