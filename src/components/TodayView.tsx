"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Droplets,
  Dumbbell,
  Flame,
  Loader2,
  Minus,
  RotateCcw,
  Settings2,
  Trash2,
  Utensils,
} from "lucide-react";
import { useEatWellStore } from "@/store/useEatWellStore";
import { buildAiHeaders } from "@/lib/api-client";
import {
  findUpNextSlotId,
  formatTime12h,
  getEffectiveDayTargets,
  getTodayKey,
  GOAL_META,
  timeToMinutes,
} from "@/lib/nutrition-engine";
import type { User } from "firebase/auth";
import { ConcentricRing } from "./ConcentricRing";
import { SegmentedControl } from "./SegmentedControl";
import { AnimatedNumber } from "./AnimatedNumber";
import { hapticLight, hapticSuccess, hapticTap } from "@/lib/haptics";
import { FoodEntry, MealSlot } from "@/types/nutrition";

interface TodayViewProps {
  selectedDate: string;
  user: User;
  onChangeDate: (date: string) => void;
  onOpenScannerForSlot: (slotId?: string) => void;
  onOpenScheduleSheet: () => void;
  onOpenCoach: () => void;
  onOpenAccount: () => void;
  onRequestSlotSuggestions: (slot: MealSlot) => void;
  onEditFoodEntry: (entry: FoodEntry) => void;
  onNotify: (message: string, onUndo?: () => void) => void;
}

function formatLoggedClock(raw?: string): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (/^\d{1,2}:\d{2}\s*(?:AM|PM)$/i.test(trimmed)) return trimmed;
  if (/^\d{1,2}:\d{2}$/.test(trimmed)) return formatTime12h(trimmed);
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return trimmed;
  return d.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function formatSlotCountdown(slotTime: string, nowMinutes: number): string {
  const diff = timeToMinutes(slotTime) - nowMinutes;
  if (diff <= 0) return "Ready now";
  if (diff < 60) return `In ${diff}m`;
  const h = Math.floor(diff / 60);
  const m = diff % 60;
  return m > 0 ? `In ${h}h ${m}m` : `In ${h}h`;
}

