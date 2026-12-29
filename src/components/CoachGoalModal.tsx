"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Check, Clock, Info, LogOut, RefreshCw, X } from "lucide-react";
import type { User } from "firebase/auth";
import { forceRefreshPwa } from "@/components/PwaUpdatePrompt";
import { useEatWellStore } from "@/store/useEatWellStore";
import {
  calculateMacroPercentages,
  computeNutritionPlan,
  evaluateRoutineAdvisories,
  GOAL_META,
  isValidBodyFatPct,
} from "@/lib/nutrition-engine";
import { ActivityLevel, FitnessGoal, MacroViewMode } from "@/types/nutrition";

interface CoachGoalModalProps {
  isOpen: boolean;
  user?: User | null;
  onSignOut?: () => void;
  onRequestSignIn?: () => void;
  onClose: () => void;
}

const GOALS: FitnessGoal[] = [
  "aggressive_cut",
  "cut",
  "recomp",
  "lean_bulk",
  "bulk",
];

export function CoachGoalModal({
  isOpen,
  user,
  onSignOut,
  onRequestSignIn,
  onClose,
}: CoachGoalModalProps) {
  const { profile, completeOnboarding } = useEatWellStore();

  const [goal, setGoal] = useState<FitnessGoal>(profile.goal);
  const [sex, setSex] = useState<"male" | "female">(profile.sex);
  const [age, setAge] = useState(String(profile.age));
  const [heightCm, setHeightCm] = useState(String(profile.heightCm));
  const [weightKg, setWeightKg] = useState(String(profile.weightKg));
  const [goalWeightKg, setGoalWeightKg] = useState(
    String(profile.goalWeightKg)
  );
  const [bodyFatStr, setBodyFatStr] = useState(
    isValidBodyFatPct(profile.bodyFatPct) ? String(profile.bodyFatPct) : ""
  );
  const [carbCyclingEnabled, setCarbCyclingEnabled] = useState<boolean>(
    Boolean(profile.carbCyclingEnabled)
  );
  const [trainingDaysPerWeek, setTrainingDaysPerWeek] = useState<number>(
    profile.trainingDaysPerWeek ?? 4
  );
  const [viewMode, setViewMode] = useState<MacroViewMode>(
    profile.carbCyclingEnabled ? "training" : "average"
  );
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>(
    profile.activityLevel
  );
  const [wakeTime, setWakeTime] = useState(profile.wakeTime);
  const [sleepTime, setSleepTime] = useState(profile.sleepTime);
  const [usualGymTime, setUsualGymTime] = useState(profile.usualGymTime);
  const [dietaryNotes, setDietaryNotes] = useState(profile.dietaryNotes);

  // Sync local form state when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setGoal(profile.goal);
    setSex(profile.sex);
    setAge(String(profile.age));
    setHeightCm(String(profile.heightCm));
    setWeightKg(String(profile.weightKg));
    setGoalWeightKg(String(profile.goalWeightKg));
    setBodyFatStr(
      isValidBodyFatPct(profile.bodyFatPct) ? String(profile.bodyFatPct) : ""
    );
    setCarbCyclingEnabled(Boolean(profile.carbCyclingEnabled));
    setTrainingDaysPerWeek(profile.trainingDaysPerWeek ?? 4);
    setViewMode(profile.carbCyclingEnabled ? "training" : "average");
    setActivityLevel(profile.activityLevel);
    setWakeTime(profile.wakeTime);
    setSleepTime(profile.sleepTime);
    setUsualGymTime(profile.usualGymTime);
    setDietaryNotes(profile.dietaryNotes);
  }, [isOpen, profile]);

  if (!isOpen) return null;

  const numAge = Math.max(12, Math.min(100, Number(age) || 24));
  const numHeight = Math.max(100, Math.min(250, Number(heightCm) || 170));
  const numWeight = Math.max(30, Math.min(250, Number(weightKg) || 65));
  const numGoalWeight = Math.max(30, Math.min(250, Number(goalWeightKg) || 68));
  const parsedBf = bodyFatStr.trim() === "" ? null : Number(bodyFatStr);
  const validBf = isValidBodyFatPct(parsedBf) ? parsedBf : null;
  const bfOutOfRange =
    bodyFatStr.trim() !== "" &&
    (!Number.isFinite(parsedBf) || (parsedBf as number) < 4 || (parsedBf as number) > 60);

  const plan = computeNutritionPlan({
    sex,
    age: numAge,
    heightCm: numHeight,
    weightKg: numWeight,
    bodyFatPct: validBf,
    activityLevel,
    goal,
    carbCyclingEnabled,
    trainingDaysPerWeek,
  });

  const displayedTargets =
    viewMode === "training"
      ? plan.trainingDay
      : viewMode === "rest"
      ? plan.restDay
      : plan.average;

  const { proteinPct, carbsPct, fatPct } =
    calculateMacroPercentages(displayedTargets);

  const { advisories, pace } = evaluateRoutineAdvisories({
    sex,
    weightKg: numWeight,
    goalWeightKg: numGoalWeight,
    bodyFatPct: validBf,
    goal,
    tdee: plan.tdee,
    averageCalories: plan.average.calories,
  });

  const handleSave = () => {
    completeOnboarding({
      name: profile.name,
      sex,
      age: numAge,
      heightCm: numHeight,
      weightKg: numWeight,
      goalWeightKg: numGoalWeight,
      bodyFatPct: validBf,
      carbCyclingEnabled,
      trainingDaysPerWeek,
      activityLevel,
      goal,
      wakeTime,
      sleepTime,
      usualGymTime,
      dietaryNotes,
    });
    onClose();
  };

  return (
    <div className="anim-backdrop fixed inset-0 z-50 flex items-end justify-center bg-black/80 sm:items-center">
      <div className="anim-sheet w-full max-w-[440px] max-h-[92dvh] overflow-y-auto rounded-t-[30px] sm:rounded-[30px] border border-white/10 bg-[#111412] p-5 shadow-2xl space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">Routine Coach</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/8 text-[#B0BAB4] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Google Account & Cloud Sync Row */}
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/8 bg-[#0A0C0B] px-3.5 py-2.5">
          {user ? (
            <>
              <div className="flex items-center gap-2.5 min-w-0">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || "Account"}
                    referrerPolicy="no-referrer"
                    className="h-8 w-8 rounded-full border border-white/15 shrink-0"
                  />
                ) : (
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-xs font-bold text-white">
                    {(user.displayName || user.email || "U")[0].toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-white">
                    {user.displayName || "Google Account"}
                  </p>
                  <p className="truncate text-[10px] text-[#8F9993]">
                    {user.email} · Cloud synced
                  </p>
                </div>
              </div>
              {onSignOut && (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="flex shrink-0 items-center gap-1 rounded-full border border-white/12 px-2.5 py-1 text-[11px] font-semibold text-[#B0BAB4] hover:border-white/25 hover:text-white"
                >
                  <LogOut className="h-3 w-3" />
                  Sign out
                </button>
              )}
            </>
          ) : (
            <>
              <div className="min-w-0">
                <p className="text-xs font-bold text-white">Offline Mode</p>
                <p className="text-[10px] text-[#8F9993]">
                  Sign in with Google to sync across devices
                </p>
              </div>
              {onRequestSignIn && (
                <button
                  type="button"
                  onClick={onRequestSignIn}
                  className="shrink-0 rounded-full bg-white px-3 py-1.5 text-[11px] font-bold text-[#0A0C0B]"
                >
                  Sign in
                </button>
              )}
            </>
          )}
        </div>

        {/* Sleek Obsidian Daily Target & Carb Cycling Card */}
        <div className="bitalyze-card p-4 space-y-3.5">
          {/* 3-Mode Macro Preview Pill (Daily Average | Training Day | Rest Day) */}
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-white/8 bg-[#0A0C0B] p-1">
            {(
              [
                { id: "average", label: "Daily Avg" },
                { id: "training", label: "Training Day" },
                { id: "rest", label: "Rest Day" },
              ] as const
            ).map((tab) => {
              const active = viewMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setViewMode(tab.id)}
                  className={`rounded-lg py-1.5 text-[11px] font-bold transition-all ${
                    active
                      ? "bg-white text-[#0A0C0B]"
                      : "text-[#8F9993] hover:text-white"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Calorie Hero + Active BMR Formula Badge */}
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-baseline gap-1.5 tabular-nums">
                <span className="text-[32px] font-bold leading-none tracking-tight text-white">
                  {displayedTargets.calories.toLocaleString()}
                </span>
                <span className="text-xs font-medium text-[#8F9993]">
                  kcal / {viewMode === "average" ? "day" : viewMode}
                </span>
              </div>

              {/* Pace / Weekly Avg Subline */}
              <p className="mt-1.5 text-[11px] text-[#8F9993] tabular-nums">
                {viewMode !== "average" ? (
                  <>
                    Weekly avg:{" "}
                    <span className="font-semibold text-[#D7DFDA]">
                      {plan.weeklyAverageCalories.toLocaleString()} kcal
                    </span>{" "}
                    ({trainingDaysPerWeek} train / {7 - trainingDaysPerWeek} rest)
                  </>
                ) : pace.estimatedWeeks !== null ? (
                  <>
                    Pace:{" "}
                    <span className="font-semibold text-[#D7DFDA]">
                      {pace.weeklyRateKg > 0 ? "+" : ""}
                      {pace.weeklyRateKg} kg/wk
                    </span>{" "}
                    · ~{pace.estimatedWeeks} wk
                    {pace.estimatedWeeks === 1 ? "" : "s"} to {numGoalWeight} kg
                  </>
                ) : (
                  <>
                    TDEE {plan.tdee.toLocaleString()} kcal ·{" "}
                    {pace.weeklyRateKg === 0
                      ? "Maintenance pace"
                      : `${pace.weeklyRateKg > 0 ? "+" : ""}${pace.weeklyRateKg} kg/wk`}
                  </>
                )}
              </p>
            </div>

            <div className="flex flex-col items-end gap-1 shrink-0">
              <span className="rounded-full bg-white/8 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                {GOAL_META[goal].shortLabel}
              </span>
              <span
                title={
                  plan.lbmKg
                    ? `Lean Body Mass: ${plan.lbmKg} kg (BMR ${plan.bmr} kcal)`
                    : `BMR ${plan.bmr} kcal`
                }
                className="rounded-md border border-white/10 bg-[#0A0C0B] px-2 py-0.5 text-[10px] font-medium text-[#9EA8A2] tabular-nums"
              >
                {plan.formulaLabel}
                {plan.lbmKg ? ` (${plan.lbmKg}kg)` : ""}
              </span>
            </div>
          </div>

          {/* Proportional Macro Split Bar */}
          <div className="flex h-2 w-full gap-1 overflow-hidden rounded-full">
            <div
              className="h-full rounded-full bg-[#34C77B] transition-all duration-300"
              style={{ width: `${proteinPct}%` }}
            />
            <div
              className="h-full rounded-full bg-[#E5B43B] transition-all duration-300"
              style={{ width: `${carbsPct}%` }}
            />
            <div
              className="h-full rounded-full bg-[#E05D5D] transition-all duration-300"
              style={{ width: `${fatPct}%` }}
            />
          </div>

          {/* 3-Column Macro Stats */}
          <div className="grid grid-cols-3 divide-x divide-white/8 pt-0.5 tabular-nums">
            <div className="pr-2">
              <p className="text-sm font-bold text-[#34C77B]">
                {displayedTargets.protein}g
              </p>
              <p className="text-[10px] text-[#8F9993]">
                Protein · {proteinPct}%
              </p>
            </div>
            <div className="px-3">
              <p className="text-sm font-bold text-[#E5B43B]">
                {displayedTargets.carbs}g
              </p>
              <p className="text-[10px] text-[#8F9993]">Carbs · {carbsPct}%</p>
            </div>
            <div className="pl-3">
              <p className="text-sm font-bold text-[#E05D5D]">
                {displayedTargets.fat}g
              </p>
              <p className="text-[10px] text-[#8F9993]">Fat · {fatPct}%</p>
            </div>
          </div>

          {/* Carb Cycling Activation Row */}
          <div className="flex items-center justify-between gap-2 border-t border-white/8 pt-3">
            <button
              type="button"
              onClick={() => {
                const next = !carbCyclingEnabled;
                setCarbCyclingEnabled(next);
                setViewMode(next ? "training" : "average");
              }}
              className="flex items-center gap-2 text-left"
            >
              <span
                className={`flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${
                  carbCyclingEnabled ? "bg-white" : "bg-white/12"
                }`}
              >
                <span
                  className={`h-4 w-4 rounded-full transition-transform ${
                    carbCyclingEnabled
                      ? "translate-x-4 bg-[#0A0C0B]"
                      : "translate-x-0 bg-[#9EA8A2]"
                  }`}
                />
              </span>
              <span className="text-xs font-semibold text-[#D7DFDA]">
                Auto Carb-Cycle Training / Rest
              </span>
            </button>

            {carbCyclingEnabled && (
              <select
                value={trainingDaysPerWeek}
                onChange={(e) =>
                  setTrainingDaysPerWeek(Number(e.target.value) || 4)
                }
                aria-label="Training days per week"
                className="rounded-lg border border-white/10 bg-[#0A0C0B] px-2 py-1 text-[11px] font-bold text-white tabular-nums focus:outline-none"
              >
                {[3, 4, 5, 6].map((d) => (
                  <option key={d} value={d}>
                    {d}d gym / wk
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Non-Blocking Smart Guardrails (Goal Alignment & Body Fat Advisories) */}
        {(advisories.length > 0 || bfOutOfRange) && (
          <div className="space-y-2">
            {bfOutOfRange && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-[#E5B43B]/35 bg-[#0A0C0B] px-3.5 py-2.5 text-xs text-[#E5B43B]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Body Fat % must be between 4% and 60% (currently falling back
                  to Mifflin-St Jeor).
                </span>
              </div>
            )}
            {advisories.map((adv) => (
              <div
                key={adv.id}
                className={`flex items-start gap-2.5 rounded-2xl border bg-[#0A0C0B] px-3.5 py-2.5 text-xs ${
                  adv.tone === "warn"
                    ? "border-[#E5B43B]/35 text-[#F3D27A]"
                    : "border-white/12 text-[#B0BAB4]"
                }`}
              >
                {adv.tone === "warn" ? (
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E5B43B]" />
                ) : (
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9EA8A2]" />
                )}
                <span>{adv.message}</span>
              </div>
            ))}
          </div>
        )}

        {/* Goal Selector */}
        <div>
          <label className="block mb-2.5 text-xs font-bold text-white">
            Fitness Goal
          </label>
          <div className="grid grid-cols-1 gap-2">
            {GOALS.map((g) => {
              const meta = GOAL_META[g];
              const selected = goal === g;
              return (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGoal(g)}
                  className={`flex items-center justify-between rounded-2xl border px-3.5 py-3 text-left transition-all ${
                    selected
                      ? "border-white bg-white text-[#0A0C0B]"
                      : "border-white/8 bg-[#0A0C0B] text-white hover:bg-[#161917] hover:border-white/20"
                  }`}
                >
                  <p className="text-xs font-bold">{meta.label}</p>
                  {selected && (
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0A0C0B] text-white">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Body Metrics (with Decimal Support & Optional Body Fat %) */}
        <div className="space-y-2.5">
          <label className="block mb-2.5 text-xs font-bold text-white">
            Body Stats
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setSex("male")}
              className={`rounded-xl py-2 text-xs font-semibold ${
                sex === "male"
                  ? "bg-white text-[#0A0C0B]"
                  : "border border-white/10 bg-[#0A0C0B] text-[#8F9993]"
              }`}
            >
              Male
            </button>
            <button
              type="button"
              onClick={() => setSex("female")}
              className={`rounded-xl py-2 text-xs font-semibold ${
                sex === "female"
                  ? "bg-white text-[#0A0C0B]"
                  : "border border-white/10 bg-[#0A0C0B] text-[#8F9993]"
              }`}
            >
              Female
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className="text-[10px] text-[#8F9993]">Age</span>
              <input
                type="number"
                min={12}
                max={100}
                step={1}
                value={age}
                onChange={(e) => setAge(e.target.value)}
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#0A0C0B] px-2.5 py-2 text-xs font-bold text-white tabular-nums focus:border-white/30 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-[10px] text-[#8F9993]">Height cm</span>
              <input
                type="number"
                min={100}
                max={250}
                step={0.5}
                value={heightCm}
                onChange={(e) => setHeightCm(e.target.value)}
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#0A0C0B] px-2.5 py-2 text-xs font-bold text-white tabular-nums focus:border-white/30 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-[10px] text-[#8F9993]">Body Fat %</span>
              <input
                type="number"
                min={4}
                max={60}
                step={0.5}
                placeholder="Optional"
                value={bodyFatStr}
                onChange={(e) => setBodyFatStr(e.target.value)}
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#0A0C0B] px-2.5 py-2 text-xs font-bold text-white placeholder:font-normal placeholder:text-[#5C6560] tabular-nums focus:border-white/30 focus:outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-[10px] text-[#8F9993]">Weight kg</span>
              <input
                type="number"
                min={30}
                max={250}
                step={0.5}
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#0A0C0B] px-2.5 py-2 text-xs font-bold text-white tabular-nums focus:border-white/30 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-[10px] text-[#8F9993]">Goal kg</span>
              <input
                type="number"
                min={30}
                max={250}
                step={0.5}
                value={goalWeightKg}
                onChange={(e) => setGoalWeightKg(e.target.value)}
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#0A0C0B] px-2.5 py-2 text-xs font-bold text-white tabular-nums focus:border-white/30 focus:outline-none"
              />
            </label>
          </div>

          <label className="block">
            <span className="text-[10px] text-[#8F9993]">Activity Level</span>
            <select
              value={activityLevel}
              onChange={(e) =>
                setActivityLevel(e.target.value as ActivityLevel)
              }
              className="mt-1 w-full rounded-xl border border-white/10 bg-[#0A0C0B] px-3 py-2.5 text-xs font-semibold text-white focus:border-white/30 focus:outline-none"
            >
              <option value="sedentary">Sedentary (desk job, 1-2x gym)</option>
              <option value="light">Lightly Active (2-3x gym/wk)</option>
              <option value="moderate">Moderately Active (3-5x gym/wk)</option>
              <option value="active">Very Active (5-6x intense gym/wk)</option>
              <option value="athlete">Athlete (2x/day or physical job)</option>
            </select>
          </label>
        </div>

        {/* Routine & Usual Gym Time */}
        <div>
          <label className="block mb-2.5 text-xs font-bold text-white">
            Usual Daily Schedule
          </label>
          <div className="space-y-2">
            {[
              { label: "Wake Time", val: wakeTime, set: setWakeTime },
              {
                label: "Usual Gym Time",
                val: usualGymTime,
                set: setUsualGymTime,
              },
              { label: "Sleep Time", val: sleepTime, set: setSleepTime },
            ].map((t) => (
              <label
                key={t.label}
                onClick={(e) => {
                  const input = e.currentTarget.querySelector("input");
                  if (input && "showPicker" in input) {
                    try {
                      (input as HTMLInputElement).showPicker();
                    } catch {
                      input.focus();
                    }
                  }
                }}
                className="flex cursor-pointer items-center justify-between rounded-2xl border border-white/10 bg-[#0A0C0B] px-3.5 py-2.5 hover:bg-[#161917] hover:border-white/20 transition-colors"
              >
                <span className="flex items-center gap-2 text-xs font-medium text-[#B0BAB4]">
                  <Clock className="h-3.5 w-3.5 text-[#8F9993]" />
                  {t.label}
                </span>
                <input
                  type="time"
                  value={t.val}
                  onChange={(e) => t.set(e.target.value)}
                  onClick={(e) => e.stopPropagation()}
                  className="cursor-pointer bg-transparent text-sm font-bold text-white focus:outline-none tabular-nums"
                />
              </label>
            ))}
          </div>
        </div>

        {/* Dietary Notes */}
        <label className="block">
          <span className="text-[10px] text-[#8F9993]">
            Dietary Preferences
          </span>
          <input
            type="text"
            value={dietaryNotes}
            onChange={(e) => setDietaryNotes(e.target.value)}
            placeholder="e.g. Filipino home meals, high protein, low dairy"
            className="mt-1 w-full rounded-xl border border-white/10 bg-[#0A0C0B] px-3 py-2 text-xs text-white focus:border-white/30 focus:outline-none"
          />
        </label>

        <button
          type="button"
          onClick={handleSave}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-white py-3.5 text-sm font-bold text-[#0A0C0B]"
        >
          <Check className="h-4 w-4" />
          Apply Goal &amp; Rebuild Schedules
        </button>

        <button
          type="button"
          onClick={() => void forceRefreshPwa()}
          className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-white/[0.08] bg-transparent py-2.5 text-xs font-semibold text-[#8F9993] transition hover:border-white/20 hover:text-white active:scale-[0.98]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh App for Latest Update
        </button>
      </div>
    </div>
  );
}
