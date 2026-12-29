"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, X } from "lucide-react";

const CURRENT_BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID || "dev";
const CHECK_INTERVAL_MS = 5 * 60 * 1000;

export async function forceRefreshPwa(): Promise<void> {
  try {
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        regs.map(async (reg) => {
          if (reg.waiting) {
            reg.waiting.postMessage({ type: "SKIP_WAITING" });
          }
          await reg.update().catch(() => {});
        })
      );
    }
  } catch {
    // Proceed with reload even if cache/SW APIs are restricted
  }
  window.location.reload();
}

export function PwaUpdatePrompt() {
  const [updateReady, setUpdateReady] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const lastCheckRef = useRef<number>(0);

  const checkForUpdate = useCallback(async () => {
    if (CURRENT_BUILD_ID === "dev") return;
    const now = Date.now();
    if (now - lastCheckRef.current < 15_000) return;
    lastCheckRef.current = now;

    try {
      const res = await fetch(`/api/version?t=${now}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as { buildId?: string };
      if (data.buildId && data.buildId !== "dev" && data.buildId !== CURRENT_BUILD_ID) {
        setUpdateReady(true);
        setDismissed(false);
      }
    } catch {
      // Offline or transient network error — ignore silently
    }
  }, []);

  useEffect(() => {
    // Register lightweight service worker for installed PWA lifecycle
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { updateViaCache: "none" })
        .then((reg) => {
          if (reg.waiting) {
            setUpdateReady(true);
          }
          reg.addEventListener("updatefound", () => {
            const newWorker = reg.installing;
            if (!newWorker) return;
            newWorker.addEventListener("statechange", () => {
              if (
                newWorker.state === "installed" &&
                navigator.serviceWorker.controller
              ) {
                setUpdateReady(true);
                setDismissed(false);
              }
            });
          });
        })
        .catch(() => {});
    }

    // Check immediately and whenever the installed PWA returns to foreground
    checkForUpdate();

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        checkForUpdate();
      }
    };
    const onFocus = () => checkForUpdate();

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", onFocus);
    const interval = window.setInterval(checkForUpdate, CHECK_INTERVAL_MS);

    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", onFocus);
      window.clearInterval(interval);
    };
  }, [checkForUpdate]);

  if (!updateReady || dismissed) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="anim-toast fixed top-3 left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-[408px] -translate-x-1/2 items-center justify-between gap-3 rounded-2xl border border-white/[0.12] bg-[#161918]/95 px-3.5 py-2.5 shadow-2xl backdrop-blur-md"
    >
      <div className="min-w-0">
        <p className="text-[13px] font-bold text-[#F5F7F5]">
          New version ready
        </p>
        <p className="text-[11px] text-[#8F9993]">
          Tap refresh to update Eat Well
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          disabled={refreshing}
          onClick={() => {
            setRefreshing(true);
            void forceRefreshPwa();
          }}
          className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-[12px] font-bold text-[#0A0C0B] transition active:scale-[0.97] disabled:opacity-70"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
          />
          {refreshing ? "Updating" : "Refresh"}
        </button>
        <button
          type="button"
          aria-label="Dismiss update notice"
          onClick={() => setDismissed(true)}
          className="flex h-7 w-7 items-center justify-center rounded-full text-[#8F9993] transition hover:bg-white/[0.08] hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
