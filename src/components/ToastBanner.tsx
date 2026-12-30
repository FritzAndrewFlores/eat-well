"use client";

import { useEffect } from "react";
import { RotateCcw, X } from "lucide-react";

export interface ToastData {
  id: number;
  message: string;
  onUndo?: () => void;
}

interface ToastBannerProps {
  toast: ToastData | null;
  onDismiss: () => void;
}

export function ToastBanner({ toast, onDismiss }: ToastBannerProps) {
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(onDismiss, 4200);
    return () => clearTimeout(timer);
  }, [toast, onDismiss]);

  if (!toast) return null;

  return (
    <div className="fixed bottom-24 sm:bottom-6 inset-x-0 z-50 flex justify-center px-4 sm:pl-[88px] lg:pl-[244px] pointer-events-none">
      <div
        key={toast.id}
        className="anim-toast pointer-events-auto flex w-full max-w-[408px] items-center justify-between gap-3 rounded-2xl border border-white/15 bg-[#181C1A]/95 px-4 py-3 shadow-[0_12px_36px_rgba(0,0,0,0.75)]"
      >
        <p className="truncate text-xs font-semibold text-white">
          {toast.message}
        </p>
        <div className="flex items-center gap-1.5 shrink-0">
          {toast.onUndo && (
            <button
              type="button"
              onClick={() => {
                toast.onUndo?.();
                onDismiss();
              }}
              className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-[11px] font-bold text-[#0A0C0B] active:scale-95 transition-transform"
            >
              <RotateCcw className="h-3 w-3" />
              Undo
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss notification"
            className="p-1 text-[#7F8B84] hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
