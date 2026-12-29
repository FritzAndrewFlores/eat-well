import type {
  ActivityLevel,
  BmrFormula,
  FitnessGoal,
  FoodEntry,
  MacroTargets,
  MealRole,
  MealSlot,
  SchedulePreset,
  UserProfile,
} from "@/types/nutrition";

export const GOAL_META: Record<
  FitnessGoal,
  {
    label: string;
    shortLabel: string;
    tdeeMultiplier: number;
    proteinPerKgBw: number;
    proteinPerKgLbm: number;
    fatPerKgBw: number;
    fatCapPerKgBw: number;
    description: string;
    periWorkoutStrategy: string;
  }
> = {
  aggressive_cut: {
    label: "Aggressive Cut",
    shortLabel: "Mini-Cut",
    tdeeMultiplier: 0.78,
    proteinPerKgBw: 2.3,
    proteinPerKgLbm: 2.7,
    fatPerKgBw: 0.7,
    fatCapPerKgBw: 0.8,
    description: "Steeper deficit with very high protein to protect muscle.",
    periWorkoutStrategy:
      "Concentrate 55% of daily carbs immediately pre- and post-workout so training stays strong.",
  },
  cut: {
    label: "Cut (Fat Loss)",
    shortLabel: "Cut",
    tdeeMultiplier: 0.85,
    proteinPerKgBw: 2.1,
    proteinPerKgLbm: 2.5,
    fatPerKgBw: 0.8,
    fatCapPerKgBw: 0.9,
    description: "Sustainable fat loss while preserving lean muscle mass.",
    periWorkoutStrategy:
      "Keep fats low pre-workout and bias carbs around your gym window for energy and recovery.",
  },
  recomp: {
    label: "Body Recomp",
    shortLabel: "Recomp",
    tdeeMultiplier: 0.97,
    proteinPerKgBw: 2.0,
    proteinPerKgLbm: 2.4,
    fatPerKgBw: 0.9,
    fatCapPerKgBw: 1.0,
    description: "Near-maintenance intake to lose fat and build lean tissue simultaneously.",
    periWorkoutStrategy:
      "Evenly spaced high-protein feedings with targeted carbs before and after training.",
  },
  lean_bulk: {
    label: "Lean Bulk",
    shortLabel: "Lean Bulk",
    tdeeMultiplier: 1.1,
    proteinPerKgBw: 1.9,
    proteinPerKgLbm: 2.25,
    fatPerKgBw: 0.9,
    fatCapPerKgBw: 1.0,
    description: "Controlled +10% surplus with capped fats so extra fuel routes to carbs.",
    periWorkoutStrategy:
      "Fuel hard sessions with generous pre-workout carbs and a high-protein/carb post-workout meal.",
  },
  bulk: {
    label: "Bulk (Mass Gain)",
    shortLabel: "Bulk",
    tdeeMultiplier: 1.18,
    proteinPerKgBw: 1.85,
    proteinPerKgLbm: 2.15,
    fatPerKgBw: 1.0,
    fatCapPerKgBw: 1.1,
    description: "Higher surplus for rapid strength and size progression.",
    periWorkoutStrategy:
      "High carb availability across every meal with peak fueling around your workout.",
  },
};

export const ACTIVITY_MULTIPLIERS: Record<ActivityLevel, number> = {
  sedentary: 1.25,
  light: 1.4,
  moderate: 1.55,
  active: 1.72,
  athlete: 1.88,
};

export function isValidBodyFatPct(bf?: number | null): bf is number {
  return (
    typeof bf === "number" &&
    Number.isFinite(bf) &&
    bf >= 4 &&
    bf <= 60
  );
}

export interface DetailedMacroComputation {
  formula: BmrFormula;
  formulaLabel: string;
  bmr: number;
  tdee: number;
  lbmKg: number | null;
  fatFloorG: number;
  average: MacroTargets;
  trainingDay: MacroTargets;
  restDay: MacroTargets;
  weeklyAverageCalories: number;
}

/**
 * Largest Remainder (Hamilton) percentage split so rounded percentages
 * ALWAYS sum to exactly 100% (proteinPct + carbsPct + fatPct === 100).
 */
