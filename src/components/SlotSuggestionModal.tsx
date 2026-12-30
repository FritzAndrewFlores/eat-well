"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { BottomSheet } from "@/components/BottomSheet";
import { useEatWellStore } from "@/store/useEatWellStore";
import { buildAiHeaders } from "@/lib/api-client";
import { formatTime12h } from "@/lib/nutrition-engine";
import { MealSlot } from "@/types/nutrition";

interface SuggestedMeal {
  name: string;
  description: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  whyItFits: string;
}

interface SlotSuggestionModalProps {
  slot: MealSlot | null;
  selectedDate: string;
  onClose: () => void;
}

export function SlotSuggestionModal({
  slot,
  selectedDate,
  onClose,
}: SlotSuggestionModalProps) {
  const { profile, dailyLogs, geminiApiKey, addFoodEntry } = useEatWellStore();
  const [loading, setLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<SuggestedMeal[]>([]);

  const slotEntries = slot
    ? (dailyLogs[selectedDate]?.entries || []).filter(
        (e) => e.slotId === slot.id
      )
    : [];
  const consumedInSlot = slotEntries.reduce(
    (acc, e) => ({
      protein: acc.protein + e.protein,
      carbs: acc.carbs + e.carbs,
      fat: acc.fat + e.fat,
      fiber: acc.fiber + e.fiber,
    }),
    { protein: 0, carbs: 0, fat: 0, fiber: 0 }
  );

  const effectiveBudget = slot
    ? (() => {
        const remP = slot.target.protein - consumedInSlot.protein;
        const remC = slot.target.carbs - consumedInSlot.carbs;
        const remF = slot.target.fat - consumedInSlot.fat;
        if (slotEntries.length > 0 && remP * 4 + remC * 4 + remF * 9 >= 120) {
          const p = Math.max(5, remP);
          const c = Math.max(5, remC);
          const f = Math.max(2, remF);
          const fib = Math.max(
            0,
            (slot.target.fiber || 5) - consumedInSlot.fiber
          );
          return {
            calories: p * 4 + c * 4 + f * 9,
            protein: p,
            carbs: c,
            fat: f,
            fiber: fib,
          };
        }
        return slot.target;
      })()
    : null;

  useEffect(() => {
    if (!slot || !effectiveBudget) return;
    let cancelled = false;
    const fetchIdeas = async () => {
      setLoading(true);
      try {
        const res = await fetch("/api/ai/suggest-meal", {
          method: "POST",
          headers: await buildAiHeaders(geminiApiKey),
          body: JSON.stringify({
            slotLabel: slot.label,
            role: slot.role,
            remaining: effectiveBudget,
            goal: profile.goal,
            dietaryNotes: profile.dietaryNotes,
          }),
        });
        const data = await res.json();
        if (!cancelled && Array.isArray(data.suggestions)) {
          setSuggestions(data.suggestions);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchIdeas();
    return () => {
      cancelled = true;
    };
  }, [slot, selectedDate, geminiApiKey, profile.goal, profile.dietaryNotes]);

  const lastSlotRef = useRef(slot);
  const lastBudgetRef = useRef(effectiveBudget);
  if (slot && effectiveBudget) {
    lastSlotRef.current = slot;
    lastBudgetRef.current = effectiveBudget;
  }
  const activeSlot = slot || lastSlotRef.current;
  const activeBudget = effectiveBudget || lastBudgetRef.current;

  return (
    <BottomSheet
      isOpen={Boolean(slot && effectiveBudget)}
      onClose={onClose}
      panelClassName="px-5 pb-5 pt-1 max-h-[85dvh] overflow-y-auto space-y-4"
    >
      {activeSlot && activeBudget && (
        <>
        {/* Clean Monochrome Header */}
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-white">
              {formatTime12h(activeSlot.time)} · {activeSlot.label}
            </h2>
            <p className="mt-0.5 text-xs text-[#8F9993] tabular-nums">
              <span className="font-semibold text-[#D7DFDA]">
                {activeBudget.calories} kcal
              </span>{" "}
              · {activeBudget.protein}P · {activeBudget.carbs}C ·{" "}
              {activeBudget.fat}F
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/8 text-[#B0BAB4] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Bitalyze-Style Obsidian Skeleton Shimmer While Loading */}
        {loading ? (
          <div className="space-y-2.5">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="rounded-2xl border border-white/6 bg-[#0A0C0B] p-4 space-y-3 animate-pulse"
              >
                <div className="flex items-center justify-between gap-4">
                  <div className="h-4 w-2/3 rounded-md bg-white/10" />
                  <div className="h-4 w-14 rounded-md bg-white/8" />
                </div>
                <div className="h-3 w-full rounded-md bg-white/[0.06]" />
                <div className="h-3 w-4/5 rounded-md bg-white/[0.05]" />
                <div className="flex items-center justify-between pt-1">
                  <div className="h-3 w-28 rounded-md bg-white/8" />
                  <div className="h-7 w-16 rounded-full bg-white/12" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-2.5">
            {suggestions.map((s, idx) => (
              <div
                key={idx}
                className="rounded-2xl border border-white/8 bg-[#0A0C0B] p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-sm font-bold leading-snug text-white">
                    {s.name}
                  </h3>
                  <span className="shrink-0 text-xs font-bold text-white tabular-nums">
                    {s.calories}{" "}
                    <span className="font-normal text-[#6D7771]">kcal</span>
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-[#8F9993]">
                  {s.description}
                </p>

                <div className="flex items-center justify-between border-t border-white/[0.06] pt-2.5">
                  <span className="text-xs font-medium text-[#9EA8A2] tabular-nums">
                    {s.protein}P · {s.carbs}C · {s.fat}F
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      addFoodEntry(selectedDate, {
                        slotId: activeSlot.id,
                        name: s.name,
                        calories: s.calories,
                        protein: s.protein,
                        carbs: s.carbs,
                        fat: s.fat,
                        fiber: s.fiber || 3,
                        source: "recipe",
                      });
                      onClose();
                    }}
                    className="inline-flex items-center gap-1 rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-[#0A0C0B] active:scale-95 transition-transform"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Log
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        </>
      )}
    </BottomSheet>
  );
}
