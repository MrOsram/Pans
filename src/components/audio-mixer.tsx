"use client";
import { useState } from "react";
import { api, useApi } from "@/lib/client/api";
import { AMBIENCES, type AudioMix } from "@/lib/shared/catalog";
import { useApp } from "./app-provider";
import { Icon } from "./icons";
import { Button, Slider, useToast } from "./ui";

interface Preset { id: string; name: string; mix: AudioMix }

export function AudioMixer() {
  const { audio } = useApp();
  const toast = useToast();
  const { data, reload } = useApi<{ presets: Preset[] }>("/audio-presets");
  const [name, setName] = useState("");
  const { mix, setMix } = audio;

  const save = async () => {
    if (!name.trim()) return toast("برای پریست یک نام بنویسید.", "bad");
    try { await api("/audio-presets", { body: { name, mix } }); setName(""); await reload(); toast("پریست ذخیره شد.", "ok"); }
    catch (e) { toast((e as Error).message, "bad"); }
  };
  const del = async (id: string) => { await api(`/audio-presets/${id}`, { method: "DELETE" }); await reload(); };

  return (
    <div className="w-[min(22rem,calc(100vw-2rem))] space-y-4 p-3 text-sm" dir="rtl">
      {!audio.armed && (
        <p className="rounded-md bg-accent/10 p-2.5 text-xs text-accent">صدا تا زمانی که شما انتخاب نکنید پخش نمی‌شود (محدودیت مرورگر). یک صدا را انتخاب کنید.</p>
      )}
      <div>
        <p className="label">صدای محیط</p>
        <div className="grid grid-cols-3 gap-1.5">
          {AMBIENCES.map((a) => (
            <button key={a.key} type="button" aria-pressed={mix.ambience === a.key} onClick={() => setMix({ ambience: a.key })}
              className={`min-h-9 rounded-md border px-1.5 text-xs transition-colors ${mix.ambience === a.key ? "border-accent bg-accent/10 text-accent" : "border-line-strong text-mute hover:text-ink"}`}>
              {a.name}
            </button>
          ))}
        </div>
        <div className="mt-2 flex items-center gap-2"><Icon name="volume" size={16} className="text-dim" /><Slider label="بلندی صدای محیط" value={mix.ambienceVolume} onChange={(v) => setMix({ ambienceVolume: v })} /></div>
      </div>
      <div>
        <p className="label">موسیقی</p>
        <div className="grid grid-cols-2 gap-1.5">
          {[{ k: "instrumental", n: "ملودی بی‌کلام" }, { k: "none", n: "بدون موسیقی" }].map((m) => (
            <button key={m.k} type="button" aria-pressed={mix.music === m.k} onClick={() => setMix({ music: m.k })}
              className={`min-h-9 rounded-md border text-xs ${mix.music === m.k ? "border-growth bg-growth/10 text-growth" : "border-line-strong text-mute hover:text-ink"}`}>{m.n}</button>
          ))}
        </div>
        <div className="mt-2 flex items-center gap-2"><Icon name="music" size={16} className="text-dim" /><Slider label="بلندی موسیقی" value={mix.musicVolume} onChange={(v) => setMix({ musicVolume: v })} /></div>
      </div>
      <div className="border-t border-line pt-3">
        <p className="label">پریست‌های من</p>
        {data?.presets.length ? (
          <ul className="mb-2 space-y-1">
            {data.presets.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2">
                <button type="button" className="flex-1 truncate rounded-md px-2 py-1.5 text-start hover:bg-white/5" onClick={() => setMix(p.mix)}>{p.name}</button>
                <Button variant="ghost" size="sm" icon="trash" aria-label={`حذف ${p.name}`} onClick={() => del(p.id)} />
              </li>
            ))}
          </ul>
        ) : <p className="hint mb-2">هنوز پریستی ذخیره نکرده‌اید.</p>}
        <div className="flex gap-2">
          <input className="input !min-h-9 !text-sm" placeholder="نام پریست" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} aria-label="نام پریست" />
          <Button size="sm" onClick={save}>ذخیره</Button>
        </div>
      </div>
    </div>
  );
}
