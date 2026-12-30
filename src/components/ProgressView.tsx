"use client";

import { useMemo, useState } from "react";
import { Clock, Plus, Search } from "lucide-react";
import { useEatWellStore } from "@/store/useEatWellStore";
import {
  calculateBmi,
  formatTime12h,
  getTodayKey,
} from "@/lib/nutrition-engine";
import { ConcentricRing } from "./ConcentricRing";

type CalendarMetric = "calories" | "protein" | "carbs" | "fat";
type ProgressTab = "overview" | "body" | "history";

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

function formatHistoryDate(dateKey: string, todayKey: string): string {
  if (dateKey === todayKey) return "Today";
  if (dateKey === getTodayKey(-1)) return "Yesterday";
  const d = new Date(dateKey + "T00:00:00");
  return d.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export function ProgressView() {
  const { profile, dailyLogs, addWeightEntry } =
    useEatWellStore();

  const [activeSubTab, setActiveSubTab] = useState<ProgressTab>("overview");
  const [metric, setMetric] = useState<CalendarMetric>("calories");
  const [range, setRange] = useState<"week" | "last" | "month">("week");
  const [showWeightInput, setShowWeightInput] = useState(false);
  const [weightVal, setWeightVal] = useState(String(profile.weightKg));
  const [historyQuery, setHistoryQuery] = useState("");
  const [showAllHistoryDays, setShowAllHistoryDays] = useState(false);

  const todayKey = getTodayKey();

  // Full Meal History grouped by date (newest first, entries newest first)
  const historyGroups = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    return Object.keys(dailyLogs)
      .sort((a, b) => b.localeCompare(a))
      .map((dateKey) => {
        const log = dailyLogs[dateKey];
        if (!log || !log.entries || log.entries.length === 0) return null;
        const slotMap = new Map(log.slots.map((s) => [s.id, s]));
        const items = [...log.entries]
          .sort((a, b) =>
            (b.loggedAt || "").localeCompare(a.loggedAt || "")
          )
          .map((entry) => {
            const slot = slotMap.get(entry.slotId);
            return {
              entry,
              slotLabel: slot?.label || "Meal",
              slotTime: slot?.time ? formatTime12h(slot.time) : "",
            };
          })
          .filter(
            (item) =>
              !q ||
              item.entry.name.toLowerCase().includes(q) ||
              item.slotLabel.toLowerCase().includes(q)
          );

        if (items.length === 0) return null;
        const totalKcal = items.reduce((s, i) => s + i.entry.calories, 0);
        const totalP = items.reduce((s, i) => s + i.entry.protein, 0);
        const totalC = items.reduce((s, i) => s + i.entry.carbs, 0);
        const totalF = items.reduce((s, i) => s + i.entry.fat, 0);

        return {
          dateKey,
          label: formatHistoryDate(dateKey, todayKey),
          totalKcal,
          totalP,
          totalC,
          totalF,
          items,
        };
      })
      .filter((g): g is NonNullable<typeof g> => g !== null);
  }, [dailyLogs, historyQuery, todayKey]);

  const totalHistoryMeals = useMemo(
    () => historyGroups.reduce((s, g) => s + g.items.length, 0),
    [historyGroups]
  );

  // Compute last 7 days data
  const weekDays = useMemo(() => {
    const labels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const now = new Date();
    const dayOfWeek = (now.getDay() + 6) % 7; // Monday = 0
    const offsetBase = range === "last" ? -7 : 0;

    return labels.map((label, idx) => {
      const diff = idx - dayOfWeek + offsetBase;
      const dateKey = getTodayKey(diff);
      const log = dailyLogs[dateKey];
      const totals = (log?.entries || []).reduce(
        (acc, e) => ({
          calories: acc.calories + e.calories,
          protein: acc.protein + e.protein,
          carbs: acc.carbs + e.carbs,
          fat: acc.fat + e.fat,
        }),
        { calories: 0, protein: 0, carbs: 0, fat: 0 }
      );
      return {
        label,
        dateKey,
        isToday: dateKey === todayKey,
        ...totals,
        waterMl: log?.waterMl || 0,
        workoutCompleted: log?.workoutCompleted || false,
      };
    });
  }, [dailyLogs, range, todayKey]);

  const loggedDays = weekDays.filter((d) => d.calories > 0);
  const divisor = Math.max(1, loggedDays.length);
  const avgCal = Math.round(
    loggedDays.reduce((s, d) => s + d.calories, 0) / divisor
  );
  const avgP = Math.round(
    loggedDays.reduce((s, d) => s + d.protein, 0) / divisor
  );
  const avgC = Math.round(
    loggedDays.reduce((s, d) => s + d.carbs, 0) / divisor
  );
  const avgF = Math.round(loggedDays.reduce((s, d) => s + d.fat, 0) / divisor);
  const avgWaterCups = (
    weekDays.reduce((s, d) => s + d.waterMl, 0) /
    (7 * 250)
  ).toFixed(1);
  const workoutsCount = weekDays.filter((d) => d.workoutCompleted).length;

  // Scores for top 3 rings
  const todayLog = dailyLogs[todayKey];
  const todayCal = (todayLog?.entries || []).reduce((s, e) => s + e.calories, 0);
  const nutritionScore = Math.min(
    1,
    todayCal / Math.max(1, profile.dailyTargets.calories)
  );
  const slotsHit = todayLog
    ? todayLog.slots.filter((sl) =>
        todayLog.entries.some((e) => e.slotId === sl.id)
      ).length / Math.max(1, todayLog.slots.length)
    : 0;
  const paceScore = Math.min(1, (loggedDays.length / 7) * 0.7 + (workoutsCount / 4) * 0.3);

  // Month calendar cells (current month)
  const monthInfo = useMemo(() => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    const monthLabel = now.toLocaleDateString(undefined, {
      month: "long",
      year: "numeric",
    });
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;

    const cells: Array<{ day: number | null; pct: number; isToday: boolean }> =
      [];
    for (let i = 0; i < firstWeekday; i++) {
      cells.push({ day: null, pct: 0, isToday: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${year}-${String(month + 1).padStart(2, "0")}-${String(
        d
      ).padStart(2, "0")}`;
      const log = dailyLogs[key];
      const val = (log?.entries || []).reduce((s, e) => s + e[metric], 0);
      const target =
        metric === "calories"
          ? profile.dailyTargets.calories
          : metric === "protein"
          ? profile.dailyTargets.protein
          : metric === "carbs"
          ? profile.dailyTargets.carbs
          : profile.dailyTargets.fat;
      cells.push({
        day: d,
        pct: Math.min(1, val / Math.max(1, target)),
        isToday: key === todayKey,
      });
    }
    return { monthLabel, cells };
  }, [dailyLogs, metric, profile.dailyTargets, todayKey]);

  // Weight & BMI
  const bmiInfo = calculateBmi(profile.weightKg, profile.heightCm);
  const bmiPct = Math.max(4, Math.min(96, ((bmiInfo.bmi - 15) / 20) * 100));
  const diffToGoal = Number(
    Math.abs(profile.goalWeightKg - profile.weightKg).toFixed(1)
  );
  const totalDelta = Math.abs(profile.goalWeightKg - profile.startWeightKg);
  const progressDelta = Math.abs(profile.weightKg - profile.startWeightKg);
  const weightProgressPct =
    totalDelta > 0 ? Math.min(100, Math.round((progressDelta / totalDelta) * 100)) : 0;

  const metricColor: Record<CalendarMetric, string> = {
    calories: "#E68A3E",
    protein: "#34C77B",
    carbs: "#E5B43B",
    fat: "#E05D5D",
  };

  const handleSaveWeight = () => {
    const parsed = Number(weightVal);
    if (!parsed || parsed < 30 || parsed > 250) return;
    addWeightEntry(Number(parsed.toFixed(1)));
    setShowWeightInput(false);
  };

  return (
    <div className="space-y-5 pb-32">
      <header className="sticky top-0 z-30 -mx-4 space-y-3 border-b border-white/[0.04] bg-[#0A0C0B]/92 px-4 pt-5 pb-3 backdrop-blur-md">
        <h1 className="text-[28px] font-bold tracking-tight text-white">
          Progress
        </h1>
        <div className="grid grid-cols-3 gap-1 rounded-xl border border-white/8 bg-[#141715] p-1">
          {(
            [
              { id: "overview", label: "Overview" },
              { id: "body", label: "Body" },
              { id: "history", label: "History" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSubTab(tab.id)}
              className={`rounded-lg py-1.5 text-xs font-bold transition-colors ${
                activeSubTab === tab.id
                  ? "bg-white text-[#0A0C0B]"
                  : "text-[#8F9993] hover:text-white"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      {activeSubTab === "overview" && (
        <div key="overview" className="anim-view space-y-5">
      {/* Top 3 Concentric Rings (Bitalyze Progress Header) */}
      <section className="grid grid-cols-3 items-center gap-2 py-1">
        <div className="flex flex-col items-center gap-2">
          <span className="text-xs font-semibold text-[#8F9993]">Nutrition</span>
          <ConcentricRing
            size={92}
            progress={nutritionScore}
            accentColor="#22C58B"
          >
            <span className="text-sm font-bold text-white tabular-nums">
              {Math.round(nutritionScore * 100)}%
            </span>
          </ConcentricRing>
        </div>

        <div className="flex flex-col items-center gap-2">
          <span className="text-xs font-bold text-white">Schedule</span>
          <ConcentricRing
            size={122}
            progress={slotsHit}
            accentColor="#34D399"
            secondaryProgress={nutritionScore}
            secondaryColor="#9EA856"
          >
            <span className="text-xl font-bold text-white tabular-nums">
              {Math.round(slotsHit * 100)}%
            </span>
            <span className="text-[10px] text-[#8F9993]">Windows hit</span>
          </ConcentricRing>
        </div>

        <div className="flex flex-col items-center gap-2">
          <span className="text-xs font-semibold text-[#8F9993]">Pace</span>
          <ConcentricRing size={92} progress={paceScore} accentColor="#E68A3E">
            <span className="text-sm font-bold text-white tabular-nums">
              {Math.round(paceScore * 100)}%
            </span>
          </ConcentricRing>
        </div>
      </section>

      {/* Weekly Overview Calendar */}
      <section className="space-y-3 border-t border-white/8 pt-5">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-bold text-white">Weekly Overview</h2>
          <p className="text-xs font-semibold text-[#8F9993]">
            {monthInfo.monthLabel}
          </p>
        </div>

        {/* Sleek 4-Segment Metric Switcher */}
        <div className="grid grid-cols-4 gap-1 rounded-2xl border border-white/8 bg-[#141715] p-1">
          {(
            [
              { id: "calories", label: "Calories" },
              { id: "protein", label: "Protein" },
              { id: "carbs", label: "Carbs" },
              { id: "fat", label: "Fats" },
            ] as const
          ).map((tab) => {
            const active = metric === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMetric(tab.id)}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition-all ${
                  active
                    ? "bg-white text-[#0A0C0B] shadow-sm"
                    : "text-[#8F9993] hover:text-white"
                }`}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: metricColor[tab.id] }}
                />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Day Rings Grid */}
        <div className="grid grid-cols-7 gap-y-3 text-center pt-1">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <span key={d} className="text-[11px] font-medium text-[#6D7771]">
              {d}
            </span>
          ))}
          {monthInfo.cells.map((cell, idx) =>
            cell.day === null ? (
              <div key={idx} />
            ) : (
              <div key={idx} className="flex flex-col items-center gap-1">
                <span
                  className={`text-[11px] tabular-nums ${
                    cell.isToday
                      ? "font-bold text-[#E68A3E]"
                      : "text-[#8F9993]"
                  }`}
                >
                  {cell.day}
                </span>
                <div className="relative h-7 w-7">
                  <svg className="h-7 w-7 -rotate-90" viewBox="0 0 28 28">
                    <circle
                      cx="14"
                      cy="14"
                      r="11"
                      fill="none"
                      stroke={
                        cell.isToday
                          ? "rgba(255,255,255,0.28)"
                          : "rgba(255,255,255,0.09)"
                      }
                      strokeWidth="2.5"
                    />
                    {cell.pct > 0 && (
                      <circle
                        cx="14"
                        cy="14"
                        r="11"
                        fill="none"
                        stroke={metricColor[metric]}
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeDasharray={69.1}
                        strokeDashoffset={69.1 * (1 - cell.pct)}
                      />
                    )}
                  </svg>
                </div>
              </div>
            )
          )}
        </div>
      </section>

      {/* Calories Per Day Bar Chart */}
      <section className="space-y-3 border-t border-white/8 pt-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">Calories per day</h2>
          <span className="text-xs text-[#8F9993]">
            {range === "last" ? "Last week" : "This week"}
          </span>
        </div>

        <div className="bitalyze-card p-4">
          <div className="relative flex h-36 items-end justify-between gap-2 pt-4">
            {/* Goal Line */}
            <div
              className="pointer-events-none absolute inset-x-0 border-t border-dashed border-white/30"
              style={{ bottom: "78%" }}
            />
            {weekDays.map((d) => {
              const maxVal = Math.max(profile.dailyTargets.calories * 1.25, 1);
              const hPct = Math.min(100, Math.round((d.calories / maxVal) * 100));
              return (
                <div
                  key={d.dateKey}
                  className="flex flex-1 flex-col items-center gap-2"
                >
                  <div className="flex h-24 w-full items-end justify-center">
                    <div
                      className="w-4 rounded-t-md transition-all duration-500"
                      style={{
                        height: `${Math.max(d.calories > 0 ? 8 : 2, hPct)}%`,
                        backgroundColor:
                          d.calories > 0 ? "#22C58B" : "rgba(255,255,255,0.08)",
                      }}
                    />
                  </div>
                  <span
                    className={`text-[11px] font-semibold ${
                      d.isToday ? "text-[#34D399]" : "text-[#8F9993]"
                    }`}
                  >
                    {d.label}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="mt-4 space-y-2 border-t border-white/8 pt-3 text-xs tabular-nums">
            <div className="flex justify-between">
              <span className="text-[#8F9993]">Daily average</span>
              <span className="font-bold text-white">
                {avgCal > 0 ? `${avgCal.toLocaleString()} kcal` : "—"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#8F9993]">Goal</span>
              <span className="font-bold text-[#34D399]">
                {profile.dailyTargets.calories.toLocaleString()}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Macro's Average (Direct Bitalyze Strip) */}
      <section className="space-y-3 border-t border-white/8 pt-5">
        <h2 className="text-lg font-bold text-white">Macro&apos;s average</h2>
        <div className="flex gap-2">
          {(
            [
              { id: "week", label: "This week" },
              { id: "last", label: "Last week" },
              { id: "month", label: "1 month" },
            ] as const
          ).map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setRange(r.id)}
              className={`rounded-full px-4 py-1.5 text-xs font-bold transition-colors ${
                range === r.id
                  ? "bg-white text-[#0A0C0B]"
                  : "border border-white/10 bg-[#141715] text-[#8F9993]"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-4 divide-x divide-white/8 rounded-2xl bg-[#141715] border border-white/8 py-4 text-center tabular-nums">
          <div>
            <p className="text-base font-bold text-[#E68A3E]">{avgCal}</p>
            <p className="mt-1 text-[10px] font-semibold text-[#8F9993]">
              CALORIES
            </p>
            <p className="text-[10px] text-[#6D7771]">avg / day</p>
          </div>
          <div>
            <p className="text-base font-bold text-[#34C77B]">{avgP}g</p>
            <p className="mt-1 text-[10px] font-semibold text-[#8F9993]">
              PROTEIN
            </p>
            <p className="text-[10px] text-[#6D7771]">avg / day</p>
          </div>
          <div>
            <p className="text-base font-bold text-[#E5B43B]">{avgC}g</p>
            <p className="mt-1 text-[10px] font-semibold text-[#8F9993]">
              CARBS
            </p>
            <p className="text-[10px] text-[#6D7771]">avg / day</p>
          </div>
          <div>
            <p className="text-base font-bold text-[#E05D5D]">{avgF}g</p>
            <p className="mt-1 text-[10px] font-semibold text-[#8F9993]">
              FATS
            </p>
            <p className="text-[10px] text-[#6D7771]">avg / day</p>
          </div>
        </div>

        <div className="grid grid-cols-2 divide-x divide-white/8 rounded-2xl bg-[#141715] border border-white/8 py-3.5 text-center tabular-nums">
          <div>
            <p className="text-[10px] font-semibold text-[#8F9993]">WATER</p>
            <p className="mt-1 text-base font-bold text-[#5CA4F8]">
              {avgWaterCups}{" "}
              <span className="text-xs font-normal text-[#8F9993]">cups</span>
            </p>
          </div>
          <div>
            <p className="text-[10px] font-semibold text-[#8F9993]">WORKOUTS</p>
            <p className="mt-1 text-base font-bold text-[#34C77B]">
              {workoutsCount}{" "}
              <span className="text-xs font-normal text-[#8F9993]">
                this wk
              </span>
            </p>
          </div>
        </div>
      </section>
        </div>
      )}

      {activeSubTab === "body" && (
        <div key="body" className="anim-view space-y-5">
      {/* Your Journey (Weight Card) */}
      <section className="space-y-4">
        <div>
          <h2 className="text-xl font-bold text-white">Your Journey</h2>
        </div>

        <div className="flex items-end justify-between">
          <div>
            <p className="text-xs text-[#8F9993]">Current weight</p>
            <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
              <span className="text-[40px] font-bold leading-none text-white">
                {profile.weightKg.toFixed(1)}
              </span>
              <span className="text-base text-[#8F9993]">kg</span>
            </div>
          </div>
          <div className="text-right text-xs text-[#8F9993] tabular-nums">
            <p className="font-semibold text-[#B0BAB4]">
              Goal {profile.goalWeightKg.toFixed(1)} kg
            </p>
          </div>
        </div>

        {/* Progress Bar to Goal */}
        <div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-[#22C58B] transition-all"
              style={{ width: `${weightProgressPct}%` }}
            />
          </div>
          <div className="mt-2 flex justify-between text-xs tabular-nums">
            <span className="text-[#8F9993]">{diffToGoal} kg to your goal</span>
            <span className="font-bold text-white">{weightProgressPct}%</span>
          </div>
        </div>

        {/* Starting / Goal / To Goal */}
        <div className="grid grid-cols-3 divide-x divide-white/8 border-y border-white/8 py-3 tabular-nums">
          <div className="pr-2">
            <p className="text-[11px] text-[#8F9993]">Starting</p>
            <p className="mt-1 text-base font-bold text-white">
              {profile.startWeightKg.toFixed(1)}{" "}
              <span className="text-xs font-normal text-[#8F9993]">kg</span>
            </p>
          </div>
          <div className="px-3">
            <p className="text-[11px] text-[#8F9993]">Goal</p>
            <p className="mt-1 text-base font-bold text-white">
              {profile.goalWeightKg.toFixed(1)}{" "}
              <span className="text-xs font-normal text-[#8F9993]">kg</span>
            </p>
          </div>
          <div className="pl-3">
            <p className="text-[11px] text-[#8F9993]">To goal</p>
            <p className="mt-1 text-base font-bold text-white">
              {diffToGoal.toFixed(1)}{" "}
              <span className="text-xs font-normal text-[#8F9993]">kg</span>
            </p>
          </div>
        </div>

        {showWeightInput ? (
          <div className="flex gap-2">
            <input
              type="number"
              step="0.1"
              value={weightVal}
              onChange={(e) => setWeightVal(e.target.value)}
              className="flex-1 rounded-2xl border border-white/15 bg-[#141715] px-4 py-3 text-sm font-bold text-white tabular-nums"
              placeholder="Weight in kg"
            />
            <button
              type="button"
              onClick={handleSaveWeight}
              className="rounded-2xl bg-white px-5 py-3 text-xs font-bold text-[#0A0C0B]"
            >
              Save
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setWeightVal(String(profile.weightKg));
              setShowWeightInput(true);
            }}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-white py-3.5 text-sm font-bold text-[#0A0C0B] active:scale-[0.99] transition-transform"
          >
            <Plus className="h-4 w-4" />
            Update Weight
          </button>
        )}
      </section>

      {/* Your BMI Card */}
      <section className="bitalyze-card p-4 space-y-4">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#7F8B84]">
              Body Mass Index
            </p>
            <div className="mt-1 flex items-baseline gap-2">
              <p className="text-[36px] font-bold leading-none text-white tabular-nums">
                {bmiInfo.bmi}
              </p>
              <span className="text-xs text-[#6D7771]">kg/m²</span>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-semibold text-white">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: bmiInfo.color }}
            />
            {bmiInfo.label}
          </span>
        </div>

        <div className="space-y-2">
          <div className="relative py-2">
            <div
              className="h-2 w-full rounded-full opacity-90"
              style={{
                background:
                  "linear-gradient(90deg, #60A5FA 0%, #34C77B 28%, #34C77B 48%, #E5B43B 62%, #E05D5D 100%)",
              }}
            />
            <div
              className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0A0C0B] bg-white shadow-[0_0_10px_rgba(255,255,255,0.45)] transition-all duration-500"
              style={{ left: `${bmiPct}%` }}
            />
          </div>

          <div className="flex justify-between text-[10px] font-medium text-[#6D7771] tabular-nums">
            <span>15 · Under</span>
            <span>18.5 · Healthy</span>
            <span>23 · Over</span>
            <span>25+</span>
          </div>
        </div>
      </section>
        </div>
      )}

      {activeSubTab === "history" && (
        <div key="history" className="anim-view">
      {/* Meal History Log */}
      <section className="bitalyze-card p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#7F8B84]">
              Food Log Archive
            </p>
            <h2 className="mt-0.5 text-base font-bold text-white">
              Meal History
            </h2>
          </div>
          <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-[#B0BAB4] tabular-nums">
            {totalHistoryMeals} {totalHistoryMeals === 1 ? "meal" : "meals"}
          </span>
        </div>

        {/* Filter past meals */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6D7771]" />
          <input
            type="text"
            value={historyQuery}
            onChange={(e) => setHistoryQuery(e.target.value)}
            placeholder="Search logged meals or schedules..."
            className="w-full rounded-xl border border-white/10 bg-[#0A0C0B] py-2 pl-8 pr-3 text-xs text-white placeholder:text-[#6D7771] focus:border-white/25 focus:outline-none"
          />
        </div>

        {historyGroups.length === 0 ? (
          <p className="rounded-2xl border border-white/6 bg-[#0A0C0B] px-4 py-6 text-center text-xs text-[#6D7771]">
            {historyQuery.trim()
              ? "No logged meals match your search."
              : "No meals logged yet. Logged foods will appear here by date."}
          </p>
        ) : (
          <div className="space-y-4">
            {(showAllHistoryDays
              ? historyGroups
              : historyGroups.slice(0, 5)
            ).map((group) => (
              <div key={group.dateKey} className="space-y-2">
                <div className="flex items-baseline justify-between gap-2 border-b border-white/[0.06] pb-1.5">
                  <span className="text-xs font-bold text-white">
                    {group.label}
                  </span>
                  <span className="text-[11px] text-[#8F9993] tabular-nums">
                    <span className="font-semibold text-[#D7DFDA]">
                      {group.totalKcal.toLocaleString()} kcal
                    </span>{" "}
                    · {group.totalP}P {group.totalC}C {group.totalF}F
                  </span>
                </div>

                <div className="space-y-1.5">
                  {group.items.map(({ entry, slotLabel, slotTime }) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-[#0A0C0B] px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-white">
                          {entry.name}
                        </p>
                        <p className="mt-0.5 flex items-center gap-1 truncate text-[10px] text-[#7F8B84] tabular-nums">
                          <Clock className="h-2.5 w-2.5 shrink-0 text-[#6D7771]" />
                          <span className="truncate">
                            {slotLabel}
                            {slotTime ? ` (${slotTime})` : ""}
                            {entry.loggedAt
                              ? ` · Logged ${formatLoggedClock(entry.loggedAt)}`
                              : ""}
                          </span>
                        </p>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <p className="text-xs font-bold text-white">
                          {entry.calories}{" "}
                          <span className="text-[10px] font-medium text-[#8F9993]">
                            kcal
                          </span>
                        </p>
                        <p className="text-[10px] text-[#8F9993]">
                          {entry.protein}P · {entry.carbs}C · {entry.fat}F
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}

            {historyGroups.length > 5 && (
              <button
                type="button"
                onClick={() => setShowAllHistoryDays((v) => !v)}
                className="w-full rounded-xl border border-white/10 bg-[#0A0C0B] py-2 text-xs font-semibold text-[#B0BAB4] hover:border-white/20 hover:text-white transition-colors"
              >
                {showAllHistoryDays
                  ? "Show recent 5 days"
                  : `Show all ${historyGroups.length} days`}
              </button>
            )}
          </div>
        )}
      </section>
        </div>
      )}
    </div>
  );
}
