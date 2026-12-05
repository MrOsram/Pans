"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "./icons";

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice?: Promise<{ outcome: string }> };

/** Fullscreen + PWA install helpers. The browser chrome can only be fully hidden in the installed (standalone) app. */
export function useDisplayMode() {
  const prompt = useRef<InstallPrompt | null>(null);
  const [canInstall, setCanInstall] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [supported, setSupported] = useState(true);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      prompt.current = e as InstallPrompt;
      setCanInstall(true);
    };
    const onFs = () => setIsFullscreen(!!document.fullscreenElement);
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      // iOS Safari
      (window.navigator as { standalone?: boolean }).standalone === true;
    const onInstalled = () => { setInstalled(true); setCanInstall(false); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    document.addEventListener("fullscreenchange", onFs);
    // Defer the first read one frame so rendering matches the server HTML.
    const raf = requestAnimationFrame(() => {
      setInstalled(standalone);
      setSupported(!!document.documentElement.requestFullscreen);
      onFs();
    });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, []);

  const install = useCallback(async () => {
    const e = prompt.current;
    if (!e) return false;
    try {
      await e.prompt();
      await e.userChoice;
    } catch {
      return false;
    }
    prompt.current = null;
    setCanInstall(false);
    return true;
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    } catch {
      /* browser refused (not a user gesture / not supported) */
    }
  }, []);

  return { canInstall, install, isFullscreen, toggleFullscreen, supported, installed };
}

export function DisplayModeRows() {
  const { canInstall, install, isFullscreen, toggleFullscreen, supported, installed } = useDisplayMode();
  return (
    <div className="space-y-2">
      {supported && (
        <button type="button" onClick={() => void toggleFullscreen()} className="m-tile flex w-full items-center gap-2.5 px-3 py-2.5 text-start text-[12.5px] text-ink">
          <Icon name="expand" size={16} className="text-accent" />
          <span className="flex-1">{isFullscreen ? "خروج از تمام‌صفحه" : "تمام‌صفحه"}</span>
          <span className="text-[10px] text-dim">Esc</span>
        </button>
      )}
      {canInstall && (
        <button type="button" onClick={() => void install()} className="m-tile flex w-full items-center gap-2.5 px-3 py-2.5 text-start text-[12.5px] text-ink">
          <Icon name="plus" size={16} className="text-growth" />
          <span className="flex-1">نصب روی دستگاه</span>
          <span className="chip !border-transparent !bg-growth/12 !text-growth">PWA</span>
        </button>
      )}
      <p className="px-1 text-[10.5px] leading-relaxed text-dim">
        {installed
          ? "اپ در حالت نصب‌شده اجرا می‌شود؛ نوار مرورگر نمایش داده نمی‌شود."
          : "برای حذف کامل نوار بالای مرورگر، اپ را نصب کنید (افزودن به صفحه اصلی). دکمه تمام‌صفحه هم نوار مرورگر را پنهان می‌کند."}
      </p>
    </div>
  );
}
