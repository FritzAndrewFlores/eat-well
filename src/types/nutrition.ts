export type FitnessGoal =
  | "aggressive_cut"
  | "cut"
  | "recomp"
  | "lean_bulk"
  | "bulk";

export type ActivityLevel =
  | "sedentary"
  | "light"
  | "moderate"
  | "active"
  | "athlete";

export interface MacroTargets {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
}

export type MealRole =
  | "breakfast"
  | "lunch"
  | "pre_workout"
  | "post_workout"
  | "dinner"
  | "snack";

export interface MealSlot {
  id: string;
  label: string;
  time: string; // 24h "HH:MM"
  role: MealRole;
  target: MacroTargets;
  tip: string;
}

export interface SchedulePreset {
  id: string;
  name: string;
  subtitle: string;
  isDefault?: boolean;
  isRestDay: boolean;
  gymTime?: string; // 24h "HH:MM"
  slots: MealSlot[];
}

export interface FoodItemBreakdown {
  name: string;
  portion: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
}

export interface FoodEntry {
  id: string;
  slotId: string;
  name: string;
  loggedAt: string; // ISO or "HH:MM"
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  items?: FoodItemBreakdown[];
  imageUrl?: string;
  source: "photo" | "text" | "recipe" | "manual";
}

export interface DailyLog {
  date: string; // YYYY-MM-DD
  activePresetId: string;
  scheduleLabel: string;
  isRestDay: boolean;
  gymTime?: string;
  slots: MealSlot[];
  entries: FoodEntry[];
  waterMl: number;
  fastingStartedAt: string | null;
  workoutCompleted: boolean;
  aiNote?: string;
}

export interface WeightEntry {
  date: string; // YYYY-MM-DD
  weightKg: number;
}

export type BmrFormula = "katch_mcardle" | "mifflin_st_jeor";

export type MacroViewMode = "average" | "training" | "rest";

export interface UserProfile {
  name: string;
  sex: "male" | "female";
  age: number;
  heightCm: number;
  weightKg: number;
  startWeightKg: number;
  goalWeightKg: number;
  bodyFatPct?: number | null;
  carbCyclingEnabled?: boolean;
  trainingDaysPerWeek?: number;
  activityLevel: ActivityLevel;
  goal: FitnessGoal;
  wakeTime: string; // "07:00"
  sleepTime: string; // "23:00"
  usualGymTime: string; // "18:00"
  mealsPerDay: number; // 3 | 4 | 5
  dietaryNotes: string;
  dailyTargets: MacroTargets;
  waterGoalMl: number;
  onboarded: boolean;
}

export interface CuratedMeal {
  id: string;
  name: string;
  subtitle: string;
  category: "filipino" | "silog" | "pre_workout" | "post_workout" | "merienda" | "quick";
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  portion: string;
  accentFrom: string;
  accentTo: string;
  emoji: string;
  verified?: boolean;
}

export type AppTab = "today" | "progress" | "schedule" | "meals";
