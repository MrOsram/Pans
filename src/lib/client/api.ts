"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { IS_STATIC } from "./static-mode";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Minimal EventSource-compatible surface shared by the server stream and the in-browser hub. */
export interface RoomStreamLike {
  readyState: number;
  onopen: ((ev?: unknown) => void) | null;
  onerror: ((ev?: unknown) => void) | null;
  addEventListener(type: string, cb: (ev: { data: string }) => void): void;
  close(): void;
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined ? "POST" : "GET");

  // Static (GitHub Pages) build: the whole API is implemented in the browser.
  if (IS_STATIC) {
    const { demoRequest, DemoError } = await import("./demo/backend");
    try {
      return demoRequest(path, method, opts.body) as T;
    } catch (e) {
      if (e instanceof DemoError) {
        if (e.status === 401 && typeof window !== "undefined" && !path.startsWith("/auth/")) window.dispatchEvent(new Event("lm:unauth"));
        throw new ApiError(e.status, e.message);
      }
      console.error("[demo api]", method, path, e);
      throw new ApiError(500, (e as Error)?.message || "خطای داخلی سرور.");
    }
  }

  const res = await fetch(`/api${path}`, {
    method,
    headers: { "content-type": "application/json", "x-tz": String(-new Date().getTimezoneOffset()) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    signal: opts.signal,
    credentials: "same-origin",
  });
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    /* empty */
  }
  if (!res.ok) {
    if (res.status === 401 && typeof window !== "undefined" && !path.startsWith("/auth/")) window.dispatchEvent(new Event("lm:unauth"));
    throw new ApiError(res.status, data?.error ?? "خطای ارتباط با سرور.");
  }
  return data as T;
}

/** Opens the realtime room channel (SSE on the server build, local hub when static). */
export async function openRoomStream(roomId: string): Promise<RoomStreamLike> {
  if (IS_STATIC) {
    const { openRoomStream: open } = await import("./demo/realtime");
    return open(roomId);
  }
  return new EventSource(`/api/rooms/${roomId}/stream`) as unknown as RoomStreamLike;
}

/** Best-effort "I left the room" notification (uses keepalive on the server build). */
export function exitRoom(roomId: string): void {
  if (IS_STATIC) {
    void api(`/rooms/${roomId}/exit`, { body: {} }).catch(() => {});
    return;
  }
  void fetch(`/api/rooms/${roomId}/exit`, { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: "{}" }).catch(() => {});
}

export function useApi<T = any>(path: string | null, opts: { interval?: number } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!path);
  const pathRef = useRef(path);
  pathRef.current = path;
  const load = useCallback(async (silent = false) => {
    const p = pathRef.current;
    if (!p) return;
    if (!silent) setLoading(true);
    try {
      const d = await api<T>(p);
      if (pathRef.current === p) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (pathRef.current === p) setError((e as Error).message);
    } finally {
      if (pathRef.current === p) setLoading(false);
    }
  }, []);
  useEffect(() => {
    setData(null);
    void load();
  }, [path, load]);
  useEffect(() => {
    if (!opts.interval || !path) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void load(true);
    }, opts.interval);
    return () => clearInterval(t);
  }, [opts.interval, path, load]);
  return { data, error, loading, reload: () => load(true), setData };
}