export function calculateMacroPercentages(targets: Pick<MacroTargets, "protein" | "carbs" | "fat">): {
  proteinPct: number;
  carbsPct: number;
  fatPct: number;
} {
  const pCal = Math.max(0, targets.protein * 4);
  const cCal = Math.max(0, targets.carbs * 4);
  const fCal = Math.max(0, targets.fat * 9);
  const total = pCal + cCal + fCal;
  if (total <= 0) {
    return { proteinPct: 33, carbsPct: 34, fatPct: 33 };
  }

  const quotas = [
    (pCal / total) * 100,
    (cCal / total) * 100,
    (fCal / total) * 100,
  ];
  const floors = quotas.map((q) => Math.floor(q));
  let rem = 100 - (floors[0] + floors[1] + floors[2]);

  const order = quotas
    .map((q, idx) => ({ idx, frac: q - floors[idx] }))
    .sort((a, b) => b.frac - a.frac);

  for (let i = 0; i < rem; i++) {
    floors[order[i % 3].idx] += 1;
  }

  return {
    proteinPct: floors[0],
    carbsPct: floors[1],
    fatPct: floors[2],
  };
}

/**
 * Full Dual-Formula BMR + LBM Protein + Bounded Fat + Carb Residual + Carb Cycling Engine.
 */
export function computeNutritionPlan(params: {
  sex: "male" | "female";
  age: number;
  heightCm: number;
  weightKg: number;
  bodyFatPct?: number | null;
  activityLevel: ActivityLevel;
  goal: FitnessGoal;
  carbCyclingEnabled?: boolean;
  trainingDaysPerWeek?: number;
}): DetailedMacroComputation {
  const {
    sex,
    age,
    heightCm,
    weightKg,
    bodyFatPct,
    activityLevel,
    goal,
    carbCyclingEnabled = false,
    trainingDaysPerWeek = 4,
  } = params;

  const useKatch = isValidBodyFatPct(bodyFatPct);
  const lbmKg = useKatch ? weightKg * (1 - bodyFatPct / 100) : null;

  // 1. Dual-Formula BMR
  const bmr =
    useKatch && lbmKg !== null
      ? 370 + 21.6 * lbmKg
      : 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === "male" ? 5 : -161);

  const tdee = bmr * ACTIVITY_MULTIPLIERS[activityLevel];
  const meta = GOAL_META[goal];

  // Recomp uses 1.00 * TDEE when carb cycling is enabled, 0.97 * TDEE otherwise
  const effectiveMultiplier =
    goal === "recomp" && carbCyclingEnabled ? 1.0 : meta.tdeeMultiplier;
  const targetKcal = Math.max(1200, Math.round(tdee * effectiveMultiplier));

  // 2. Protein (g) — LBM-anchored when BF% is provided, otherwise BW-anchored
  const protein = Math.max(
    45,
    Math.round(
      useKatch && lbmKg !== null
        ? lbmKg * meta.proteinPerKgLbm
        : weightKg * meta.proteinPerKgBw
    )
  );

  // 3. Fat (g) — BW-anchored with hormone-safety floor & goal cap
  const fatFloorG = Math.max(40, Math.round(0.65 * weightKg));
  const rawFat = Math.round(weightKg * meta.fatPerKgBw);
  const fatCapG = Math.max(fatFloorG, Math.floor(weightKg * meta.fatCapPerKgBw));
  const fat = Math.max(fatFloorG, Math.min(rawFat, fatCapG));

  // 4. Carbs (g) — Residual fuel (hard floor 50g)
  const carbs = Math.max(
    50,
    Math.round((targetKcal - (protein * 4 + fat * 9)) / 4)
  );

  // 5. Final 4/4/9 reconciliation (0 kcal discrepancy)
  const calories = protein * 4 + carbs * 4 + fat * 9;
  const fiber = Math.max(25, Math.round((calories / 1000) * 14));
  const average: MacroTargets = { calories, protein, carbs, fat, fiber };

  // 6. Training Day vs. Rest Day Carb Cycling (weekly average calories preserved)
  const tDays = Math.min(6, Math.max(1, Math.round(trainingDaysPerWeek)));
  const rDays = 7 - tDays;

  // Training Day: +12.5% carbs (+10% to +15%), fixed protein, -5g fat (respecting floor & cap)
  const trainFat = Math.max(fatFloorG, Math.min(fatCapG, fat - 5));
  const trainCarbs = Math.max(50, Math.round(carbs * 1.125));
  const trainCalories = protein * 4 + trainCarbs * 4 + trainFat * 9;
  const trainFiber = Math.max(25, Math.round((trainCalories / 1000) * 14));

  // Rest Day: fixed protein, +5g fat for satiety, carbs solved so 7-day weekly average equals `calories`
  const restFat = Math.max(fatFloorG, fat + 5);
  const targetWeeklyCalories = calories * 7;
  const targetRestCalories = (targetWeeklyCalories - tDays * trainCalories) / rDays;
  const solvedRestCarbs = Math.round(
    (targetRestCalories - (protein * 4 + restFat * 9)) / 4
  );
  // Clamp rest carbs within reasonable bounds while keeping >= 50g floor
  const restCarbs = Math.max(50, solvedRestCarbs);
  const restCalories = protein * 4 + restCarbs * 4 + restFat * 9;
  const restFiber = Math.max(25, Math.round((restCalories / 1000) * 14));

  const weeklyAverageCalories = Math.round(
    (tDays * trainCalories + rDays * restCalories) / 7
  );

  return {
    formula: useKatch ? "katch_mcardle" : "mifflin_st_jeor",
    formulaLabel: useKatch ? "Katch-McArdle · LBM" : "Mifflin-St Jeor",
    bmr: Math.round(bmr),
    tdee: Math.round(tdee),
    lbmKg: lbmKg !== null ? Number(lbmKg.toFixed(1)) : null,
    fatFloorG,
    average,
    trainingDay: {
      calories: trainCalories,
      protein,
      carbs: trainCarbs,
      fat: trainFat,
      fiber: trainFiber,
    },
    restDay: {
      calories: restCalories,
      protein,
      carbs: restCarbs,
      fat: restFat,
      fiber: restFiber,
    },
    weeklyAverageCalories,
  };
}