export function TodayView({
  selectedDate,
  user,
  onChangeDate,
  onOpenScannerForSlot,
  onOpenScheduleSheet,
  onOpenCoach,
  onOpenAccount,
  onRequestSlotSuggestions,
  onEditFoodEntry,
  onNotify,
}: TodayViewProps) {
  const profile = useEatWellStore((s) => s.profile);
  const presets = useEatWellStore((s) => s.presets);
  const dayLog = useEatWellStore((s) => s.dailyLogs[selectedDate]);
  const geminiApiKey = useEatWellStore((s) => s.geminiApiKey);
  const switchDaySchedule = useEatWellStore((s) => s.switchDaySchedule);
  const deleteFoodEntry = useEatWellStore((s) => s.deleteFoodEntry);
  const restoreFoodEntry = useEatWellStore((s) => s.restoreFoodEntry);
  const clearDayEntries = useEatWellStore((s) => s.clearDayEntries);
  const restoreDayEntries = useEatWellStore((s) => s.restoreDayEntries);
  const addWater = useEatWellStore((s) => s.addWater);
  const toggleFasting = useEatWellStore((s) => s.toggleFasting);
  const toggleWorkoutCompleted = useEatWellStore(
    (s) => s.toggleWorkoutCompleted
  );

  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [fastElapsed, setFastElapsed] = useState("0h 00m");
  const [activeSlotIdx, setActiveSlotIdx] = useState(0);
  const [waterSplashKey, setWaterSplashKey] = useState(0);
  const [workoutPulseKey, setWorkoutPulseKey] = useState(0);
  const [nowMinutes, setNowMinutes] = useState(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });

  // Refresh live countdown cue once a minute
  useEffect(() => {
    const id = setInterval(() => {
      const d = new Date();
      setNowMinutes(d.getHours() * 60 + d.getMinutes());
    }, 60_000);
    return () => clearInterval(id);
  }, []);

  const trackRef = useRef<HTMLDivElement>(null);
  const swipeOffsetRef = useRef<number>(0);
  const swipeStartXRef = useRef<number | null>(null);
  const swipeStartYRef = useRef<number | null>(null);
  const swipeStartTimeRef = useRef<number>(0);
  const swipeAxisRef = useRef<"x" | "y" | null>(null);

  const todayKey = getTodayKey();
  const log = useMemo(
    () => dayLog || useEatWellStore.getState().getOrCreateDailyLog(selectedDate),
    [dayLog, selectedDate]
  );

  const totals = useMemo(() => {
    return log.entries.reduce(
      (acc, e) => ({
        calories: acc.calories + e.calories,
        protein: acc.protein + e.protein,
        carbs: acc.carbs + e.carbs,
        fat: acc.fat + e.fat,
        fiber: acc.fiber + e.fiber,
      }),
      { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 }
    );
  }, [log.entries]);

  // Live fasting timer display
  useEffect(() => {
    if (!log.fastingStartedAt) {
      setFastElapsed("0h 00m");
      return;
    }
    const update = () => {
      const diffMs = Math.max(
        0,
        Date.now() - new Date(log.fastingStartedAt!).getTime()
      );
      const totalMins = Math.floor(diffMs / 60000);
      const h = Math.floor(totalMins / 60);
      const m = totalMins % 60;
      setFastElapsed(`${h}h ${String(m).padStart(2, "0")}m`);
    };
    update();
    const id = setInterval(update, 30000);
    return () => clearInterval(id);
  }, [log.fastingStartedAt]);

  const shiftDate = (delta: number) => {
    const [y, m, d] = selectedDate.split("-").map(Number);
    const dt = new Date(y, m - 1, d + delta);
    const next = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(
      2,
      "0"
    )}-${String(dt.getDate()).padStart(2, "0")}`;
    onChangeDate(next);
  };

  const dateTitle =
    selectedDate === todayKey
      ? "Today"
      : selectedDate === getTodayKey(-1)
      ? "Yesterday"
      : selectedDate === getTodayKey(1)
      ? "Tomorrow"
      : new Date(selectedDate + "T00:00:00").toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
        });

  const handleToggleRestDay = async () => {
    const nextIsRest = !log.isRestDay;
    const nextGymTime = nextIsRest ? undefined : profile.usualGymTime || "18:00";
    setSwitchingId("__rest__");
    const dayTargets = getEffectiveDayTargets(profile, nextIsRest);
    try {
      const res = await fetch("/api/ai/schedule", {
        method: "POST",
        headers: await buildAiHeaders(geminiApiKey),
        body: JSON.stringify({
          dailyTargets: dayTargets,
          goal: profile.goal,
          wakeTime: profile.wakeTime,
          sleepTime: profile.sleepTime,
          isRestDay: nextIsRest,
          gymTime: nextGymTime,
          dietaryNotes: profile.dietaryNotes,
          existingSlots: log.slots,
          existingEntries: log.entries,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        switchDaySchedule({
          date: selectedDate,
          isRestDay: nextIsRest,
          customGymTime: nextGymTime,
          aiSlots: data.slots,
          aiNote: data.note,
        });
      } else {
        switchDaySchedule({
          date: selectedDate,
          isRestDay: nextIsRest,
          customGymTime: nextGymTime,
        });
      }
    } catch {
      switchDaySchedule({
        date: selectedDate,
        isRestDay: nextIsRest,
        customGymTime: nextGymTime,
      });
    } finally {
      setSwitchingId(null);
    }
  };

  const handleQuickPresetSwitch = async (presetId: string) => {
    const preset = presets.find((p) => p.id === presetId);
    if (!preset) return;
    setSwitchingId(presetId);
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
    } catch {
      switchDaySchedule({ date: selectedDate, presetId: preset.id });
    } finally {
      setSwitchingId(null);
    }
  };

  const activeTargets = getEffectiveDayTargets(profile, log.isRestDay);

  const calPct = Math.min(
    1,
    totals.calories / Math.max(1, activeTargets.calories)
  );
  const proteinPct = Math.min(
    1,
    totals.protein / Math.max(1, activeTargets.protein)
  );
  const waterPct = Math.min(100, Math.round((log.waterMl / profile.waterGoalMl) * 100));
  const goalMeta = GOAL_META[profile.goal];

  const orderedSlots = useMemo(
    () =>
      [...log.slots].sort(
        (a, b) => timeToMinutes(a.time) - timeToMinutes(b.time)
      ),
    [log.slots]
  );

  // Input-driven Up Next: always earliest unlogged window (even in evening if Breakfast is unlogged)
  const upNextSlotId = useMemo(
    () => findUpNextSlotId(orderedSlots, log.entries),
    [orderedSlots, log.entries]
  );

  // Auto-focus carousel onto the Up Next slot whenever date, schedule, or logged progress advances it
  useEffect(() => {
    if (!upNextSlotId || orderedSlots.length === 0) return;
    const idx = orderedSlots.findIndex((s) => s.id === upNextSlotId);
    if (idx !== -1) {
      setActiveSlotIdx(idx);
    }
  }, [upNextSlotId, selectedDate, orderedSlots.length]);

  const safeSlotIdx = Math.min(
    Math.max(0, activeSlotIdx),
    Math.max(0, orderedSlots.length - 1)
  );

  const handleScheduleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    swipeStartXRef.current = e.touches[0].clientX;
    swipeStartYRef.current = e.touches[0].clientY;
    swipeStartTimeRef.current = Date.now();
    swipeAxisRef.current = null;
    swipeOffsetRef.current = 0;
  };

  const handleScheduleTouchMove = (e: React.TouchEvent) => {
    if (
      swipeStartXRef.current === null ||
      swipeStartYRef.current === null ||
      e.touches.length !== 1
    ) {
      return;
    }
    const dx = e.touches[0].clientX - swipeStartXRef.current;
    const dy = e.touches[0].clientY - swipeStartYRef.current;

    if (swipeAxisRef.current === null) {
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) + 4) {
        swipeAxisRef.current = "x";
      } else if (Math.abs(dy) > 8) {
        swipeAxisRef.current = "y";
        return;
      } else {
        return;
      }
    }

    if (swipeAxisRef.current !== "x") return;

    // Gentle rubber-band resistance at first and last card — direct DOM update (0 React re-renders/frame)
    const atStart = safeSlotIdx === 0 && dx > 0;
    const atEnd = safeSlotIdx === orderedSlots.length - 1 && dx < 0;
    const resisted = atStart || atEnd ? dx * 0.26 : dx;
    swipeOffsetRef.current = resisted;

    const track = trackRef.current;
    if (track) {
      track.style.transition = "none";
      track.style.transform = `translate3d(calc(${-safeSlotIdx * 100}% + ${resisted}px), 0, 0)`;
    }
  };

  const handleScheduleTouchEnd = () => {
    if (swipeAxisRef.current !== "x") {
      swipeStartXRef.current = null;
      swipeStartYRef.current = null;
      swipeAxisRef.current = null;
      return;
    }

    const offset = swipeOffsetRef.current;
    const elapsed = Math.max(1, Date.now() - swipeStartTimeRef.current);
    const velocity = Math.abs(offset) / elapsed;
    const shouldMove =
      Math.abs(offset) > 45 || (Math.abs(offset) > 18 && velocity > 0.35);

    let nextIdx = safeSlotIdx;
    if (shouldMove) {
      if (offset < 0 && safeSlotIdx < orderedSlots.length - 1) {
        nextIdx = safeSlotIdx + 1;
      } else if (offset > 0 && safeSlotIdx > 0) {
        nextIdx = safeSlotIdx - 1;
      }
    }

    const track = trackRef.current;
    if (track) {
      track.style.transition =
        "transform 360ms cubic-bezier(0.28, 1.28, 0.56, 1)";
      track.style.transform = `translate3d(${-nextIdx * 100}%, 0, 0)`;
    }
    if (nextIdx !== safeSlotIdx) {
      hapticLight();
      setActiveSlotIdx(nextIdx);
    }

    swipeOffsetRef.current = 0;
    swipeStartXRef.current = null;
    swipeStartYRef.current = null;
    swipeAxisRef.current = null;
  };

  return (
    <div className="space-y-5 pb-32 sm:pb-8">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 -mx-4 sm:-mx-6 lg:-mx-8 flex items-center justify-between border-b border-white/[0.06] bg-[#0A0C0B]/[0.97] px-4 sm:px-6 lg:px-8 pt-5 pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => shiftDate(-1)}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#8F9993] hover:bg-white/5 hover:text-white"
            aria-label="Previous day"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <div>
            <h1 className="text-[26px] font-bold tracking-tight text-white leading-none">
              {dateTitle}
            </h1>
            <button
              type="button"
              onClick={onOpenCoach}
              className="mt-1 block text-left text-xs text-[#8F9993] hover:text-white transition-colors"
            >
              {goalMeta.shortLabel} ·{" "}
              {log.isRestDay
                ? "Rest Day"
                : `Gym ${formatTime12h(log.gymTime || "18:00")}`}
            </button>
          </div>
          <button
            type="button"
            onClick={() => shiftDate(1)}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#8F9993] hover:bg-white/5 hover:text-white"
            aria-label="Next day"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenScheduleSheet}
            title="Switch gym schedule"
            className="flex h-9 w-9 items-center justify-center rounded-2xl border border-white/10 bg-[#141715] text-[#D7DFDA] hover:border-white/20"
          >
            <Clock className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onOpenCoach}
            title="Routine Coach"
            className="flex h-9 w-9 items-center justify-center rounded-2xl border border-white/10 bg-[#141715] text-[#D7DFDA] hover:border-white/20"
          >
            <Settings2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onOpenAccount}
            title="Account & Settings"
            aria-label="Account & Settings"
            className="flex sm:hidden h-9 w-9 items-center justify-center overflow-hidden rounded-full border border-white/15 bg-[#141715] text-xs font-bold text-white hover:border-white/30 transition-colors"
          >
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || "Account"}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              (user.displayName || user.email || "U")[0].toUpperCase()
            )}
          </button>
        </div>
      </header>

      {/* Responsive Bento Grid: 1-col on Portrait Mobile, 2-col on Landscape & Desktop */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-12 sm:items-start lg:gap-6">
        {/* Left Column: Calorie Dial + 2x2 Macro Cards */}
        <div className="space-y-5 sm:col-span-5">
      {/* Hero Tactile Calorie Dial */}
      <section className="flex flex-col items-center py-1">
        {(() => {
          const isOver = totals.calories > activeTargets.calories;
          const delta = Math.abs(activeTargets.calories - totals.calories);
          return (
            <ConcentricRing
              size={258}
              progress={calPct}
              accentColor="#22C58B"
              secondaryProgress={proteinPct}
              secondaryColor="#9EA856"
              isOver={isOver}
            >
              <span className="text-[10px] font-semibold tracking-[0.22em] text-[#7F8B84] uppercase">
                CALORIES
              </span>
              <AnimatedNumber
                value={totals.calories}
                className="mt-1 text-[44px] font-extrabold leading-none tracking-tight text-white tabular-nums"
              />
              <span className="mt-1.5 text-[11px] font-medium text-[#8F9993] tabular-nums">
                of {activeTargets.calories.toLocaleString()} kcal
              </span>
              <span
                className={`mt-2 rounded-full px-2.5 py-0.5 text-[10px] font-bold tabular-nums transition-colors duration-300 ${
                  isOver
                    ? "bg-[#EF4444]/15 text-[#FCA5A5]"
                    : "bg-[#22C58B]/15 text-[#34D399]"
                }`}
              >
                {isOver ? "+" : ""}
                <AnimatedNumber value={delta} />{" "}
                {isOver ? "over" : "left"}
              </span>
              <span className="mt-2 flex items-center gap-1 text-[11px] font-medium text-[#5CA4F8] tabular-nums">
                <Droplets className="h-3 w-3 fill-[#5CA4F8]/30" />
                <AnimatedNumber value={log.waterMl} /> / {profile.waterGoalMl.toLocaleString()} mL
              </span>
            </ConcentricRing>
          );
        })()}
        {log.entries.length > 0 && (
          <button
            type="button"
            onClick={() => {
              const removed = clearDayEntries(selectedDate);
              if (removed.length > 0) {
                onNotify("Reset calories for this day", () =>
                  restoreDayEntries(selectedDate, removed)
                );
              }
            }}
            className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[11px] font-semibold text-[#8F9993] transition hover:border-white/20 hover:text-white active:scale-[0.97]"
          >
            <RotateCcw className="h-3 w-3" />
            Reset calories
          </button>
        )}
      </section>

      {/* 2x2 Macro Cards (Exact Bitalyze Grid) */}
      <section className="anim-view stagger-1 grid grid-cols-2 gap-3">
        {[
          {
            label: "Protein eaten",
            value: totals.protein,
            target: activeTargets.protein,
            color: "#34C77B",
          },
          {
            label: "Fats eaten",
            value: totals.fat,
            target: activeTargets.fat,
            color: "#E05D5D",
          },
          {
            label: "Carbs eaten",
            value: totals.carbs,
            target: activeTargets.carbs,
            color: "#E5B43B",
          },
          {
            label: "Fiber eaten",
            value: totals.fiber,
            target: activeTargets.fiber,
            color: "#9EA856",
          },
        ].map((m) => {
          const pct = Math.min(100, Math.round((m.value / Math.max(1, m.target)) * 100));
          const isOver = m.value > m.target;
          const overBy = Math.max(0, m.value - m.target);
          // 0 -> 1 severity scale as overflow grows from 1% over up to 100%+ over target
          const severity = isOver
            ? Math.min(1, overBy / Math.max(1, m.target))
            : 0;
          const poolHeightPx = Math.round(6 + severity * 16); // 6px -> 22px
          const poolWidthPct = Math.round(42 + severity * 58); // 42% -> 100%
          const oozeScale = Number((0.75 + severity * 0.55).toFixed(2)); // 0.75 -> 1.30
          const dripDuration1 = `${(2.35 - severity * 1.1).toFixed(2)}s`; // 2.35s -> 1.25s
          const dripDuration2 = `${(2.85 - severity * 1.25).toFixed(2)}s`; // 2.85s -> 1.60s
          const dripDuration3 = `${(1.95 - severity * 0.8).toFixed(2)}s`; // 1.95s -> 1.15s
          const dropSize1 = Number((3.8 + severity * 2.2).toFixed(1));
          const dropSize2 = Number((3.2 + severity * 1.8).toFixed(1));
          const hit = !isOver && pct >= 100;
          return (
            <div
              key={m.label}
              className={`bitalyze-card relative overflow-hidden p-4 transition-all duration-300 ${
                isOver
                  ? "border-white/16"
                  : hit
                  ? "border-white/18"
                  : ""
              }`}
            >
              {/* Dynamic pooled overflow liquid at bottom (grows taller & wider with overflow) */}
              {isOver && (
                <svg
                  aria-hidden="true"
                  viewBox="0 0 120 22"
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute right-0 bottom-0 opacity-90 transition-[height,width] duration-500 ease-out"
                  style={{
                    height: `${poolHeightPx}px`,
                    width: `${poolWidthPct}%`,
                  }}
                >
                  <path
                    fill={m.color}
                    d="M0,22 C18,22 28,14 48,15 C68,16 80,6 98,8 C108,9 115,5 120,2 L120,22 Z"
                  />
                </svg>
              )}

              <div className="relative z-10 flex items-baseline justify-between gap-1 tabular-nums">
                <div className="flex items-baseline gap-0.5">
                  <AnimatedNumber
                    value={m.value}
                    className="text-2xl font-bold text-white"
                  />
                  <span className="text-sm font-medium text-[#8F9993]">g</span>
                </div>
                {isOver ? (
                  <span
                    className="text-[10px] font-bold tabular-nums"
                    style={{ color: m.color }}
                  >
                    +{overBy}g
                  </span>
                ) : hit ? (
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: m.color }}
                  />
                ) : null}
              </div>
              <p className="relative z-10 mt-1 text-xs font-medium text-[#8F9993]">
                {m.label}
              </p>

              {/* Progress Bar with Dynamic Over-Threshold Crack & Fluid Overflow */}
              <div className="relative z-10 mt-3">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/8">
                  <div
                    className="h-full rounded-full transition-[width] duration-500 ease-out"
                    style={{ width: `${pct}%`, backgroundColor: m.color }}
                  />
                </div>

                {isOver && (
                  <>
                    {/* Crisp fracture crack across the pressurized right end of the bar */}
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 28 14"
                      className="pointer-events-none absolute -top-[4px] right-1 h-[14px] w-[28px]"
                    >
                      <path
                        d="M13 0.5 L16 4.5 L12.5 8.5 L15.5 13"
                        fill="none"
                        stroke="#0A0C0B"
                        strokeWidth={1.6 + severity * 0.8}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M16 4.5 L22 2.5 M12.5 8.5 L7 10.5"
                        fill="none"
                        stroke="#0A0C0B"
                        strokeWidth={1.1 + severity * 0.4}
                        strokeLinecap="round"
                      />
                      {severity >= 0.45 && (
                        <path
                          d="M8.5 1.5 L11 5.5 L8 9.5"
                          fill="none"
                          stroke="#0A0C0B"
                          strokeWidth="1.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      )}
                    </svg>

                    {/* Fluid oozing from the crack & dripping downward (scales with severity) */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute right-1.5 top-[5px] flex flex-col items-center"
                      style={{
                        transform: `scale(${oozeScale})`,
                        transformOrigin: "top right",
                      }}
                    >
                      {/* Viscous ooze meniscus hugging the crack */}
                      <svg
                        viewBox="0 0 28 13"
                        className="anim-ooze h-[12px] w-[28px]"
                        style={{ animationDuration: dripDuration1 }}
                      >
                        <path
                          fill={m.color}
                          d="M1,0 C5,0 6,10 12,10 C16,10 17,3.5 20,6 C22,7.5 25,2.5 27,0 Z"
                        />
                      </svg>
                      {/* Falling fluid droplet 1 (always active when over) */}
                      <span
                        className="anim-drip-1 absolute top-[4px] left-[9px] rounded-full"
                        style={{
                          backgroundColor: m.color,
                          width: `${dropSize1}px`,
                          height: `${(dropSize1 * 1.35).toFixed(1)}px`,
                          animationDuration: dripDuration1,
                        }}
                      />
                      {/* Falling fluid droplet 2 (appears at >= 25% over) */}
                      {severity >= 0.25 && (
                        <span
                          className="anim-drip-2 absolute top-[3px] left-[18px] rounded-full"
                          style={{
                            backgroundColor: m.color,
                            width: `${dropSize2}px`,
                            height: `${(dropSize2 * 1.3).toFixed(1)}px`,
                            animationDuration: dripDuration2,
                          }}
                        />
                      )}
                      {/* Fast center stream droplet 3 (appears at >= 60% over) */}
                      {severity >= 0.6 && (
                        <span
                          className="anim-drip-1 absolute top-[5px] left-[13.5px] rounded-full"
                          style={{
                            backgroundColor: m.color,
                            width: `${(dropSize2 * 0.95).toFixed(1)}px`,
                            height: `${(dropSize1 * 1.45).toFixed(1)}px`,
                            animationDuration: dripDuration3,
                            animationDelay: "0.45s",
                          }}
                        />
                      )}
                    </div>
                  </>
                )}
              </div>

              <p className="relative z-10 mt-2 text-xs text-[#6D7771] tabular-nums">
                of {m.target}g
              </p>
            </div>
          );
        })}
      </section>
        </div>

        {/* Right Column: Gym Banner + Eating Schedule + Hydration & Fast */}
        <div className="space-y-5 sm:col-span-7">
      {/* Active Gym Schedule Banner */}
      {(() => {
        const gymPresets = presets.filter((p) => !p.isRestDay);
        const matchesPreset =
          !log.isRestDay &&
          gymPresets.some(
            (p) => log.activePresetId === p.id || p.gymTime === log.gymTime
          );
        return (
          <section className="bitalyze-card anim-view stagger-2 relative overflow-hidden p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    const willComplete = !log.workoutCompleted;
                    toggleWorkoutCompleted(selectedDate);
                    if (willComplete) {
                      hapticSuccess();
                      setWorkoutPulseKey((k) => k + 1);
                    } else {
                      hapticLight();
                    }
                  }}
                  className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-all active:scale-95 ${
                    log.workoutCompleted
                      ? "border-[#22C58B]/50 bg-[#22C58B]/20 text-[#34D399]"
                      : "border-white/10 bg-white/[0.04] text-[#9EA8A2] hover:border-white/20 hover:text-white"
                  }`}
                  title="Toggle workout completed"
                  aria-label="Toggle workout completed"
                >
                  {workoutPulseKey > 0 && log.workoutCompleted && (
                    <span
                      key={workoutPulseKey}
                      aria-hidden="true"
                      className="anim-pulse-ring pointer-events-none absolute inset-0 rounded-xl border-2 border-[#34D399]"
                    />
                  )}
                  {log.workoutCompleted ? (
                    <Check className="h-4 w-4" />
                  ) : (
                    <Dumbbell className="h-4 w-4" />
                  )}
                </button>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h2 className="truncate text-[15px] font-bold text-white leading-tight">
                      {log.isRestDay
                        ? "Rest & Recovery"
                        : `Gym · ${formatTime12h(log.gymTime || "18:00")}`}
                    </h2>
                    {switchingId === "__rest__" && (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#8F9993]" />
                    )}
                  </div>
                  <p
                    className={`mt-0.5 truncate text-[11px] font-medium ${
                      log.workoutCompleted
                        ? "text-[#34D399]"
                        : "text-[#7F8B84]"
                    }`}
                  >
                    {log.workoutCompleted
                      ? "Workout completed"
                      : log.isRestDay
                      ? "Recovery day macros"
                      : "Tap icon when done"}
                  </p>
                </div>
              </div>

              <div className="w-[104px] shrink-0">
                <SegmentedControl
                  size="xs"
                  value={log.isRestDay ? "rest" : "gym"}
                  onChange={(mode) => {
                    if (switchingId !== null) return;
                    const wantRest = mode === "rest";
                    if (wantRest !== log.isRestDay) {
                      handleToggleRestDay();
                    }
                  }}
                  className="rounded-xl bg-[#0D100E]"
                  pillClassName="rounded-[9px]"
                  options={[
                    { id: "gym", label: "Gym" },
                    { id: "rest", label: "Rest" },
                  ]}
                />
              </div>
            </div>

            {/* Unified Quick Gym Time Rail + Custom */}
            <div className="mt-3 flex items-center gap-1.5 overflow-x-auto border-t border-white/[0.06] pt-2.5 no-scrollbar">
              {gymPresets.map((preset) => {
                const isActive =
                  !log.isRestDay &&
                  (log.activePresetId === preset.id ||
                    preset.gymTime === log.gymTime);
                const isLoading = switchingId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={switchingId !== null}
                    onClick={() => handleQuickPresetSwitch(preset.id)}
                    className={`flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold tabular-nums transition-all active:scale-[0.97] ${
                      isActive
                        ? "bg-white text-[#0A0C0B] shadow-sm"
                        : "border border-white/[0.08] bg-[#0D100E] text-[#A4AEA8] hover:border-white/20 hover:text-white"
                    }`}
                  >
                    {isLoading && <Loader2 className="h-3 w-3 animate-spin" />}
                    {formatTime12h(preset.gymTime || "18:00")}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={onOpenScheduleSheet}
                className={`flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all active:scale-[0.97] ${
                  !log.isRestDay && !matchesPreset
                    ? "border border-white/25 bg-white/12 text-white"
                    : "border border-dashed border-white/15 bg-transparent text-[#8F9993] hover:border-white/30 hover:text-white"
                }`}
              >
                <Clock className="h-3 w-3" />
                Custom
              </button>
            </div>
          </section>
        );
      })()}

      {/* Swipeable Eating Schedule Carousel */}
      <section className="anim-view stagger-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-white">Eating Schedule</h2>
          {orderedSlots.length > 1 && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={safeSlotIdx === 0}
                onClick={() => setActiveSlotIdx((i) => Math.max(0, i - 1))}
                aria-label="Previous eating window"
                className="flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-[#141715] text-[#B0BAB4] transition hover:text-white disabled:opacity-30"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="px-1.5 text-[11px] font-semibold text-[#8F9993] tabular-nums">
                {safeSlotIdx + 1} / {orderedSlots.length}
              </span>
              <button
                type="button"
                disabled={safeSlotIdx >= orderedSlots.length - 1}
                onClick={() =>
                  setActiveSlotIdx((i) =>
                    Math.min(orderedSlots.length - 1, i + 1)
                  )
                }
                aria-label="Next eating window"
                className="flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-[#141715] text-[#B0BAB4] transition hover:text-white disabled:opacity-30"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Horizontal Bouncy Swipe Track */}
        <div
          className="overflow-hidden rounded-[22px]"
          onTouchStart={handleScheduleTouchStart}
          onTouchMove={handleScheduleTouchMove}
          onTouchEnd={handleScheduleTouchEnd}
          onTouchCancel={handleScheduleTouchEnd}
        >
          <div
            ref={trackRef}
            className="flex items-start"
            style={{
              transform: `translate3d(${-safeSlotIdx * 100}%, 0, 0)`,
              transition: "transform 360ms cubic-bezier(0.28, 1.28, 0.56, 1)",
              willChange: "transform",
            }}
          >
            {orderedSlots.map((slot, slotIdx) => {
              const isActiveSlide = slotIdx === safeSlotIdx;
              const slotEntries = log.entries.filter(
                (e) => e.slotId === slot.id
              );
              const slotConsumed = slotEntries.reduce(
                (acc, e) => ({
                  calories: acc.calories + e.calories,
                  protein: acc.protein + e.protein,
                  carbs: acc.carbs + e.carbs,
                  fat: acc.fat + e.fat,
                  fiber: acc.fiber + e.fiber,
                }),
                { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 }
              );
              const pPct = Math.min(
                100,
                Math.round(
                  (slotConsumed.protein / Math.max(1, slot.target.protein)) * 100
                )
              );
              const cPct = Math.min(
                100,
                Math.round(
                  (slotConsumed.carbs / Math.max(1, slot.target.carbs)) * 100
                )
              );
              const fPct = Math.min(
                100,
                Math.round(
                  (slotConsumed.fat / Math.max(1, slot.target.fat)) * 100
                )
              );
              const fibPct = Math.min(
                100,
                Math.round(
                  (slotConsumed.fiber / Math.max(1, slot.target.fiber || 5)) *
                    100
                )
              );
              const isPeri =
                slot.role === "pre_workout" || slot.role === "post_workout";

              return (
                <div key={slot.id} className="w-full shrink-0">
                  <div
                    className={`bitalyze-card px-3.5 py-3 transition-colors ${
                      upNextSlotId === slot.id ? "border-white/25" : ""
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="shrink-0 rounded-lg bg-white/8 px-2 py-0.5 text-[11px] font-bold text-white tabular-nums">
                          {formatTime12h(slot.time)}
                        </span>
                        <h3 className="truncate text-sm font-bold text-white">
                          {slot.label}
                        </h3>
                        {upNextSlotId === slot.id ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-[#0A0C0B]">
                            <span>Up Next</span>
                            {selectedDate === todayKey && (
                              <span className="font-semibold text-[#0A0C0B]/65">
                                · {formatSlotCountdown(slot.time, nowMinutes)}
                              </span>
                            )}
                          </span>
                        ) : isPeri ? (
                          <span className="shrink-0 rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-medium text-[#9EA8A2]">
                            {slot.role === "pre_workout" ? "Fuel" : "Recovery"}
                          </span>
                        ) : null}
                      </div>

                      <p className="shrink-0 text-xs font-bold text-white tabular-nums">
                        {slotConsumed.calories}
                      <span className="font-normal text-[#6D7771]">
                        {" "}
                        / {slot.target.calories} kcal
                      </span>
                    </p>
                  </div>

                  {/* Per-slot P/C/F/Fib Animated Liquid Water Gauges */}
                  <div className="mt-2 grid grid-cols-4 gap-1.5 text-[10px] tabular-nums">
                    {[
                      {
                        key: "P",
                        val: slotConsumed.protein,
                        target: slot.target.protein,
                        pct: pPct,
                        color: "#34C77B",
                      },
                      {
                        key: "C",
                        val: slotConsumed.carbs,
                        target: slot.target.carbs,
                        pct: cPct,
                        color: "#E5B43B",
                      },
                      {
                        key: "F",
                        val: slotConsumed.fat,
                        target: slot.target.fat,
                        pct: fPct,
                        color: "#E05D5D",
                      },
                      {
                        key: "Fib",
                        val: slotConsumed.fiber,
                        target: slot.target.fiber || 5,
                        pct: fibPct,
                        color: "#9EA856",
                      },
                    ].map((m) => (
                      <div
                        key={m.key}
                        className="relative overflow-hidden rounded-lg bg-[#181C1A] px-1.5 py-2 border border-white/10 shadow-[inset_0_1px_4px_rgba(0,0,0,0.45)]"
                      >
                        {/* Rising Liquid Body (Bottom -> Top) */}
                        {m.pct > 0 && (
                          <div
                            className="pointer-events-none absolute inset-x-0 bottom-0 transition-all duration-700 ease-out"
                            style={{
                              height: `${m.pct >= 100 ? 100 : Math.max(12, m.pct)}%`,
                              backgroundColor: m.color,
                            }}
                          >
                            {/* Animated Dual-Layer Water Surface Wave (active slide only to save GPU) */}
                            {m.pct < 100 && isActiveSlide && (
                              <>
                                <svg
                                  viewBox="0 0 240 16"
                                  preserveAspectRatio="none"
                                  className="liquid-wave-back absolute -top-[7px] left-0 h-[9px] w-[200%] opacity-45"
                                  style={{ color: m.color }}
                                >
                                  <path
                                    fill="currentColor"
                                    d="M0,8 Q30,1 60,8 T120,8 T180,8 T240,8 L240,16 L0,16 Z"
                                  />
                                </svg>
                                <svg
                                  viewBox="0 0 240 16"
                                  preserveAspectRatio="none"
                                  className="liquid-wave-front absolute -top-[6px] left-0 h-[8px] w-[200%]"
                                  style={{ color: m.color }}
                                >
                                  <path
                                    fill="currentColor"
                                    d="M0,7 Q30,13 60,7 T120,7 T180,7 T240,7 L240,16 L0,16 Z"
                                  />
                                </svg>
                              </>
                            )}
                          </div>
                        )}

                        {/* Subtle Glass Highlight */}
                        <div className="pointer-events-none absolute inset-x-0 top-0 h-[40%] bg-gradient-to-b from-white/[0.08] to-transparent" />

                        <div className="relative z-10 flex items-center justify-center truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
                          <span className="truncate">
                            <span
                              className="font-extrabold"
                              style={{
                                color: m.pct >= 55 ? "#FFFFFF" : m.color,
                              }}
                            >
                              {m.key}{" "}
                            </span>
                            <span className="text-white font-bold">
                              {m.val}
                            </span>
                            <span
                              className={
                                m.pct >= 55 ? "text-white/90" : "text-white/60"
                              }
                            >
                              /{m.target}g
                            </span>
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Logged foods inside this slot (tap row to edit/scale/move) */}
                  {slotEntries.length > 0 && (
                    <div className="mt-2 space-y-1.5 border-t border-white/6 pt-2">
                      {slotEntries.map((entry) => (
                        <div
                          key={entry.id}
                          onClick={() => onEditFoodEntry(entry)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              onEditFoodEntry(entry);
                            }
                          }}
                          className="flex cursor-pointer items-center justify-between gap-2 rounded-xl bg-white/[0.03] px-2.5 py-1.5 hover:bg-white/[0.07] transition-colors"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {entry.imageUrl ? (
                              <img
                                src={entry.imageUrl}
                                alt={entry.name}
                                className="h-8 w-8 rounded-lg object-cover border border-white/10 shrink-0"
                              />
                            ) : (
                              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/6 text-[#9EA8A2]">
                                <Flame className="h-3.5 w-3.5 text-[#E68A3E]" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="truncate text-xs font-semibold text-white">
                                {entry.name}
                              </p>
                              <p className="text-[11px] text-[#8F9993] tabular-nums">
                                {entry.calories} kcal · {entry.protein}P{" "}
                                {entry.carbs}C {entry.fat}F
                              </p>
                              <p className="mt-0.5 truncate text-[10px] text-[#6D7771] tabular-nums">
                                {slot.label} ({formatTime12h(slot.time)})
                                {entry.loggedAt
                                  ? ` · Logged ${formatLoggedClock(entry.loggedAt)}`
                                  : ""}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const removed = deleteFoodEntry(
                                selectedDate,
                                entry.id
                              );
                              if (removed) {
                                onNotify(`Removed ${removed.name}`, () =>
                                  restoreFoodEntry(selectedDate, removed)
                                );
                              }
                            }}
                            className="p-1 text-[#6D7771] hover:text-[#E05D5D]"
                            aria-label="Remove food entry"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Quick slot actions */}
                  <div className="mt-2 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenScannerForSlot(slot.id)}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white/8 py-1.5 text-xs font-semibold text-white hover:bg-white/12 transition-colors"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      Snap / Log Meal
                    </button>
                    <button
                      type="button"
                      onClick={() => onRequestSlotSuggestions(slot)}
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-transparent px-3 py-1.5 text-xs font-semibold text-[#D7DFDA] hover:bg-white/8 hover:text-white transition-colors"
                    >
                      <Utensils className="h-3.5 w-3.5 text-[#9EA8A2]" />
                      Ideas
                    </button>
                  </div>
                </div>
              </div>
              );
            })}
          </div>
        </div>

        {/* Carousel Dot Indicators */}
        {orderedSlots.length > 1 && (
          <div className="flex items-center justify-center gap-1.5 pt-0.5">
            {orderedSlots.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setActiveSlotIdx(idx)}
                aria-label={`View ${s.label}`}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  idx === safeSlotIdx
                    ? "w-5 bg-white"
                    : "w-1.5 bg-white/20 hover:bg-white/40"
                }`}
              />
            ))}
          </div>
        )}
      </section>

      {/* Hydration & Fast Wave Cards */}
      <section className="anim-view stagger-4 grid grid-cols-2 gap-3">
        {/* Hydration Card (tap card +250mL, tap minus -250mL) */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            const nextMl = log.waterMl + 250;
            const crossedGoal =
              log.waterMl < profile.waterGoalMl && nextMl >= profile.waterGoalMl;
            addWater(selectedDate, 250);
            setWaterSplashKey((k) => k + 1);
            if (crossedGoal) hapticSuccess();
            else hapticTap();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              addWater(selectedDate, 250);
              setWaterSplashKey((k) => k + 1);
              hapticTap();
            }
          }}
          className="bitalyze-card relative cursor-pointer overflow-hidden p-4 pb-6 text-left transition-transform active:scale-[0.97] focus:outline-none"
        >
          {/* One-shot tap ripple (0 idle GPU) */}
          {waterSplashKey > 0 && (
            <span
              key={`rip-${waterSplashKey}`}
              aria-hidden="true"
              className="anim-water-ripple pointer-events-none absolute left-1/2 top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#5CA4F8]/30"
            />
          )}

          {/* Rising water fill (0% -> 100% full card height) */}
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#2E6BBF]/90 via-[#4B89DC]/65 to-[#5CA4F8]/40 transition-[height] duration-500 ease-out"
            style={{
              height: `${waterPct === 0 ? 14 : Math.min(100, Math.max(18, waterPct))}%`,
            }}
          >
            <svg
              key={`wave-${waterSplashKey}`}
              viewBox="0 0 240 12"
              preserveAspectRatio="none"
              className={`absolute -top-2.5 left-0 h-3 w-[200%] fill-[#5CA4F8]/45 ${
                waterSplashKey > 0 ? "anim-water-slosh" : ""
              }`}
            >
              <path d="M0,6 Q30,0 60,6 T120,6 T180,6 T240,6 L240,12 L0,12 Z" />
            </svg>
          </div>

          <div className="relative z-10">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-bold text-white">Hydration</p>
              {log.waterMl > 0 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    addWater(selectedDate, -250);
                    setWaterSplashKey((k) => k + 1);
                    hapticLight();
                  }}
                  aria-label="Subtract 250 mL water"
                  className="flex h-6 w-6 items-center justify-center rounded-full bg-black/35 text-white/85 hover:bg-black/55 active:scale-90 transition-all"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="mt-2 flex items-baseline gap-1 tabular-nums">
              <AnimatedNumber
                value={log.waterMl}
                className="text-2xl font-bold text-white"
              />
              <span className="text-xs text-white/70">mL</span>
            </div>
            <p className="mt-1 text-[11px] text-white/75">
              {waterPct}% of daily goal · +250mL
            </p>
          </div>
        </div>

        {/* Fast Card */}
        {(() => {
          const fastHours = log.fastingStartedAt
            ? Math.max(
                0,
                (Date.now() - new Date(log.fastingStartedAt).getTime()) / 3600000
              )
            : 0;
          const fastPct = Math.min(100, Math.round((fastHours / 16) * 100));
          return (
            <button
              type="button"
              onClick={() => {
                hapticTap();
                toggleFasting(selectedDate);
              }}
              className="bitalyze-card relative overflow-hidden p-4 pb-6 text-left transition-transform active:scale-[0.97] focus:outline-none"
            >
              <div
                className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#9A6B26]/90 via-[#B88436]/65 to-[#D4A04B]/40 transition-[height] duration-500 ease-out"
                style={{
                  height: `${log.fastingStartedAt ? Math.max(22, fastPct) : 14}%`,
                }}
              >
                <svg
                  viewBox="0 0 200 12"
                  preserveAspectRatio="none"
                  className="absolute -top-2.5 left-0 h-3 w-full fill-[#D4A04B]/40"
                >
                  <path d="M0,6 Q50,0 100,6 T200,6 L200,12 L0,12 Z" />
                </svg>
              </div>

              <div className="relative z-10">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-white">Fast</p>
                  {log.fastingStartedAt && (
                    <span
                      aria-hidden="true"
                      className="anim-live-dot h-2 w-2 rounded-full bg-[#F5C16C]"
                    />
                  )}
                </div>
                <div className="mt-2 tabular-nums">
                  <span className="text-2xl font-bold text-white">
                    {fastElapsed}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-white/75">
                  {log.fastingStartedAt
                    ? "Fasting active · tap to end"
                    : "Tap to start fasting"}
                </p>
              </div>
            </button>
          );
        })()}
      </section>
        </div>
      </div>
    </div>
  );
}
