"use client";

import { useState } from "react";
import { Check, Clock, Dumbbell, Loader2, Plus, Trash2 } from "lucide-react";
import { useEatWellStore } from "@/store/useEatWellStore";
import { buildAiHeaders } from "@/lib/api-client";
import {
  formatTime12h,
  generateDeterministicSchedule,
  getEffectiveDayTargets,
  GOAL_META,
} from "@/lib/nutrition-engine";

interface ScheduleViewProps {
  selectedDate: string;
  onSwitched: () => void;
}

export function ScheduleView({ selectedDate, onSwitched }: ScheduleViewProps) {
  const {
    profile,
    presets,
    dailyLogs,
    geminiApiKey,
    switchDaySchedule,
    addPreset,
    deletePreset,
  } = useEatWellStore();

  const [newGymTime, setNewGymTime] = useState("10:00");
  const [newIsRest, setNewIsRest] = useState(false);
  const [creating, setCreating] = useState(false);
  const [activatingId, setActivatingId] = useState<string | null>(null);

  const log =
    dailyLogs[selectedDate] ||
    useEatWellStore.getState().getOrCreateDailyLog(selectedDate);

  const handleActivate = async (presetId: string) => {
    const preset = presets.find((p) => p.id === presetId);
    if (!preset) return;
    setActivatingId(presetId);
    const dayTargets = getEffectiveDayTargets(profile, preset.isRestDay);
    try {
      const res = await fetch("/api/ai/schedule", {
        method: "POST",
        headers: await buildAiHeaders(geminiApiKey),
        body: JSON.stringify({
          dailyTargets: dayTargets,
          goal: profile.goal,
          wakeTime: profile.wakeTime,
          sleepTime: profile.sleepTime,
          isRestDay: preset.isRestDay,
          gymTime: preset.gymTime,
          dietaryNotes: profile.dietaryNotes,
          existingSlots: log.slots,
          existingEntries: log.entries,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        switchDaySchedule({
          date: selectedDate,
          presetId: preset.id,
          aiSlots: data.slots,
          aiNote: data.note,
        });
      } else {
        switchDaySchedule({ date: selectedDate, presetId: preset.id });
      }
      onSwitched();
    } catch {
      switchDaySchedule({ date: selectedDate, presetId: preset.id });
      onSwitched();
    } finally {
      setActivatingId(null);
    }
  };

  const handleCreatePreset = async () => {
    setCreating(true);
    try {
      const targetGymTime = newIsRest ? undefined : newGymTime;
      const dayTargets = getEffectiveDayTargets(profile, newIsRest);

      const res = await fetch("/api/ai/schedule", {
        method: "POST",
        headers: await buildAiHeaders(geminiApiKey),
        body: JSON.stringify({
          dailyTargets: dayTargets,
          goal: profile.goal,
          wakeTime: profile.wakeTime,
          sleepTime: profile.sleepTime,
          isRestDay: newIsRest,
          gymTime: targetGymTime,
          dietaryNotes: profile.dietaryNotes,
        }),
      });
      const data = res.ok ? await res.json() : null;
      const slots =
        data?.slots ||
        generateDeterministicSchedule({
          dailyTargets: dayTargets,
          goal: profile.goal,
          wakeTime: profile.wakeTime,
          sleepTime: profile.sleepTime,
          isRestDay: newIsRest,
          gymTime: targetGymTime,
        });

      const label = newIsRest
        ? "Rest Day"
        : `${formatTime12h(newGymTime)} Gym`;

      addPreset({
        id: `preset-${Date.now()}`,
        name: label,
        subtitle: `AI-timed for ${GOAL_META[profile.goal].label}`,
        isRestDay: newIsRest,
        gymTime: targetGymTime,
        slots,
      });
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-5 pb-32">
      <header className="sticky top-0 z-30 -mx-4 border-b border-white/[0.04] bg-[#0A0C0B]/92 px-4 pt-5 pb-3 backdrop-blur-md">
        <h1 className="text-[28px] font-bold tracking-tight text-white">
          Schedules
        </h1>
      </header>

      {/* Create New Schedule Card */}
      <section className="bitalyze-card p-4 space-y-3">
        <h2 className="text-sm font-bold text-white">Create New Schedule</h2>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setNewIsRest(false)}
            className={`flex-1 rounded-xl py-2 text-xs font-semibold ${
              !newIsRest
                ? "bg-white text-[#0A0C0B]"
                : "border border-white/10 bg-[#0A0C0B] text-[#8F9993]"
            }`}
          >
            Training Day
          </button>
          <button
            type="button"
            onClick={() => setNewIsRest(true)}
            className={`flex-1 rounded-xl py-2 text-xs font-semibold ${
              newIsRest
                ? "bg-white text-[#0A0C0B]"
                : "border border-white/10 bg-[#0A0C0B] text-[#8F9993]"
            }`}
          >
            Rest Day
          </button>
        </div>

        {!newIsRest && (
          <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#0A0C0B] px-3.5 py-2.5">
            <span className="flex items-center gap-2 text-xs text-[#B0BAB4]">
              <Clock className="h-4 w-4 text-[#8F9993]" />
              Gym Time
            </span>
            <input
              type="time"
              value={newGymTime}
              onChange={(e) => setNewGymTime(e.target.value)}
              className="bg-transparent text-sm font-bold text-white focus:outline-none tabular-nums"
            />
          </div>
        )}

        <button
          type="button"
          disabled={creating}
          onClick={handleCreatePreset}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-white py-3 text-xs font-bold text-[#0A0C0B] disabled:opacity-60"
        >
          {creating ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Plus className="h-4 w-4" />
          )}
          {creating ? "Generating Schedule..." : "Generate Schedule"}
        </button>
      </section>

      {/* Saved Schedules List — Clean Time & Name Only */}
      <section className="space-y-2.5">
        {presets.length === 0 ? (
          <div className="bitalyze-card p-6 text-center">
            <p className="text-sm font-semibold text-white">
              No saved schedules yet
            </p>
            <p className="mt-1 text-xs text-[#8F9993]">
              Pick Training Day or Rest Day above to create your own schedules.
            </p>
          </div>
        ) : (
          presets.map((preset) => {
            const isActive = log.activePresetId === preset.id;
            return (
              <div
                key={preset.id}
                className={`bitalyze-card flex items-center justify-between gap-3 px-4 py-3.5 ${
                  isActive ? "border-white/25" : ""
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] text-white">
                    {preset.isRestDay ? (
                      <Clock className="h-4 w-4 text-[#9EA8A2]" />
                    ) : (
                      <Dumbbell className="h-4 w-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate text-sm font-bold text-white">
                        {preset.name}
                      </h3>
                      {isActive && (
                        <span className="shrink-0 rounded-full bg-white/12 px-2 py-0.5 text-[10px] font-bold text-white">
                          Active
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#8F9993] tabular-nums">
                      {preset.isRestDay
                        ? "Rest Day"
                        : formatTime12h(preset.gymTime || "18:00")}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={activatingId !== null}
                    onClick={() => handleActivate(preset.id)}
                    className={`flex items-center gap-1 rounded-full px-3.5 py-2 text-xs font-bold transition-colors ${
                      isActive
                        ? "bg-white/10 text-white"
                        : "bg-white text-[#0A0C0B]"
                    }`}
                  >
                    {activatingId === preset.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : isActive ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : null}
                    {isActive ? "Active" : "Use"}
                  </button>

                  <button
                    type="button"
                    onClick={() => deletePreset(preset.id)}
                    className="p-2 text-[#6D7771] hover:text-[#E05D5D] transition-colors"
                    aria-label="Delete schedule"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
