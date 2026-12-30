"use client";

import { useEffect, useState } from "react";
import { Check, ClipboardPaste, Loader2, X } from "lucide-react";
import { FoodEntry, MealSlot } from "@/types/nutrition";
import {
  findUpNextSlotId,
  formatTime12h,
} from "@/lib/nutrition-engine";
import { parseGeminiMealText } from "@/lib/gemini-parser";

export interface QuickLogPayload {
  name: string;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  calories: number;
  slotHint?: string;
}

const STORAGE_KEY = "eatwell_pending_quicklog";
const RAW_SHARE_KEY = "eatwell_pending_raw_share";

export interface RawSharePayload {
  title?: string;
  text?: string;
  url?: string;
}

export interface QuickLogConsumeResult {
  payload: QuickLogPayload | null;
  rawShare: RawSharePayload | null;
}

function clampNum(raw: string | null, max = 5000): number {
  if (!raw) return 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(max, Math.round(n));
}

/**
 * Reads `?quicklog=1&...` or Android Share Target (`share_title`, `share_text`, `share_url`)
 * from the URL (or sessionStorage if preserved across login/sync) and cleans the URL bar.
 */
export function consumePendingQuickLog(): QuickLogConsumeResult {
  if (typeof window === "undefined") return { payload: null, rawShare: null };

  const params = new URLSearchParams(window.location.search);
  const isQuickLog =
    params.get("quicklog") === "1" ||
    params.get("quicklog") === "true" ||
    params.get("log") === "1";

  const shareText = params.get("share_text") || params.get("text") || "";
  const shareUrl = params.get("share_url") || params.get("url") || "";
  const shareTitle = params.get("share_title") || params.get("title") || "";
  const isAndroidShare = Boolean(shareText || shareUrl || shareTitle);

  if (isQuickLog || isAndroidShare) {
    let payload: QuickLogPayload | null = null;

    if (isQuickLog) {
      const name = (params.get("name") || "Logged Meal").trim().slice(0, 80);
      const protein = clampNum(params.get("p") ?? params.get("protein"), 500);
      const carbs = clampNum(params.get("c") ?? params.get("carbs"), 800);
      const fat = clampNum(params.get("f") ?? params.get("fat"), 400);
      const fiber = Math.min(
        carbs,
        clampNum(params.get("fib") ?? params.get("fiber"), 200)
      );
      const computedKcal = protein * 4 + carbs * 4 + fat * 9;
      const rawKcal = clampNum(params.get("kcal") ?? params.get("calories"), 8000);
      const calories = computedKcal > 0 ? computedKcal : rawKcal;
      const slotHint =
        (params.get("slot") || "").trim().toLowerCase() || undefined;

      payload = { name, protein, carbs, fat, fiber, calories, slotHint };
    } else {
      const combined = [shareTitle, shareText, shareUrl]
        .filter(Boolean)
        .join("\n");
      payload = parseGeminiMealText(combined, shareTitle || undefined);
    }

    // Clean query params immediately so a refresh won't re-trigger the sheet
    window.history.replaceState({}, "", window.location.pathname);

    if (payload) {
      try {
        window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
        window.sessionStorage.removeItem(RAW_SHARE_KEY);
      } catch {
        // Ignore storage quota errors
      }
      return { payload, rawShare: null };
    }

    const rawShare: RawSharePayload = {
      title: shareTitle || undefined,
      text: shareText || undefined,
      url: shareUrl || undefined,
    };
    try {
      window.sessionStorage.setItem(RAW_SHARE_KEY, JSON.stringify(rawShare));
    } catch {
      // Ignore
    }
    return { payload: null, rawShare };
  }

  try {
    const saved = window.sessionStorage.getItem(STORAGE_KEY);
    if (saved) {
      return {
        payload: JSON.parse(saved) as QuickLogPayload,
        rawShare: null,
      };
    }
    const savedRaw = window.sessionStorage.getItem(RAW_SHARE_KEY);
    if (savedRaw) {
      return {
        payload: null,
        rawShare: JSON.parse(savedRaw) as RawSharePayload,
      };
    }
  } catch {
    // Ignore parse errors
  }

  return { payload: null, rawShare: null };
}