export function calculateDailyTargets(params: {
  sex: "male" | "female";
  age: number;
  heightCm: number;
  weightKg: number;
  bodyFatPct?: number | null;
  activityLevel: ActivityLevel;
  goal: FitnessGoal;
  carbCyclingEnabled?: boolean;
  trainingDaysPerWeek?: number;
}): MacroTargets {
  return computeNutritionPlan(params).average;
}

export function getEffectiveDayTargets(
  profile: UserProfile,
  isRestDay: boolean
): MacroTargets {
  if (!profile.carbCyclingEnabled) {
    return profile.dailyTargets;
  }
  const plan = computeNutritionPlan({
    sex: profile.sex,
    age: profile.age,
    heightCm: profile.heightCm,
    weightKg: profile.weightKg,
    bodyFatPct: profile.bodyFatPct,
    activityLevel: profile.activityLevel,
    goal: profile.goal,
    carbCyclingEnabled: true,
    trainingDaysPerWeek: profile.trainingDaysPerWeek ?? 4,
  });
  return isRestDay ? plan.restDay : plan.trainingDay;
}

export interface RoutineAdvisory {
  id: string;
  tone: "info" | "warn";
  message: string;
}

export interface GoalPaceEstimate {
  weeklyRateKg: number;
  estimatedWeeks: number | null;
  aligned: boolean;
}

