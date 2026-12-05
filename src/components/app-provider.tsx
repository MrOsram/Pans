"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { api } from "@/lib/client/api";
import { AudioEngine } from "@/lib/client/audio";
import { DEFAULT_AVATAR, DEFAULT_PREFS, type AudioMix, type AvatarConfig, type UserPrefs } from "@/lib/shared/catalog";
import { Spinner, ToastProvider } from "./ui";

export interface Me {
  user: { id: string; username: string; displayName: string; role: string; xp: number; coins: number; streak: number; bestStreak: number; level: number; levelStartXp: number; nextLevelXp: number };
  profile: { bio: string; isPrivate: boolean; showOnline: boolean; allowFriendRequests: boolean };
  avatar: AvatarConfig;
  prefs: UserPrefs;
  unread: number;
  dueCards: number;
}
interface AppCtx {
  me: Me;
  refresh: () => Promise<void>;
  savePrefs: (patch: Partial<UserPrefs>) => Promise<void>;
  setAvatar: (a: AvatarConfig) => void;
  connected: boolean;
  audio: { mix: AudioMix; armed: boolean; setMix: (p: Partial<AudioMix>) => void; arm: () => Promise<void>; stopAll: () => void; suspend: () => void; resume: () => void };
}
const Ctx = createContext<AppCtx | null>(null);
export const useApp = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("useApp outside provider");
  return c;
};

export function AppProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<Me | null>(null);
  const [connected, setConnected] = useState(true);
  const [mix, setMixState] = useState<AudioMix>(DEFAULT_PREFS.lastMix);
  const [armed, setArmed] = useState(false);
  const engine = useRef<AudioEngine | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loaded = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const d = await api<Me>("/me");
      setMe(d);
      if (!loaded.current) { loaded.current = true; setMixState(d.prefs.lastMix); }
    } catch {
      /* 401 handled by event */
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const un = () => router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    window.addEventListener("lm:unauth", un);
    return () => window.removeEventListener("lm:unauth", un);
  }, [router, pathname]);

  // presence heartbeat + connection indicator + periodic stat refresh
  useEffect(() => {
    if (!me) return;
    const beat = async () => {
      try { await api("/presence", { method: "POST", body: {} }); setConnected(true); } catch { setConnected(navigator.onLine ? false : false); }
    };
    void beat();
    const t = setInterval(() => { if (document.visibilityState === "visible") { void beat(); void refresh(); } }, 30_000);
    const on = () => void beat();
    window.addEventListener("online", on);
    window.addEventListener("offline", () => setConnected(false));
    return () => { clearInterval(t); window.removeEventListener("online", on); };
  }, [!!me, refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  const savePrefs = useCallback(async (patch: Partial<UserPrefs>) => {
    const r = await api<{ prefs: UserPrefs }>("/preferences", { method: "PUT", body: patch });
    setMe((m) => (m ? { ...m, prefs: r.prefs } : m));
  }, []);

  const getEngine = () => (engine.current ??= new AudioEngine());
  const arm = useCallback(async () => { await getEngine().arm(); setArmed(true); getEngine().apply(mixRef.current); }, []);
  const mixRef = useRef(mix);
  mixRef.current = mix;
  const setMix = useCallback((p: Partial<AudioMix>) => {
    setMixState((cur) => {
      const next = { ...cur, ...p };
      mixRef.current = next;
      const e = getEngine();
      // user gesture is the caller (button / slider) → allowed to start audio
      void e.arm().then(() => { setArmed(true); e.apply(next); });
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => { void api("/preferences", { method: "PUT", body: { lastMix: next } }).catch(() => {}); }, 800);
      return next;
    });
  }, []);
  const stopAll = useCallback(() => { getEngine().silence(); setMixState((m) => ({ ...m, ambience: "none", music: "none" })); }, []);
  const suspend = useCallback(() => void engine.current?.suspend(), []);
  const resume = useCallback(() => void engine.current?.resume(), []);
  useEffect(() => () => { engine.current?.silence(); void engine.current?.suspend(); }, []);

  const value = useMemo<AppCtx | null>(() => (me ? {
    me, refresh, savePrefs, connected,
    setAvatar: (a) => setMe((m) => (m ? { ...m, avatar: a } : m)),
    audio: { mix, armed, setMix, arm, stopAll, suspend, resume },
  } : null), [me, refresh, savePrefs, connected, mix, armed, setMix, arm, stopAll, suspend, resume]);

  return (
    <ToastProvider>
      {value ? <Ctx.Provider value={value}>{children}</Ctx.Provider> : (
        <div className="grid min-h-dvh place-items-center text-mute"><div className="flex flex-col items-center gap-3"><Spinner size={28} /><span className="tech text-sm">LaLaMoz</span></div></div>
      )}
    </ToastProvider>
  );
}
export { DEFAULT_AVATAR };
