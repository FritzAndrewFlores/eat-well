"use client";

import { useState } from "react";
import { ArrowLeft, ArrowRight, Check, Clock } from "lucide-react";
import { useEatWellStore } from "@/store/useEatWellStore";
import {
  calculateMacroPercentages,
  computeNutritionPlan,
  GOAL_META,
  isValidBodyFatPct,
} from "@/lib/nutrition-engine";
import { ActivityLevel, FitnessGoal } from "@/types/nutrition";

const GOALS: FitnessGoal[] = [
  "aggressive_cut",
  "cut",
  "recomp",
  "lean_bulk",
  "bulk",
];

interface OnboardingWizardProps {
  displayName?: string;
}

export function OnboardingWizard({ displayName }: OnboardingWizardProps) {
  const { profile, completeOnboarding } = useEatWellStore();
  const [step, setStep] = useState<1 | 2 | 3>(1);

  const [goal, setGoal] = useState<FitnessGoal>(profile.goal);
  const [sex, setSex] = useState<"male" | "female">(profile.sex);
  const [age, setAge] = useState(String(profile.age));
  const [heightCm, setHeightCm] = useState(String(profile.heightCm));
  const [weightKg, setWeightKg] = useState(String(profile.weightKg));
  const [goalWeightKg, setGoalWeightKg] = useState(String(profile.goalWeightKg));
  const [bodyFatStr, setBodyFatStr] = useState("");
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>(
    profile.activityLevel
  );
  const [wakeTime, setWakeTime] = useState(profile.wakeTime);
  const [usualGymTime, setUsualGymTime] = useState(profile.usualGymTime);
  const [sleepTime, setSleepTime] = useState(profile.sleepTime);

  const numAge = Math.max(12, Math.min(100, Number(age) || 24));
  const numHeight = Math.max(100, Math.min(250, Number(heightCm) || 170));
  const numWeight = Math.max(30, Math.min(250, Number(weightKg) || 65));
  const numGoalWeight = Math.max(30, Math.min(250, Number(goalWeightKg) || 68));
  const parsedBf = bodyFatStr.trim() === "" ? null : Number(bodyFatStr);
  const validBf = isValidBodyFatPct(parsedBf) ? parsedBf : null;

  const plan = computeNutritionPlan({
    sex,
    age: numAge,
    heightCm: numHeight,
    weightKg: numWeight,
    bodyFatPct: validBf,
    activityLevel,
    goal,
  });
  const { proteinPct, carbsPct, fatPct } = calculateMacroPercentages(
    plan.average
  );

  const handleFinish = () => {
    completeOnboarding({
      name: displayName || profile.name,
      sex,
      age: numAge,
      heightCm: numHeight,
      weightKg: numWeight,
      goalWeightKg: numGoalWeight,
      bodyFatPct: validBf,
      carbCyclingEnabled: false,
      trainingDaysPerWeek: 4,
      activityLevel,
      goal,
      wakeTime,
      sleepTime,
      usualGymTime,
      dietaryNotes: profile.dietaryNotes,
    });
  };

  return (
    <div className="min-h-dvh bg-[#050606] flex justify-center">
      <main className="flex w-full max-w-[440px] min-h-dvh flex-col justify-between bg-[#0A0C0B] px-5 py-7 sm:border-x sm:border-white/[0.06]">
        <div className="space-y-6">
          {/* Progress Bar */}
          <div className="flex items-center gap-3">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/8 text-[#B0BAB4] hover:text-white"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            ) : (
              <div className="w-8" />
            )}
            <div className="grid flex-1 grid-cols-3 gap-1.5">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className={`h-1 rounded-full transition-colors ${
                    i <= step ? "bg-white" : "bg-white/12"
                  }`}
                />
              ))}
            </div>
            <span className="w-8 text-right text-[11px] font-semibold text-[#7F8B84] tabular-nums">
              {step}/3
            </span>
          </div>

          {/* STEP 1: GOAL */}
          {step === 1 && (
            <div key="ob-1" className="anim-step space-y-4">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-white">
                  What&apos;s your goal?
                </h1>
                <p className="mt-1 text-xs text-[#8F9993]">
                  We&apos;ll tailor your daily macros and peri-workout timing.
                </p>
              </div>
              <div className="space-y-2.5">
                {GOALS.map((g) => {
                  const selected = goal === g;
                  return (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setGoal(g)}
                      className={`flex w-full items-center justify-between rounded-2xl border px-4 py-3.5 text-left transition-all ${
                        selected
                          ? "border-white bg-white text-[#0A0C0B]"
                          : "border-white/10 bg-[#141715] text-white hover:border-white/25"
                      }`}
                    >
                      <span className="text-sm font-bold">
                        {GOAL_META[g].label}
                      </span>
                      {selected && (
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#0A0C0B] text-white">
                          <Check className="h-3 w-3" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* STEP 2: BODY STATS */}
          {step === 2 && (
            <div key="ob-2" className="anim-step space-y-4">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-white">
                  Your body stats
                </h1>
                <p className="mt-1 text-xs text-[#8F9993]">
                  Add optional Body Fat % for LBM-based Katch-McArdle targets.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {(["male", "female"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSex(s)}
                    className={`rounded-2xl py-2.5 text-xs font-bold capitalize ${
                      sex === s
                        ? "bg-white text-[#0A0C0B]"
                        : "border border-white/10 bg-[#141715] text-[#8F9993]"
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-3 gap-2">
                <label className="block">
                  <span className="text-[10px] text-[#8F9993]">Age</span>
                  <input
                    type="number"
                    value={age}
                    onChange={(e) => setAge(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/10 bg-[#141715] px-3 py-2.5 text-sm font-bold text-white tabular-nums focus:border-white/30 focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-[#8F9993]">Height cm</span>
                  <input
                    type="number"
                    step={0.5}
                    value={heightCm}
                    onChange={(e) => setHeightCm(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/10 bg-[#141715] px-3 py-2.5 text-sm font-bold text-white tabular-nums focus:border-white/30 focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-[#8F9993]">Body Fat %</span>
                  <input
                    type="number"
                    step={0.5}
                    placeholder="Optional"
                    value={bodyFatStr}
                    onChange={(e) => setBodyFatStr(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/10 bg-[#141715] px-3 py-2.5 text-sm font-bold text-white placeholder:font-normal placeholder:text-[#5C6560] tabular-nums focus:border-white/30 focus:outline-none"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-[10px] text-[#8F9993]">Weight kg</span>
                  <input
                    type="number"
                    step={0.5}
                    value={weightKg}
                    onChange={(e) => setWeightKg(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/10 bg-[#141715] px-3 py-2.5 text-sm font-bold text-white tabular-nums focus:border-white/30 focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-[#8F9993]">Goal kg</span>
                  <input
                    type="number"
                    step={0.5}
                    value={goalWeightKg}
                    onChange={(e) => setGoalWeightKg(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/10 bg-[#141715] px-3 py-2.5 text-sm font-bold text-white tabular-nums focus:border-white/30 focus:outline-none"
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
                  className="mt-1 w-full rounded-xl border border-white/10 bg-[#141715] px-3 py-3 text-xs font-semibold text-white focus:border-white/30 focus:outline-none"
                >
                  <option value="sedentary">Sedentary (desk job, 1-2x gym)</option>
                  <option value="light">Lightly Active (2-3x gym/wk)</option>
                  <option value="moderate">Moderately Active (3-5x gym/wk)</option>
                  <option value="active">Very Active (5-6x intense gym/wk)</option>
                  <option value="athlete">Athlete (2x/day or physical job)</option>
                </select>
              </label>
            </div>
          )}

          {/* STEP 3: DAILY ROUTINE + PREVIEW */}
          {step === 3 && (
            <div key="ob-3" className="anim-step space-y-4">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-white">
                  Usual gym schedule
                </h1>
                <p className="mt-1 text-xs text-[#8F9993]">
                  You can switch your gym time anytime on any day.
                </p>
              </div>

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
                    className="flex cursor-pointer items-center justify-between rounded-2xl border border-white/10 bg-[#141715] px-4 py-3 hover:border-white/20"
                  >
                    <span className="flex items-center gap-2 text-xs font-medium text-[#B0BAB4]">
                      <Clock className="h-4 w-4 text-[#8F9993]" />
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

              {/* Calculated Target Preview */}
              <div className="bitalyze-card p-4 space-y-3">
                <div className="flex items-baseline justify-between">
                  <div className="flex items-baseline gap-1.5 tabular-nums">
                    <span className="text-3xl font-bold text-white">
                      {plan.average.calories.toLocaleString()}
                    </span>
                    <span className="text-xs text-[#8F9993]">kcal / day</span>
                  </div>
                  <span className="rounded-md border border-white/10 bg-[#0A0C0B] px-2 py-0.5 text-[10px] font-medium text-[#9EA8A2]">
                    {plan.formulaLabel}
                  </span>
                </div>

                <div className="flex h-2 w-full gap-1 overflow-hidden rounded-full">
                  <div
                    className="h-full rounded-full bg-[#34C77B]"
                    style={{ width: `${proteinPct}%` }}
                  />
                  <div
                    className="h-full rounded-full bg-[#E5B43B]"
                    style={{ width: `${carbsPct}%` }}
                  />
                  <div
                    className="h-full rounded-full bg-[#E05D5D]"
                    style={{ width: `${fatPct}%` }}
                  />
                </div>

                <div className="grid grid-cols-3 divide-x divide-white/8 text-xs tabular-nums">
                  <div className="pr-2">
                    <p className="font-bold text-[#34C77B]">
                      {plan.average.protein}g
                    </p>
                    <p className="text-[10px] text-[#8F9993]">
                      Protein · {proteinPct}%
                    </p>
                  </div>
                  <div className="px-3">
                    <p className="font-bold text-[#E5B43B]">
                      {plan.average.carbs}g
                    </p>
                    <p className="text-[10px] text-[#8F9993]">
                      Carbs · {carbsPct}%
                    </p>
                  </div>
                  <div className="pl-3">
                    <p className="font-bold text-[#E05D5D]">
                      {plan.average.fat}g
                    </p>
                    <p className="text-[10px] text-[#8F9993]">
                      Fat · {fatPct}%
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer CTA */}
        <div className="pt-6">
          {step < 3 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-white py-4 text-sm font-bold text-[#0A0C0B] active:scale-[0.99] transition-transform"
            >
              Continue
              <ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinish}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-white py-4 text-sm font-bold text-[#0A0C0B] active:scale-[0.99] transition-transform"
            >
              <Check className="h-4 w-4" />
              Start Tracking
            </button>
          )}
        </div>
      </main>
    </div>
  );
}