export function evaluateRoutineAdvisories(params: {
  sex: "male" | "female";
  weightKg: number;
  goalWeightKg: number;
  bodyFatPct?: number | null;
  goal: FitnessGoal;
  tdee: number;
  averageCalories: number;
}): {
  advisories: RoutineAdvisory[];
  pace: GoalPaceEstimate;
} {
  const {
    sex,
    weightKg,
    goalWeightKg,
    bodyFatPct,
    goal,
    tdee,
    averageCalories,
  } = params;

  const advisories: RoutineAdvisory[] = [];
  const isCut = goal === "aggressive_cut" || goal === "cut";
  const isBulk = goal === "lean_bulk" || goal === "bulk";
  const diffKg = goalWeightKg - weightKg;

  // Daily delta vs TDEE -> weekly kg rate (7,700 kcal ≈ 1 kg)
  const dailyDelta = averageCalories - tdee;
  const weeklyRateKg = Number(((dailyDelta * 7) / 7700).toFixed(2));

  let aligned = true;
  let estimatedWeeks: number | null = null;

  if (isCut && diffKg > 0.25) {
    aligned = false;
    advisories.push({
      id: "goal-weight-mismatch-cut",
      tone: "info",
      message: `Goal weight (${goalWeightKg} kg) is above current weight (${weightKg} kg) while ${GOAL_META[goal].label} is selected.`,
    });
  } else if (isBulk && diffKg < -0.25) {
    aligned = false;
    advisories.push({
      id: "goal-weight-mismatch-bulk",
      tone: "info",
      message: `Goal weight (${goalWeightKg} kg) is below current weight (${weightKg} kg) while ${GOAL_META[goal].label} is selected.`,
    });
  } else if (
    (isCut && diffKg < -0.25 && weeklyRateKg < -0.05) ||
    (isBulk && diffKg > 0.25 && weeklyRateKg > 0.05)
  ) {
    estimatedWeeks = Math.max(
      1,
      Math.round(Math.abs(diffKg) / Math.abs(weeklyRateKg))
    );
  }

  // Body Fat % Guardrails
  if (isValidBodyFatPct(bodyFatPct)) {
    const highBfThreshold = sex === "male" ? 20 : 28;
    const lowBfThreshold = sex === "male" ? 10 : 18;

    if (bodyFatPct >= highBfThreshold && (goal === "bulk" || goal === "lean_bulk")) {
      advisories.push({
        id: "high-bf-bulk",
        tone: "info",
        message: `At ${bodyFatPct}% body fat, consider Cut or Body Recomp first before a surplus to optimize nutrient partitioning.`,
      });
    }

    if (bodyFatPct <= lowBfThreshold && goal === "aggressive_cut") {
      advisories.push({
        id: "low-bf-agg-cut",
        tone: "warn",
        message: `At ${bodyFatPct}% body fat, an Aggressive Cut carries elevated lean-mass loss and recovery risk. Consider a milder Cut or Recomp.`,
      });
    }
  }

  return {
    advisories,
    pace: {
      weeklyRateKg,
      estimatedWeeks,
      aligned,
    },
  };
}