export function clearPendingQuickLog(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
    window.sessionStorage.removeItem(RAW_SHARE_KEY);
  } catch {
    // Ignore
  }
}

interface QuickLogModalProps {
  isOpen: boolean;
  loading?: boolean;
  error?: string | null;
  payload: QuickLogPayload | null;
  slots: MealSlot[];
  entries: FoodEntry[];
  onPayloadLoaded?: (payload: QuickLogPayload) => void;
  onConfirm: (entry: Omit<FoodEntry, "id" | "loggedAt">) => void;
  onClose: () => void;
}

export function QuickLogModal({
  isOpen,
  loading = false,
  error = null,
  payload,
  slots,
  entries,
  onPayloadLoaded,
  onConfirm,
  onClose,
}: QuickLogModalProps) {
  const [name, setName] = useState("");
  const [protein, setProtein] = useState("0");
  const [carbs, setCarbs] = useState("0");
  const [fat, setFat] = useState("0");
  const [fiber, setFiber] = useState("0");
  const [slotId, setSlotId] = useState("");
  const [pasteErr, setPasteErr] = useState<string | null>(null);

  useEffect(() => {
    const upNextId = findUpNextSlotId(slots, entries);
    if (!payload) {
      setSlotId(upNextId || slots[0]?.id || "");
      return;
    }
    setPasteErr(null);
    setName(payload.name);
    setProtein(String(payload.protein));
    setCarbs(String(payload.carbs));
    setFat(String(payload.fat));
    setFiber(String(payload.fiber));

    const hint = payload.slotHint;
    const matched = hint
      ? slots.find(
          (s) =>
            s.role.toLowerCase() === hint ||
            s.label.toLowerCase().includes(hint)
        )
      : undefined;
    setSlotId(matched?.id || upNextId || slots[0]?.id || "");
  }, [payload, slots, entries]);

  if (!isOpen) return null;

  const p = Math.max(0, Math.round(Number(protein) || 0));
  const c = Math.max(0, Math.round(Number(carbs) || 0));
  const f = Math.max(0, Math.round(Number(fat) || 0));
  const fib = Math.min(c, Math.max(0, Math.round(Number(fiber) || 0)));
  const kcal = p * 4 + c * 4 + f * 9;

  const handleSave = () => {
    const targetSlot = slotId || slots[0]?.id;
    if (!targetSlot) return;
    clearPendingQuickLog();
    onConfirm({
      slotId: targetSlot,
      name: name.trim() || "Logged Meal",
      calories: kcal,
      protein: p,
      carbs: c,
      fat: f,
      fiber: fib,
      source: "photo",
    });
    onClose();
  };

  const handleDismiss = () => {
    clearPendingQuickLog();
    onClose();
  };

  const handleClipboardFallback = async () => {
    setPasteErr(null);
    try {
      const clip = await navigator.clipboard.readText();
      const parsed = parseGeminiMealText(clip);
      if (parsed) {
        onPayloadLoaded?.(parsed);
      } else {
        setPasteErr("No macros detected in clipboard. Copy Gemini's reply first.");
      }
    } catch {
      setPasteErr("Clipboard access blocked — enter values directly below.");
    }
  };

  return (
    <div className="anim-backdrop fixed inset-0 z-50 flex items-end justify-center bg-black/80 sm:items-center">
      <div className="anim-sheet w-full max-w-[440px] rounded-t-[30px] sm:rounded-[30px] border border-white/10 bg-[#111412] p-5 shadow-2xl space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#8F9993]">
              1 Log from Gemini
            </p>
            <h2 className="text-lg font-bold text-white">
              {loading ? "Importing Macros..." : "Confirm Meal"}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Close Quick Log"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/8 text-[#B0BAB4] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {loading ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/8 bg-[#0A0C0B] py-12 text-center">
            <Loader2 className="h-7 w-7 animate-spin text-white" />
            <p className="text-xs font-semibold text-[#D7DFDA]">
              Reading shared meal from Gemini...
            </p>
          </div>
        ) : (
          <>
            {(error || pasteErr) && (
              <div className="space-y-2 rounded-2xl border border-white/12 bg-[#0A0C0B] p-3">
                <p className="text-xs text-[#D7DFDA]">{pasteErr || error}</p>
                <button
                  type="button"
                  onClick={() => void handleClipboardFallback()}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-white py-2 text-xs font-bold text-[#0A0C0B]"
                >
                  <ClipboardPaste className="h-3.5 w-3.5" />
                  Paste from Clipboard
                </button>
              </div>
            )}

            {/* Meal Name */}
            <label className="block">
              <span className="text-[10px] font-medium text-[#8F9993]">
                Meal
              </span>
              <input
                type="text"
                value={name}
                placeholder="Meal name"
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#0A0C0B] px-3 py-2.5 text-sm font-bold text-white focus:border-white/30 focus:outline-none"
              />
            </label>

            {/* Reconciled Calorie Summary + Macro Grid */}
            <div className="rounded-2xl border border-white/8 bg-[#0A0C0B] p-3.5 space-y-3">
              <div className="flex items-baseline justify-between tabular-nums">
                <span className="text-xs font-medium text-[#8F9993]">Total</span>
                <div className="flex items-baseline gap-1">
                  <span className="text-2xl font-bold text-white">
                    {kcal.toLocaleString()}
                  </span>
                  <span className="text-xs font-medium text-[#8F9993]">
                    kcal
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2">
                {[
                  {
                    label: "Protein",
                    val: protein,
                    set: setProtein,
                    color: "text-[#34C77B]",
                  },
                  {
                    label: "Carbs",
                    val: carbs,
                    set: setCarbs,
                    color: "text-[#E5B43B]",
                  },
                  {
                    label: "Fat",
                    val: fat,
                    set: setFat,
                    color: "text-[#E05D5D]",
                  },
                  {
                    label: "Fiber",
                    val: fiber,
                    set: setFiber,
                    color: "text-[#9EA856]",
                  },
                ].map((m) => (
                  <label key={m.label} className="block">
                    <span className={`text-[10px] font-semibold ${m.color}`}>
                      {m.label} (g)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={800}
                      value={m.val}
                      onChange={(e) => m.set(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-white/10 bg-[#141715] px-2.5 py-2 text-xs font-bold text-white tabular-nums focus:border-white/30 focus:outline-none"
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* Eating Window Selector */}
            <div>
              <span className="block mb-2 text-[10px] font-medium text-[#8F9993]">
                Eating Window
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {slots.map((slot) => {
                  const selected = slotId === slot.id;
                  return (
                    <button
                      key={slot.id}
                      type="button"
                      onClick={() => setSlotId(slot.id)}
                      className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left transition-colors ${
                        selected
                          ? "border-white bg-white text-[#0A0C0B]"
                          : "border-white/10 bg-[#0A0C0B] text-white hover:border-white/25"
                      }`}
                    >
                      <span className="truncate text-xs font-bold">
                        {slot.label}
                      </span>
                      <span
                        className={`ml-1.5 shrink-0 text-[10px] tabular-nums ${
                          selected ? "text-[#0A0C0B]/70" : "text-[#8F9993]"
                        }`}
                      >
                        {formatTime12h(slot.time)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 1-Tap Log CTA */}
            <button
              type="button"
              onClick={handleSave}
              disabled={kcal <= 0}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-white py-3.5 text-sm font-bold text-[#0A0C0B] transition active:scale-[0.98] disabled:opacity-40"
            >
              <Check className="h-4 w-4" />
              Log Meal
            </button>
          </>
        )}
      </div>
    </div>
  );
}
