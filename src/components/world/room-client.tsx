"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/components/app-provider";
import { AudioMixer } from "@/components/audio-mixer";
import { Icon } from "@/components/icons";
import { Button, Dropdown, ErrorState, MenuItem, Modal, Slider, Spinner, Switch, useToast, Field } from "@/components/ui";
import { api, ApiError, exitRoom, openRoomStream, type RoomStreamLike } from "@/lib/client/api";
import { markEntered } from "@/lib/client/entry";
import { clock, fa, timeFa } from "@/lib/client/format";
import { DEFAULT_AVATAR, type AvatarConfig, type UserPrefs } from "@/lib/shared/catalog";
import { ENV_META, getLayout, isEnvId, type EnvId } from "@/lib/shared/world";
import type { Pose } from "./avatar3d";
import { RoomCanvas, type Anim, type RP, type WorldRef } from "./scene";

interface PublicPlayer { userId: string; name: string; avatar: AvatarConfig; role: string; x: number; z: number; ry: number; anim: Anim; seatId: string | null; online: boolean }
interface Timer { status: "idle" | "running" | "paused"; durationSec: number; startedAtMs: number; elapsedBeforeMs: number }
interface Msg { id: string; userId: string; name: string; body: string; at: number }
type Tab = "chat" | "people" | "timer" | "audio" | "view";
const ANIMS: Anim[] = ["idle", "walk", "run", "sit"];

