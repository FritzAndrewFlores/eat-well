"use client";

import { useState } from "react";
import { Clock, Loader2, Sparkles, X } from "lucide-react";
import { useEatWellStore } from "@/store/useEatWellStore";
import { buildAiHeaders } from "@/lib/api-client";
import { getEffectiveDayTargets } from "@/lib/nutrition-engine";

interface CustomScheduleSheetProps {
  isOpen: boolean;
  selectedDate: string;
  onClose: () => void;
}

export function CustomScheduleSheet({
  isOpen,
  selectedDate,
  onClose,
}: CustomScheduleSheetProps) {
  const { profile, dailyLogs, geminiApiKey, switchDaySchedule } =
    useEatWellStore();
  const log =
    dailyLogs[selectedDate] ||
    useEatWellStore.getState().getOrCreateDailyLog(selectedDate);

  const [gymTime, setGymTime] = useState(log.gymTime || "12:00");
  const [isRestDay, setIsRestDay] = useState(log.isRestDay);
  const [loading, setLoading] = useState(false);

  if (!isOpen) return null;

  const handleApply = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/ai/schedule", {
        method: "POST",
        headers: await buildAiHeaders(geminiApiKey),
        body: JSON.stringify({
          dailyTargets: getEffectiveDayTargets(profile, isRestDay),
          goal: profile.goal,
          wakeTime: profile.wakeTime,
          sleepTime: profile.sleepTime,
          isRestDay,
          gymTime: isRestDay ? undefined : gymTime,
          dietaryNotes: profile.dietaryNotes,
          existingSlots: log.slots,
          existingEntries: log.entries,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        switchDaySchedule({
          date: selectedDate,
          isRestDay,
          customGymTime: isRestDay ? undefined : gymTime,
          aiSlots: data.slots,
          aiNote: data.note,
        });
      } else {
        switchDaySchedule({
          date: selectedDate,
          isRestDay,
          customGymTime: isRestDay ? undefined : gymTime,
        });
      }
      onClose();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="anim-backdrop fixed inset-0 z-50 flex items-end justify-center bg-black/80 sm:items-center">
      <div className="anim-sheet w-full max-w-[440px] rounded-t-[30px] sm:rounded-[30px] border border-white/10 bg-[#111412] p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-white">
              Switch Today&apos;s Gym Time
            </h2>
            <p className="text-xs text-[#8F9993]">
              AI shifts your remaining eating windows &amp; macros automatically
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/8 text-[#B0BAB4]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setIsRestDay(false)}
            className={`rounded-2xl py-2.5 text-xs font-bold ${
              !isRestDay
                ? "bg-white text-[#0A0C0B]"
                : "border border-white/10 bg-[#0A0C0B] text-[#8F9993]"
            }`}
          >
            Gym Day
          </button>
          <button
            type="button"
            onClick={() => setIsRestDay(true)}
            className={`rounded-2xl py-2.5 text-xs font-bold ${
              isRestDay
                ? "bg-white text-[#0A0C0B]"
                : "border border-white/10 bg-[#0A0C0B] text-[#8F9993]"
            }`}
          >
            Rest Day
          </button>
        </div>

        {!isRestDay && (
          <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#0A0C0B] px-4 py-3.5">
            <span className="flex items-center gap-2 text-xs font-semibold text-[#B0BAB4]">
              <Clock className="h-4 w-4 text-[#22C58B]" />
              Today&apos;s Gym Time
            </span>
            <input
              type="time"
              value={gymTime}
              onChange={(e) => setGymTime(e.target.value)}
              className="bg-transparent text-lg font-bold text-white focus:outline-none tabular-nums"
            />
          </div>
        )}

        <button
          type="button"
          disabled={loading}
          onClick={handleApply}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-white py-3.5 text-sm font-bold text-[#0A0C0B] disabled:opacity-60"
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4" />
          )}
          {loading ? "Recalculating Schedule..." : "Apply & Recalculate Macros"}
        </button>
      </div>
    </div>
  );
}