export function timeToMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function minutesToTime(totalMin: number): string {
  const clamped = ((Math.round(totalMin) % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function formatTime12h(t: string): string {
  const [hStr, mStr] = t.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

export function getTodayKey(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function calculateBmi(weightKg: number, heightCm: number): {
  bmi: number;
  label: string;
  color: string;
} {
  const hM = heightCm / 100;
  const bmi = hM > 0 ? Number((weightKg / (hM * hM)).toFixed(1)) : 22;
  if (bmi < 18.5) return { bmi, label: "Under", color: "#60A5FA" };
  if (bmi < 23) return { bmi, label: "Healthy", color: "#34C77B" };
  if (bmi < 25) return { bmi, label: "Over", color: "#E5B43B" };
  return { bmi, label: "High", color: "#E05D5D" };
}

interface SlotWeight {
  label: string;
  timeMin: number;
  role: MealRole;
  pW: number;
  cW: number;
  fW: number;
  tip: string;
}

function allocateMacros(
  total: MacroTargets,
  weights: SlotWeight[]
): MealSlot[] {
  const sumP = weights.reduce((s, w) => s + w.pW, 0) || 1;
  const sumC = weights.reduce((s, w) => s + w.cW, 0) || 1;
  const sumF = weights.reduce((s, w) => s + w.fW, 0) || 1;

  return weights
    .sort((a, b) => a.timeMin - b.timeMin)
    .map((w, idx) => {
      const protein = Math.round((total.protein * w.pW) / sumP);
      const carbs = Math.round((total.carbs * w.cW) / sumC);
      const fat = Math.round((total.fat * w.fW) / sumF);
      const calories = protein * 4 + carbs * 4 + fat * 9;
      const fiber = Math.max(
        3,
        Math.round((total.fiber * w.cW) / sumC)
      );
      return {
        id: `slot-${idx + 1}-${w.role}`,
        label: w.label,
        time: minutesToTime(w.timeMin),
        role: w.role,
        target: { calories, protein, carbs, fat, fiber },
        tip: w.tip,
      };
    });
}

export function generateDeterministicSchedule(params: {
  dailyTargets: MacroTargets;
  goal: FitnessGoal;
  wakeTime: string;
  sleepTime: string;
  isRestDay: boolean;
  gymTime?: string;
}): MealSlot[] {
  const { dailyTargets, goal, wakeTime, sleepTime, isRestDay, gymTime } = params;
  const wake = timeToMinutes(wakeTime);
  const sleep = Math.max(wake + 600, timeToMinutes(sleepTime));

  if (isRestDay || !gymTime) {
    const weights: SlotWeight[] = [
      {
        label: "Breakfast",
        timeMin: wake + 45,
        role: "breakfast",
        pW: 0.25,
        cW: 0.28,
        fW: 0.3,
        tip: "Balanced start with steady protein and healthy fats for recovery.",
      },
      {
        label: "Lunch",
        timeMin: wake + 330,
        role: "lunch",
        pW: 0.3,
        cW: 0.32,
        fW: 0.3,
        tip: "Main midday meal — prioritize whole-food protein and fiber.",
      },
      {
        label: "Afternoon Snack",
        timeMin: wake + 540,
        role: "snack",
        pW: 0.18,
        cW: 0.16,
        fW: 0.15,
        tip: "Keep muscle protein synthesis elevated between lunch and dinner.",
      },
      {
        label: "Dinner",
        timeMin: Math.min(sleep - 150, wake + 720),
        role: "dinner",
        pW: 0.27,
        cW: 0.24,
        fW: 0.25,
        tip: "Satiating evening meal to support overnight recovery.",
      },
    ];
    return allocateMacros(dailyTargets, weights);
  }

  const gym = timeToMinutes(gymTime);
  const goalBias =
    goal === "cut" || goal === "aggressive_cut"
      ? "Keep fats minimal here so calories go to training fuel."
      : "High-glycemic carbs + lean protein to maximize gym performance.";

  // Morning gym (before 10:30 AM)
  if (gym < 630) {
    const preTime = Math.max(wake + 20, gym - 60);
    const postTime = gym + 95;
    const weights: SlotWeight[] = [
      {
        label: "Pre-Workout Fuel",
        timeMin: preTime,
        role: "pre_workout",
        pW: 0.16,
        cW: 0.24,
        fW: 0.08,
        tip: `Quick-digesting carbs + light protein before morning training. ${goalBias}`,
      },
      {
        label: "Post-Workout Breakfast",
        timeMin: postTime,
        role: "post_workout",
        pW: 0.32,
        cW: 0.34,
        fW: 0.18,
        tip: "Primary recovery meal — high protein and carbs to refill glycogen.",
      },
      {
        label: "Lunch",
        timeMin: Math.max(postTime + 210, 780),
        role: "lunch",
        pW: 0.26,
        cW: 0.24,
        fW: 0.38,
        tip: "Sustained energy with balanced carbs, lean protein, and healthy fats.",
      },
      {
        label: "Dinner",
        timeMin: Math.min(sleep - 150, 1140),
        role: "dinner",
        pW: 0.26,
        cW: 0.18,
        fW: 0.36,
        tip: "Slower-digesting protein + veggies to keep you full overnight.",
      },
    ];
    return allocateMacros(dailyTargets, weights);
  }

  // Midday gym (10:30 AM – 2:59 PM)
  if (gym < 900) {
    const preTime = Math.max(wake + 90, gym - 90);
    const postTime = gym + 95;
    const weights: SlotWeight[] = [
      {
        label: "Breakfast",
        timeMin: Math.min(preTime - 120, wake + 45),
        role: "breakfast",
        pW: 0.22,
        cW: 0.18,
        fW: 0.32,
        tip: "Protein-first morning start with steady fats.",
      },
      {
        label: "Pre-Workout Meal",
        timeMin: preTime,
        role: "pre_workout",
        pW: 0.2,
        cW: 0.28,
        fW: 0.1,
        tip: `Easy-to-digest carbs + lean protein 90 min before midday gym. ${goalBias}`,
      },
      {
        label: "Post-Workout Lunch",
        timeMin: postTime,
        role: "post_workout",
        pW: 0.32,
        cW: 0.34,
        fW: 0.18,
        tip: "Biggest recovery plate right after training — hit your protein & carbs.",
      },
      {
        label: "Dinner",
        timeMin: Math.min(sleep - 150, Math.max(postTime + 270, 1140)),
        role: "dinner",
        pW: 0.26,
        cW: 0.2,
        fW: 0.4,
        tip: "Balanced evening meal with healthy fats and lean protein.",
      },
    ];
    return allocateMacros(dailyTargets, weights);
  }

  // Afternoon / Evening gym (3:00 PM onward, e.g., 6:00 PM)
  const preTime = gym - 90;
  const postTime = Math.min(sleep - 90, gym + 95);
  const weights: SlotWeight[] = [
    {
      label: "Breakfast",
      timeMin: wake + 45,
      role: "breakfast",
      pW: 0.22,
      cW: 0.18,
      fW: 0.34,
      tip: "High protein & healthy fats early in the day to keep energy stable.",
    },
    {
      label: "Lunch",
      timeMin: Math.min(preTime - 180, wake + 315),
      role: "lunch",
      pW: 0.24,
      cW: 0.22,
      fW: 0.32,
      tip: "Solid midday fuel with lean ulam, veggies, and moderate rice/carbs.",
    },
    {
      label: "Pre-Workout Fuel",
      timeMin: preTime,
      role: "pre_workout",
      pW: 0.2,
      cW: 0.28,
      fW: 0.1,
      tip: `90 min before gym — prioritize clean carbs & lean protein, low fat. ${goalBias}`,
    },
    {
      label: "Post-Workout Dinner",
      timeMin: postTime,
      role: "post_workout",
      pW: 0.34,
      cW: 0.32,
      fW: 0.24,
      tip: "Peak recovery window — highest protein + carbs to rebuild muscle.",
    },
  ];
  return allocateMacros(dailyTargets, weights);
}

/**
 * Mid-day smart recalculation:
 * Keeps slots that already have logged entries locked, computes remaining daily macros,
 * and redistributes them across the newly timed upcoming slots for the new gym time.
 */
export function recalculateMidDaySchedule(params: {
  dailyTargets: MacroTargets;
  goal: FitnessGoal;
  wakeTime: string;
  sleepTime: string;
  existingSlots: MealSlot[];
  existingEntries: FoodEntry[];
  newIsRestDay: boolean;
  newGymTime?: string;
}): { slots: MealSlot[]; note: string } {
  const {
    dailyTargets,
    goal,
    wakeTime,
    sleepTime,
    existingSlots,
    existingEntries,
    newIsRestDay,
    newGymTime,
  } = params;

  const freshSlots = generateDeterministicSchedule({
    dailyTargets,
    goal,
    wakeTime,
    sleepTime,
    isRestDay: newIsRestDay,
    gymTime: newGymTime,
  });

  if (existingEntries.length === 0) {
    return {
      slots: freshSlots,
      note: newIsRestDay
        ? "Switched today to Rest Day — macros balanced for recovery."
        : `Schedule anchored to ${formatTime12h(newGymTime || "18:00")} gym — peri-workout carbs & protein shifted automatically.`,
    };
  }

  // Keep slots that already have logged entries
  const loggedSlotIds = new Set(existingEntries.map((e) => e.slotId));
  const lockedSlots = existingSlots.filter((s) => loggedSlotIds.has(s.id));

  const consumed = existingEntries.reduce(
    (acc, e) => ({
      calories: acc.calories + e.calories,
      protein: acc.protein + e.protein,
      carbs: acc.carbs + e.carbs,
      fat: acc.fat + e.fat,
      fiber: acc.fiber + e.fiber,
    }),
    { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 }
  );

  const remaining: MacroTargets = {
    calories: Math.max(200, dailyTargets.calories - consumed.calories),
    protein: Math.max(20, dailyTargets.protein - consumed.protein),
    carbs: Math.max(20, dailyTargets.carbs - consumed.carbs),
    fat: Math.max(10, dailyTargets.fat - consumed.fat),
    fiber: Math.max(5, dailyTargets.fiber - consumed.fiber),
  };

  const latestLockedMin = Math.max(
    ...lockedSlots.map((s) => timeToMinutes(s.time))
  );

  // Take fresh slots that come after the latest logged slot (or non-duplicate roles)
  let upcomingFresh = freshSlots.filter(
    (s) => timeToMinutes(s.time) > latestLockedMin + 30
  );
  if (upcomingFresh.length === 0) {
    upcomingFresh = [freshSlots[freshSlots.length - 1]];
  }

  const sumP = upcomingFresh.reduce((s, slot) => s + slot.target.protein, 0) || 1;
  const sumC = upcomingFresh.reduce((s, slot) => s + slot.target.carbs, 0) || 1;
  const sumF = upcomingFresh.reduce((s, slot) => s + slot.target.fat, 0) || 1;

  const redistributed: MealSlot[] = upcomingFresh.map((slot, i) => {
    const protein = Math.round((remaining.protein * slot.target.protein) / sumP);
    const carbs = Math.round((remaining.carbs * slot.target.carbs) / sumC);
    const fat = Math.round((remaining.fat * slot.target.fat) / sumF);
    const fiber = Math.max(3, Math.round((remaining.fiber * slot.target.carbs) / sumC));
    const calories = protein * 4 + carbs * 4 + fat * 9;
    return {
      ...slot,
      id: `recalc-${Date.now()}-${i}-${slot.role}`,
      target: { calories, protein, carbs, fat, fiber },
    };
  });

  const merged = [...lockedSlots, ...redistributed].sort(
    (a, b) => timeToMinutes(a.time) - timeToMinutes(b.time)
  );

  return {
    slots: merged,
    note: `Kept ${lockedSlots.length} logged meal(s) and redistributed ${remaining.calories} kcal (${remaining.protein}g P / ${remaining.carbs}g C / ${remaining.fat}g F) around your ${newIsRestDay ? "Rest Day" : formatTime12h(newGymTime || "18:00") + " gym"}.`,
  };
}

export function buildDefaultPresets(
  _profile: Pick<
    UserProfile,
    "dailyTargets" | "goal" | "wakeTime" | "sleepTime" | "usualGymTime"
  >
): SchedulePreset[] {
  return [];
}

/**
 * Finds the most relevant "Up Next" eating window based on the current local clock:
 * - Prefers the earliest unlogged window whose time is within the last 60 min or upcoming.
 * - Falls back to the first unlogged window, or the window closest to now if all are logged.
 */
export function findUpNextSlotId(
  slots: MealSlot[],
  entries: FoodEntry[],
  nowMinutes?: number
): string | undefined {
  if (slots.length === 0) return undefined;
  const now =
    nowMinutes ??
    (() => {
      const d = new Date();
      return d.getHours() * 60 + d.getMinutes();
    })();

  const loggedSlotIds = new Set(entries.map((e) => e.slotId));
  const unlogged = slots.filter((s) => !loggedSlotIds.has(s.id));

  if (unlogged.length > 0) {
    const activeOrUpcoming = unlogged.find(
      (s) => timeToMinutes(s.time) >= now - 60
    );
    return (activeOrUpcoming || unlogged[0]).id;
  }

  // All windows have entries: pick the one closest to current time
  return [...slots].sort(
    (a, b) =>
      Math.abs(timeToMinutes(a.time) - now) -
      Math.abs(timeToMinutes(b.time) - now)
  )[0]?.id;
}