function Joystick({ w }: { w: WorldRef }) {
  const base = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const id = useRef<number | null>(null);
  const upd = (e: React.PointerEvent) => {
    const r = base.current!.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const max = r.width / 2 - 8, len = Math.hypot(dx, dy);
    if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
    setKnob({ x: dx, y: dy });
    w.input.x = dx / max; w.input.y = -dy / max;
  };
  const end = () => { id.current = null; setKnob({ x: 0, y: 0 }); w.input.x = 0; w.input.y = 0; };
  return (
    <div ref={base} role="application" aria-label="جوی‌استیک حرکت" className="touch-none-all relative h-32 w-32 rounded-full border border-white/20 bg-black/35 backdrop-blur-sm"
      onPointerDown={(e) => { e.stopPropagation(); id.current = e.pointerId; (e.target as Element).setPointerCapture(e.pointerId); upd(e); }}
      onPointerMove={(e) => { if (id.current === e.pointerId) upd(e); }} onPointerUp={end} onPointerCancel={end}>
      <div className="absolute left-1/2 top-1/2 h-14 w-14 rounded-full bg-white/30 ring-1 ring-white/40" style={{ transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))` }} />
    </div>
  );
}

export default function RoomClient({ roomId, intro = false }: { roomId: string; intro?: boolean }) {
  const { me, savePrefs, audio } = useApp();
  const router = useRouter();
  const toast = useToast();
  const [phase, setPhase] = useState<"joining" | "ready" | "error">("joining");
  const [error, setError] = useState("");
  const [conn, setConn] = useState<"ok" | "reconnecting" | "closed">("reconnecting");
  const [info, setInfo] = useState<{ name: string; code?: string; visibility: string; ownerId: string } | null>(null);
  const [envId, setEnvId] = useState<EnvId>("sanctuary");
  const [role, setRole] = useState("member");
  const [playerIds, setPlayerIds] = useState<string[]>([]);
  const [, setVersion] = useState(0);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [unread, setUnread] = useState(0);
  const [timer, setTimer] = useState<Timer>({ status: "idle", durationSec: 1500, startedAtMs: 0, elapsedBeforeMs: 0 });
  const offset = useRef(0);
  const [now, setNow] = useState(Date.now());
  const [near, setNear] = useState<string | null>(null);
  const [seated, setSeated] = useState(false);
  // true only when *this visit* sat down — a returning, already-seated visitor stays in the hall
  const [satHere, setSatHere] = useState(false);
  const [panel, setPanel] = useState<Tab | null>(null);
  const [visible, setVisible] = useState(true);
  const [coarse, setCoarse] = useState(false);
  const [tier, setTier] = useState("high");
  const [run, setRun] = useState(false);
  const [report, setReport] = useState<{ id: string; name: string } | null>(null);
  const [reason, setReason] = useState("");
  const [chatText, setChatText] = useState("");
  const chatEnd = useRef<HTMLDivElement>(null);
  const chatInput = useRef<HTMLInputElement>(null);
  const world = useRef<WorldRef | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const panelRef = useRef<Tab | null>(null);
  panelRef.current = panel;

  const p0 = me.prefs;
  const [view, setView] = useState({ quality: p0.quality, timeOfDay: p0.timeOfDay, light: p0.lightIntensity, effects: p0.effects, animate: p0.ambientAnimation, sens: p0.cameraSensitivity, invertY: p0.invertY });
  const saveT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setViewP = (patch: Partial<typeof view>) => {
    setView((v) => {
      const n = { ...v, ...patch };
      if (world.current) { world.current.sens = n.sens; world.current.invertY = n.invertY; }
      if (saveT.current) clearTimeout(saveT.current);
      saveT.current = setTimeout(() => void savePrefs({ quality: n.quality, timeOfDay: n.timeOfDay, lightIntensity: n.light, effects: n.effects, ambientAnimation: n.animate, cameraSensitivity: n.sens, invertY: n.invertY } as Partial<UserPrefs>).catch(() => {}), 1000);
      return n;
    });
  };

  const post = useCallback((path: string, body: unknown = {}) => api<any>(`/rooms/${roomId}${path}`, { body }), [roomId]);

  /* ── join + realtime stream ── */
  useEffect(() => {
    setCoarse(window.matchMedia("(pointer: coarse)").matches);
    const vis = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", vis);
    let es: RoomStreamLike | null = null;
    let dead = false;
    const mkRP = (p: PublicPlayer): RP => ({ ...p, dx: p.x, dz: p.z, dry: p.ry, pose: { current: { anim: "idle", wave: 0 } as Pose } });

    (async () => {
      try {
        await api(`/rooms/${roomId}/join`, { body: {} });
      } catch (e) { if (!dead) { setError((e as Error).message); setPhase("error"); } return; }
      if (dead) return;
      es = await openRoomStream(roomId);
      if (dead) { es.close(); return; }
      es.onopen = () => setConn("ok");
      es.onerror = () => { setConn(es?.readyState === 2 ? "closed" : "reconnecting"); };
      const on = <T,>(name: string, fn: (d: T) => void) => es!.addEventListener(name, (e) => fn(JSON.parse(e.data)));
      const bump = () => setVersion((v) => v + 1);

      on<any>("init", (d) => {
        if (!isEnvId(d.env)) return;
        const layout = getLayout(d.env);
        const mine: PublicPlayer = d.players.find((p: PublicPlayer) => p.userId === d.you);
        const players = new Map<string, RP>();
        for (const p of d.players as PublicPlayer[]) players.set(p.userId, mkRP(p));
        const prev = world.current;
        const w: WorldRef = prev ?? {
          me: d.you, layout, players, seats: {}, input: { x: 0, y: 0, run: false },
          cam: { yaw: mine.ry + Math.PI, pitch: 0.34, dist: 5.4 },
          local: { x: mine.x, z: mine.z, ry: mine.ry, anim: "idle", state: "free", seatId: null, tx: 0, tz: 0, tryaw: 0 },
          blocked: new Set(), pose: { current: { anim: "idle", wave: 0 } }, sens: view.sens, invertY: view.invertY, nearSeat: null,
          onNearSeat: (id) => setNear(id), sendMove: () => {},
        };
        w.players = players; w.seats = d.seats; w.blocked = new Set(d.blocked);
        w.sendMove = (x, z, ry, anim) => { void post("/move", { x: +x.toFixed(2), z: +z.toFixed(2), ry: +ry.toFixed(2), anim }).catch(() => {}); };
        players.delete(d.you); // local player is rendered separately
        if (mine.seatId) {
          const s = layout.seats.find((q) => q.id === mine.seatId);
          if (s) { w.local.state = "sitting"; w.local.seatId = s.id; w.local.tx = s.x; w.local.tz = s.z; w.local.tryaw = s.ry; }
        } else if (prev) { /* reconnect: keep local position */ } else { w.local.x = mine.x; w.local.z = mine.z; }
        world.current = w;
        offset.current = d.serverNow - Date.now();
        setSeated(!!mine.seatId);
        setEnvId(d.env); setInfo({ ...d.room }); setRole(d.role); setTimer(d.timer); setMsgs(d.messages);
        setPlayerIds([...players.keys()]);
        setPhase("ready");
      });
      on<PublicPlayer>("join", (p) => { const w = world.current; if (!w || p.userId === w.me) return; const ex = w.players.get(p.userId); if (ex) { ex.online = true; ex.avatar = p.avatar; } else { w.players.set(p.userId, mkRP(p)); } setPlayerIds([...w.players.keys()]); if (!ex) toast(`${p.name} وارد اتاق شد`); });
      on<{ userId: string }>("leave", ({ userId }) => { const w = world.current; if (!w) return; w.players.delete(userId); for (const [k, v] of Object.entries(w.seats)) if (v === userId) delete w.seats[k]; setPlayerIds([...w.players.keys()]); });
      on<{ userId: string; online: boolean }>("presence", (d) => { const rp = world.current?.players.get(d.userId); if (rp) { rp.online = d.online; bump(); } });
      on<{ t: number; list: [string, number, number, number, number][] }>("pos", ({ list }) => {
        const w = world.current; if (!w) return;
        for (const [id, x, z, ry, a] of list) { if (id === w.me) continue; const rp = w.players.get(id); if (rp && !rp.seatId) { rp.x = x; rp.z = z; rp.ry = ry; rp.anim = ANIMS[a] ?? "idle"; } }
      });
      on<{ userId: string; seatId: string | null; x: number; z: number; ry: number }>("seat", (d) => {
        const w = world.current; if (!w) return;
        for (const [k, v] of Object.entries(w.seats)) if (v === d.userId) delete w.seats[k];
        if (d.seatId) w.seats[d.seatId] = d.userId;
        if (d.userId === w.me) {
          if (d.seatId) { const s = w.layout.seats.find((q) => q.id === d.seatId); if (s && w.local.state !== "sitting") { w.local.state = "sitting"; w.local.seatId = s.id; w.local.tx = s.x; w.local.tz = s.z; w.local.tryaw = s.ry; } setSeated(true); }
          else { w.local.state = "standing"; w.local.seatId = null; w.local.tx = d.x; w.local.tz = d.z; setSeated(false); }
        } else {
          const rp = w.players.get(d.userId);
          if (rp) { rp.seatId = d.seatId; rp.x = d.x; rp.z = d.z; rp.ry = d.ry; }
        }
        bump();
      });
      on<{ userId: string }>("emote", ({ userId }) => { const w = world.current; if (!w) return; if (userId === w.me) w.pose.current.wave = 2.4; else { const rp = w.players.get(userId); if (rp) rp.pose.current.wave = 2.4; } });
      on<Msg>("chat", (m) => { setMsgs((l) => [...l.slice(-120), m]); if (panelRef.current !== "chat") setUnread((u) => u + 1); });
      on<{ timer: Timer; serverNow: number }>("timer", (d) => { offset.current = d.serverNow - Date.now(); setTimer(d.timer); });
      on<{ x: number; z: number }>("correct", (d) => { const w = world.current; if (w && w.local.state === "free") { w.local.x = d.x; w.local.z = d.z; } });
      on<{ blocked: string[] }>("blocked", (d) => { if (world.current) world.current.blocked = new Set(d.blocked); bump(); });
      on<{ userId: string; avatar: AvatarConfig }>("avatar", (d) => { const rp = world.current?.players.get(d.userId); if (rp) { rp.avatar = d.avatar; bump(); } });
      on<{ userId: string; role: string }>("role", (d) => { const w = world.current; if (!w) return; if (d.userId === w.me) setRole(d.role); const rp = w.players.get(d.userId); if (rp) rp.role = d.role; bump(); });
      on<{ reason: string }>("kicked", (d) => {
        es?.close(); dead = true;
        if (d.reason === "left") return;
        toast(d.reason === "banned" ? "شما از این اتاق مسدود شدید." : d.reason === "closed" ? "اتاق بسته شد." : "از اتاق خارج شدید.", "bad");
        router.replace("/rooms");
      });
    })();

    return () => {
      dead = true;
      document.removeEventListener("visibilitychange", vis);
      es?.close();
      exitRoom(roomId);
      world.current = null;
    };
  }, [roomId]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ── shared timer clock ── */
  useEffect(() => { if (timer.status !== "running") return; const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, [timer.status]);
  const remaining = timer.status === "idle" ? timer.durationSec : timer.status === "paused" ? timer.durationSec - timer.elapsedBeforeMs / 1000 : Math.max(0, timer.durationSec - (timer.elapsedBeforeMs + (now + offset.current - timer.startedAtMs)) / 1000);
  const doneNotified = useRef(false);
  useEffect(() => { if (timer.status === "running" && remaining <= 0 && !doneNotified.current) { doneNotified.current = true; toast("تایمر مشترک اتاق تمام شد.", "ok"); } if (timer.status !== "running") doneNotified.current = false; }, [remaining, timer.status, toast]);

  /* ── entry flow: sitting in the hall opens the app ── */
  useEffect(() => {
    if (!intro || !satHere) return;
    markEntered();
    const t = setTimeout(() => router.replace("/"), 750);
    return () => clearTimeout(t);
  }, [intro, satHere, router]);

  /* ── actions ── */
  const sit = useCallback(async () => {
    const w = world.current; if (!w || !w.nearSeat) return;
    const seat = w.layout.seats.find((s) => s.id === w.nearSeat)!;
    try {
      await post("/seat", { seatId: seat.id });
      w.local.state = "sitting"; w.local.seatId = seat.id; w.local.tx = seat.x; w.local.tz = seat.z; w.local.tryaw = seat.ry; w.seats[seat.id] = w.me;
      setSeated(true); setSatHere(true);
    } catch (e) { toast((e as Error).message, "bad"); }
  }, [post, toast]);
  const stand = useCallback(async () => {
    const w = world.current; if (!w) return;
    const seat = w.layout.seats.find((s) => s.id === w.local.seatId);
    try {
      await post("/stand");
      if (seat) { w.local.state = "standing"; w.local.tx = seat.standX; w.local.tz = seat.standZ; delete w.seats[seat.id]; }
      setSeated(false); setSatHere(false);
    } catch (e) { toast((e as Error).message, "bad"); }
  }, [post, toast]);
  const interact = useCallback(() => { if (world.current?.local.state === "sitting") void stand(); else void sit(); }, [sit, stand]);
  const wave = useCallback(() => { if (world.current) world.current.pose.current.wave = 2.4; void post("/emote", { kind: "wave" }).catch(() => {}); }, [post]);

  /* ── keyboard ── */
  useEffect(() => {
    const keys = new Set<string>();
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT");
    const recompute = () => {
      const w = world.current; if (!w) return;
      const k = (n: string[]) => n.some((x) => keys.has(x));
      w.input.x = (k(["d", "arrowright"]) ? 1 : 0) - (k(["a", "arrowleft"]) ? 1 : 0);
      w.input.y = (k(["w", "arrowup"]) ? 1 : 0) - (k(["s", "arrowdown"]) ? 1 : 0);
      w.input.run = k(["shift"]);
    };
    const down = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      const key = e.key.toLowerCase();
      if (key === "e" && !e.repeat) interact();
      else if (key === "g" && !e.repeat) wave();
      else if (key === "t" || key === "enter") { e.preventDefault(); setPanel("chat"); setUnread(0); setTimeout(() => chatInput.current?.focus(), 50); }
      else if (key === "escape") setPanel(null);
      keys.add(key); recompute();
      if (key.startsWith("arrow") || key === " ") e.preventDefault();
    };
    const up = (e: KeyboardEvent) => { keys.delete(e.key.toLowerCase()); recompute(); };
    const blur = () => { keys.clear(); recompute(); };
    window.addEventListener("keydown", down); window.addEventListener("keyup", up); window.addEventListener("blur", blur);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", blur); };
  }, [interact, wave]);
  useEffect(() => { if (world.current) world.current.input.run = run; }, [run]);

  /* ── camera drag / zoom ── */
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    let drag: { id: number; x: number; y: number } | null = null;
    const down = (e: PointerEvent) => { if (e.target instanceof Element && e.target.closest("[data-hud]")) return; if (drag) return; drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; el.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => {
      const w = world.current; if (!drag || e.pointerId !== drag.id || !w) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
      w.cam.yaw -= dx * 0.0052 * w.sens;
      w.cam.pitch = Math.max(0.05, Math.min(1.2, w.cam.pitch + dy * 0.0042 * w.sens * (w.invertY ? -1 : 1)));
    };
    const up = (e: PointerEvent) => { if (drag && e.pointerId === drag.id) drag = null; };
    const wheel = (e: WheelEvent) => { const w = world.current; if (!w) return; w.cam.dist = Math.max(2, Math.min(8, w.cam.dist + e.deltaY * 0.004)); };
    el.addEventListener("pointerdown", down); el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up); el.addEventListener("wheel", wheel, { passive: true });
    return () => { el.removeEventListener("pointerdown", down); el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); el.removeEventListener("wheel", wheel); };
  }, [phase]);

  useEffect(() => { chatEnd.current?.scrollIntoView({ block: "end" }); }, [msgs, panel]);
  useEffect(() => { if (panel === "chat") setUnread(0); }, [panel]);
  useEffect(() => { if (visible) audio.resume(); }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const settings = useMemo(() => {
    const layout = envId ? getLayout(envId) : null;
    return { hour: view.timeOfDay ?? layout?.theme.baseDaytime ?? 14, light: view.light, effects: view.effects, animate: view.animate };
  }, [view.timeOfDay, view.light, view.effects, view.animate, envId]);
  const onTier = useCallback((t: string) => setTier(t), []);

  if (phase === "error") return <div className="mx-auto grid min-h-dvh max-w-md place-items-center p-6"><div className="w-full space-y-4"><ErrorState message={error} /><Button className="w-full" onClick={() => router.replace("/rooms")}>بازگشت به اتاق‌ها</Button></div></div>;
  if (phase === "joining" || !world.current) return <div className="grid h-dvh place-items-center text-mute"><div className="flex flex-col items-center gap-3"><Spinner size={30} /><span className="text-sm">در حال ورود به اتاق…</span></div></div>;

  const w = world.current;
  const layout = w.layout;
  const meta = ENV_META[envId];
  const isManager = role === "owner" || role === "moderator";
  const roster = [{ userId: w.me, name: me.user.displayName, role, online: true, seatId: w.local.seatId }, ...[...w.players.values()].map((p) => ({ userId: p.userId, name: p.name, role: p.role, online: p.online, seatId: p.seatId }))];
  const manage = async (action: string, id: string) => { try { await api(`/rooms/${roomId}/members/${id}/${action}`, { body: {} }); toast("انجام شد.", "ok"); } catch (e) { toast((e as Error).message, "bad"); } };
  const sendChat = async (e: React.FormEvent) => { e.preventDefault(); const t = chatText.trim(); if (!t) return; setChatText(""); try { await post("/chat", { body: t }); } catch (x) { toast((x as Error).message, "bad"); setChatText(t); } };
  const timerAct = async (action: string, durationSec?: number) => { try { await post("/timer", { action, durationSec }); } catch (e) { toast((e as Error).message, "bad"); } };
  const startPersonal = async () => {
    try { await api("/focus/start", { body: { mode: "pomodoro", plannedSeconds: Math.max(60, timer.durationSec), roomId, intention: "مطالعه در اتاق " + (info?.name ?? "") } }); toast("جلسه تمرکز شخصی شروع شد. پیشرفت آن را در «مرکز تمرکز» ببینید.", "ok"); }
    catch (e) { toast(e instanceof ApiError ? e.message : "خطا", "bad"); }
  };
  // Leaving during the entry flow must not trap the visitor in the hall (and must not re-trigger the gate).
  const exit = () => {
    if (intro) { markEntered(); router.replace("/"); return; }
    router.push("/world");
  };

  const tabs: { k: Tab; icon: "chat" | "users" | "timer" | "volume" | "gear"; label: string }[] = [
    { k: "chat", icon: "chat", label: "گفت‌وگو" }, { k: "people", icon: "users", label: "حاضرین" }, { k: "timer", icon: "timer", label: "تایمر" }, { k: "audio", icon: "volume", label: "صدا" }, { k: "view", icon: "gear", label: "نما" },
  ];

  return (
    <div ref={wrap} className="touch-none-all fixed inset-0 overflow-hidden bg-bg" style={{ cursor: "grab" }}>
      <RoomCanvas w={w} avatar={me.avatar ?? DEFAULT_AVATAR} settings={settings} playerIds={playerIds} visible={visible} onTier={onTier} forcedTier={view.quality === "auto" ? null : (view.quality as "low" | "medium" | "high")} />

      {/* top bar */}
      <div data-hud className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
        <div className="pointer-events-auto flex items-center gap-2">
          <Button icon="logout" aria-label={intro ? "رفتن به داشبورد" : "خروج از اتاق"} className="!bg-black/50 backdrop-blur" onClick={exit} />
          <div className="rounded-xl border border-white/10 bg-black/50 px-3 py-1.5 backdrop-blur">
            <p className="max-w-40 truncate text-sm font-semibold sm:max-w-64">{info?.name}</p>
            <p className="text-[11px] text-mute">{meta.name}{info?.code && <button className="tech mr-2 text-accent" onClick={() => { void navigator.clipboard?.writeText(info.code!); toast("کد دعوت کپی شد.", "ok"); }} title="کپی کد دعوت">{info.code}</button>}</p>
          </div>
        </div>
        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5">
          <button onClick={() => setPanel(panel === "timer" ? null : "timer")} className="tech flex min-h-10 items-center gap-2 rounded-xl border border-white/10 bg-black/50 px-3 text-sm backdrop-blur" aria-label="تایمر مشترک">
            <Icon name="timer" size={16} className={timer.status === "running" ? "text-accent" : "text-mute"} /><span className="ltr tabular-nums">{clock(remaining)}</span>
          </button>
          {tabs.map((t) => (
            <button key={t.k} aria-label={t.label} aria-pressed={panel === t.k} onClick={() => setPanel(panel === t.k ? null : t.k)}
              className={`relative grid min-h-10 min-w-10 place-items-center rounded-xl border backdrop-blur ${panel === t.k ? "border-accent bg-accent/20 text-accent" : "border-white/10 bg-black/50"}`}>
              <Icon name={t.icon} size={18} />
              {t.k === "people" && <span className="num absolute -bottom-1 -left-1 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-bg">{fa(roster.filter((r) => r.online).length)}</span>}
              {t.k === "chat" && unread > 0 && <span className="num absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-reward px-1 text-[10px] font-bold text-bg">{fa(unread)}</span>}
            </button>
          ))}
        </div>
      </div>

      {intro && !satHere && (
        <div data-hud role="status" className="pointer-events-none absolute inset-x-0 top-16 mx-auto w-fit max-w-[92%] rounded-2xl border border-accent/35 bg-black/70 px-4 py-2 text-center text-[12.5px] leading-relaxed text-ink backdrop-blur">
          <span className="font-semibold text-accent">سالن مطالعه گروهی</span> — به یک صندلی بروید و «نشستن» را بزنید تا وارد برنامه شوید.
        </div>
      )}

      {intro && satHere && (
        <div data-hud role="status" className="pointer-events-none absolute inset-x-0 top-16 mx-auto w-fit max-w-[92%] rounded-2xl border border-ok/40 bg-black/70 px-4 py-2 text-center text-[12.5px] text-ink backdrop-blur">
          خوش آمدید — در حال بازکردن برنامه…
        </div>
      )}

      {conn !== "ok" && (
        <div data-hud role="status" className="absolute inset-x-0 top-[7.25rem] mx-auto w-fit rounded-full border border-reward/40 bg-black/70 px-4 py-1.5 text-sm text-reward backdrop-blur">
          {conn === "closed" ? <>اتصال قطع شد. <button className="underline" onClick={() => location.reload()}>اتصال دوباره</button></> : "در حال اتصال مجدد…"}
        </div>
      )}

      {/* interaction prompt */}
      <div data-hud className="absolute inset-x-0 bottom-28 flex justify-center sm:bottom-10">
        {(near || seated) && <Button variant={seated ? "default" : "reward"} size="lg" icon="chair" className="shadow-xl" onClick={interact}>{seated ? "برخاستن" : "نشستن"}{!coarse && <kbd className="tech mr-1 rounded bg-black/30 px-1.5 text-xs">E</kbd>}</Button>}
      </div>

      {/* controls hint / touch controls */}
      {!coarse ? (
        <div data-hud className="pointer-events-none absolute bottom-3 right-3 hidden rounded-xl border border-white/10 bg-black/45 px-3 py-2 text-[11px] leading-6 text-mute backdrop-blur md:block">
          <span className="tech">WASD</span> حرکت · <span className="tech">Shift</span> دویدن · <span className="tech">E</span> نشستن/برخاستن · <span className="tech">G</span> سلام · <span className="tech">T</span> گفت‌وگو · کشیدن ماوس: دوربین · چرخ: زوم
        </div>
      ) : (
        <>
          <div data-hud className="absolute bottom-6 right-5"><Joystick w={w} /></div>
          <div data-hud className="absolute bottom-6 left-5 flex flex-col gap-2">
            <Button size="lg" icon="wave" className="!bg-black/55 backdrop-blur" aria-label="سلام" onClick={wave} />
            <Button size="lg" icon="signal" aria-pressed={run} className={`backdrop-blur ${run ? "!bg-accent/30 !border-accent" : "!bg-black/55"}`} aria-label="دویدن" onClick={() => setRun((r) => !r)} />
          </div>
        </>
      )}

      {/* side panel */}
      {panel && (
        <div data-hud className="card anim-up absolute inset-x-2 bottom-2 z-20 flex h-[58dvh] flex-col !bg-card/95 backdrop-blur md:inset-x-auto md:bottom-3 md:left-3 md:top-16 md:h-auto md:w-[360px]">
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5"><h2 className="font-semibold">{tabs.find((t) => t.k === panel)?.label}</h2><Button variant="ghost" size="sm" icon="x" aria-label="بستن پنل" onClick={() => setPanel(null)} /></div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {panel === "chat" && (
              <div className="flex h-full flex-col">
                <div className="flex-1 space-y-2 overflow-y-auto p-3" aria-live="polite">
                  {!msgs.length && <p className="py-8 text-center text-sm text-mute">هنوز پیامی نیست. سلام کنید 👋</p>}
                  {msgs.map((m) => (
                    <div key={m.id} className={`flex flex-col ${m.userId === w.me ? "items-start" : "items-end"}`}>
                      <span className="mb-0.5 text-[11px] text-dim">{m.name} · {timeFa(m.at)}</span>
                      <p className={`max-w-[85%] whitespace-pre-wrap break-words rounded-xl px-3 py-1.5 text-sm ${m.userId === w.me ? "bg-accent/15" : "bg-raised"}`}>{m.body}</p>
                    </div>
                  ))}
                  <div ref={chatEnd} />
                </div>
                <form onSubmit={sendChat} className="flex gap-2 border-t border-line p-3"><input ref={chatInput} className="input !min-h-10" value={chatText} maxLength={500} onChange={(e) => setChatText(e.target.value)} placeholder="پیام…" aria-label="متن پیام" /><Button type="submit" variant="primary" icon="send" aria-label="ارسال" /></form>
              </div>
            )}
            {panel === "people" && (
              <ul className="divide-y divide-line p-2">
                {roster.map((p) => (
                  <li key={p.userId} className="flex items-center justify-between gap-2 px-2 py-2.5">
                    <div className="flex min-w-0 items-center gap-2"><span className={`h-2 w-2 shrink-0 rounded-full ${p.online ? "bg-ok" : "bg-dim"}`} /><span className="truncate text-sm">{p.name}{p.userId === w.me && " (شما)"}</span>{p.role !== "member" && <span className="chip !py-0 text-[10px]">{p.role === "owner" ? "مالک" : "ناظم"}</span>}{p.seatId && <Icon name="chair" size={14} className="text-dim" />}</div>
                    {p.userId !== w.me && (
                      <Dropdown label={`گزینه‌های ${p.name}`} align="end" trigger={<span className="btn btn-ghost btn-sm btn-icon"><Icon name="more" size={18} /></span>}>
                        {(close) => (<>
                          <MenuItem icon="flag" onClick={() => { close(); setReport({ id: p.userId, name: p.name }); }}>گزارش</MenuItem>
                          <MenuItem icon="ban" danger onClick={() => { close(); void api("/blocks", { body: { userId: p.userId } }).then(() => toast("مسدود شد.", "ok")).catch((e) => toast(e.message, "bad")); }}>مسدود کردن</MenuItem>
                          {isManager && p.role !== "owner" && (<>
                            <hr className="divider my-1" />
                            <MenuItem onClick={() => { close(); void manage("mute", p.userId); }}>بی‌صدا (۱۰ دقیقه)</MenuItem>
                            <MenuItem onClick={() => { close(); void manage("unmute", p.userId); }}>رفع بی‌صدایی</MenuItem>
                            <MenuItem danger onClick={() => { close(); void manage("kick", p.userId); }}>اخراج</MenuItem>
                            <MenuItem danger onClick={() => { close(); void manage("ban", p.userId); }}>مسدود از اتاق</MenuItem>
                            {role === "owner" && (p.role === "moderator" ? <MenuItem onClick={() => { close(); void manage("demote", p.userId); }}>حذف نظارت</MenuItem> : <MenuItem onClick={() => { close(); void manage("promote", p.userId); }}>ارتقا به ناظم</MenuItem>)}
                          </>)}
                        </>)}
                      </Dropdown>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {panel === "timer" && (
              <div className="space-y-4 p-4">
                <div className="text-center"><p className="tech ltr text-5xl font-semibold tabular-nums">{clock(remaining)}</p><p className="mt-1 text-xs text-mute">{timer.status === "running" ? "در حال اجرا" : timer.status === "paused" ? "متوقف" : "آماده"} · تایمر مشترک همه حاضرین</p></div>
                {isManager ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-4 gap-2">{[15, 25, 45, 60].map((m) => <Button key={m} size="sm" onClick={() => timerAct("reset", m * 60)}>{fa(m)}د</Button>)}</div>
                    <div className="flex gap-2">
                      {timer.status === "idle" && <Button variant="primary" className="flex-1" icon="play" onClick={() => timerAct("start", timer.durationSec)}>شروع</Button>}
                      {timer.status === "running" && <Button className="flex-1" icon="pause" onClick={() => timerAct("pause")}>توقف</Button>}
                      {timer.status === "paused" && <Button variant="primary" className="flex-1" icon="play" onClick={() => timerAct("resume")}>ادامه</Button>}
                      <Button variant="danger" icon="reset" aria-label="بازنشانی" onClick={() => timerAct("reset")} />
                    </div>
                  </div>
                ) : <p className="text-center text-sm text-mute">فقط مالک و ناظم‌ها تایمر را کنترل می‌کنند.</p>}
                <hr className="divider" />
                <p className="text-xs text-mute">تایمر مشترک فقط نمایشی است. برای ثبت زمان و دریافت پاداش، جلسه شخصی خود را شروع کنید.</p>
                <Button className="w-full" icon="play" onClick={startPersonal}>شروع جلسه تمرکز شخصی ({fa(Math.round(timer.durationSec / 60))} دقیقه)</Button>
              </div>
            )}
            {panel === "audio" && <AudioMixer />}
            {panel === "view" && (
              <div className="space-y-4 p-4 text-sm">
                <Field label="کیفیت گرافیک" hint={view.quality === "auto" ? `خودکار — سطح فعلی: ${({ low: "کم", medium: "متوسط", high: "بالا" } as Record<string, string>)[tier] ?? tier}` : undefined}>
                  <select className="input" value={view.quality} onChange={(e) => setViewP({ quality: e.target.value as typeof view.quality })}><option value="auto">خودکار (تطبیقی)</option><option value="low">کم</option><option value="medium">متوسط</option><option value="high">بالا</option></select>
                </Field>
                <div><p className="label">زمان روز {layout.theme.lockTime && <span className="text-dim">(در این محیط ثابت است)</span>}</p><Slider label="زمان روز" min={0} max={24} step={0.25} value={view.timeOfDay ?? layout.theme.baseDaytime} onChange={(v) => setViewP({ timeOfDay: v })} /><div className="flex justify-between text-xs text-dim"><span className="num">{fa(Math.floor(view.timeOfDay ?? layout.theme.baseDaytime))}:۰۰</span>{view.timeOfDay !== null && <button className="text-accent" onClick={() => setViewP({ timeOfDay: null })}>پیش‌فرض محیط</button>}</div></div>
                <div><p className="label">شدت نور</p><Slider label="شدت نور" min={0.4} max={1.6} step={0.05} value={view.light} onChange={(v) => setViewP({ light: v })} /></div>
                <div><p className="label">شدت افکت‌ها (ذرات، جلوه‌ها)</p><Slider label="شدت افکت" value={view.effects} onChange={(v) => setViewP({ effects: v })} /></div>
                <div className="flex items-center justify-between"><span>انیمیشن محیط</span><Switch label="انیمیشن محیط" checked={view.animate} onChange={(v) => setViewP({ animate: v })} /></div>
                <div><p className="label">حساسیت دوربین</p><Slider label="حساسیت دوربین" min={0.4} max={2} step={0.05} value={view.sens} onChange={(v) => setViewP({ sens: v })} /></div>
                <div className="flex items-center justify-between"><span>وارونه کردن محور عمودی</span><Switch label="وارونه کردن محور عمودی" checked={view.invertY} onChange={(v) => setViewP({ invertY: v })} /></div>
                <Button size="sm" icon="expand" onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.(); }}>تمام‌صفحه</Button>
              </div>
            )}
          </div>
        </div>
      )}

      <Modal open={!!report} onClose={() => setReport(null)} title={`گزارش ${report?.name ?? ""}`} footer={<><Button variant="danger" onClick={async () => { try { await api("/reports", { body: { targetUserId: report!.id, roomId, reason } }); toast("گزارش ثبت شد.", "ok"); setReport(null); setReason(""); } catch (e) { toast((e as Error).message, "bad"); } }}>ارسال گزارش</Button><Button variant="ghost" onClick={() => setReport(null)}>انصراف</Button></>}>
        <Field label="دلیل گزارش"><textarea className="input min-h-24" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </Modal>
    </div>
  );
}
