import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  ActivityLevel,
  DailyLog,
  FitnessGoal,
  FoodEntry,
  MealSlot,
  SchedulePreset,
  UserProfile,
  WeightEntry,
} from "@/types/nutrition";
import {
  calculateDailyTargets,
  formatTime12h,
  generateDeterministicSchedule,
  getEffectiveDayTargets,
  getTodayKey,
  recalculateMidDaySchedule,
} from "@/lib/nutrition-engine";

interface EatWellState {
  profile: UserProfile;
  presets: SchedulePreset[];
  dailyLogs: Record<string, DailyLog>;
  weightHistory: WeightEntry[];
  geminiApiKey: string;
  syncedUid: string | null;
  lastModifiedAt: number;

  // Actions
  getOrCreateDailyLog: (date: string) => DailyLog;
  completeOnboarding: (input: {
    name: string;
    sex: "male" | "female";
    age: number;
    heightCm: number;
    weightKg: number;
    goalWeightKg: number;
    bodyFatPct?: number | null;
    carbCyclingEnabled?: boolean;
    trainingDaysPerWeek?: number;
    activityLevel: ActivityLevel;
    goal: FitnessGoal;
    wakeTime: string;
    sleepTime: string;
    usualGymTime: string;
    dietaryNotes: string;
    todayIsRestOverride?: boolean;
  }) => void;
  updateGoal: (goal: FitnessGoal, goalWeightKg?: number) => void;
  switchDaySchedule: (params: {
    date: string;
    presetId?: string;
    customGymTime?: string;
    isRestDay?: boolean;
    aiSlots?: MealSlot[];
    aiNote?: string;
  }) => void;
  addPreset: (preset: SchedulePreset) => void;
  deletePreset: (presetId: string) => void;
  addFoodEntry: (
    date: string,
    entry: Omit<FoodEntry, "id" | "loggedAt">
  ) => FoodEntry;
  updateFoodEntry: (
    date: string,
    entryId: string,
    updates: Partial<Omit<FoodEntry, "id">>
  ) => void;
  restoreFoodEntry: (date: string, entry: FoodEntry) => void;
  deleteFoodEntry: (date: string, entryId: string) => FoodEntry | null;
  clearDayEntries: (date: string) => FoodEntry[];
  restoreDayEntries: (date: string, entries: FoodEntry[]) => void;
  addWater: (date: string, deltaMl: number) => void;
  toggleFasting: (date: string) => void;
  toggleWorkoutCompleted: (date: string) => void;
  addWeightEntry: (weightKg: number, date?: string) => void;
  setGeminiApiKey: (key: string) => void;
  setSyncMeta: (uid: string | null, lastModifiedAt: number) => void;
  hydrateFromCloud: (payload: {
    profile?: UserProfile;
    presets?: SchedulePreset[];
    dailyLogs?: Record<string, DailyLog>;
    weightHistory?: WeightEntry[];
    syncedUid?: string | null;
    lastModifiedAt?: number;
  }) => void;
  resetAllData: () => void;
}

const DEFAULT_TARGETS = calculateDailyTargets({
  sex: "male",
  age: 24,
  heightCm: 171,
  weightKg: 65,
  activityLevel: "moderate",
  goal: "lean_bulk",
});

const INITIAL_PROFILE: UserProfile = {
  name: "Athlete",
  sex: "male",
  age: 24,
  heightCm: 171,
  weightKg: 65,
  startWeightKg: 65,
  goalWeightKg: 71.5,
  bodyFatPct: null,
  carbCyclingEnabled: false,
  trainingDaysPerWeek: 4,
  activityLevel: "moderate",
  goal: "lean_bulk",
  wakeTime: "07:00",
  sleepTime: "23:00",
  usualGymTime: "18:00",
  mealsPerDay: 4,
  dietaryNotes: "Filipino home meals, high protein",
  dailyTargets: DEFAULT_TARGETS,
  waterGoalMl: 2500,
  onboarded: true,
};

const INITIAL_PRESETS: SchedulePreset[] = [];

function createEmptyDailyLog(
  date: string,
  presets: SchedulePreset[],
  profile: UserProfile = INITIAL_PROFILE
): DailyLog {
  const defaultPreset = presets.find((p) => p.isDefault) || presets[0];
  if (defaultPreset) {
    return {
      date,
      activePresetId: defaultPreset.id,
      scheduleLabel: defaultPreset.name,
      isRestDay: defaultPreset.isRestDay,
      gymTime: defaultPreset.gymTime,
      slots: defaultPreset.slots,
      entries: [],
      waterMl: 0,
      fastingStartedAt: null,
      workoutCompleted: false,
    };
  }
  const usualGymTime = profile.usualGymTime || "18:00";
  const effectiveTargets = getEffectiveDayTargets(profile, false);
  return {
    date,
    activePresetId: "usual",
    scheduleLabel: `${formatTime12h(usualGymTime)} Gym`,
    isRestDay: false,
    gymTime: usualGymTime,
    slots: generateDeterministicSchedule({
      dailyTargets: effectiveTargets,
      goal: profile.goal,
      wakeTime: profile.wakeTime,
      sleepTime: profile.sleepTime,
      isRestDay: false,
      gymTime: usualGymTime,
    }),
    entries: [],
    waterMl: 0,
    fastingStartedAt: null,
    workoutCompleted: false,
  };
}

export const useEatWellStore = create<EatWellState>()(
  persist(
    (set, get) => ({
      profile: INITIAL_PROFILE,
      presets: INITIAL_PRESETS,
      dailyLogs: {
        [getTodayKey()]: createEmptyDailyLog(getTodayKey(), INITIAL_PRESETS),
      },
      weightHistory: [{ date: getTodayKey(), weightKg: 65.0 }],
      geminiApiKey: "",
      syncedUid: null,
      lastModifiedAt: 0,

      getOrCreateDailyLog: (date) => {
        const state = get();
        if (state.dailyLogs[date]) return state.dailyLogs[date];
        return createEmptyDailyLog(date, state.presets, state.profile);
      },

      completeOnboarding: (input) => {
        const dailyTargets = calculateDailyTargets({
          sex: input.sex,
          age: input.age,
          heightCm: input.heightCm,
          weightKg: input.weightKg,
          bodyFatPct: input.bodyFatPct,
          activityLevel: input.activityLevel,
          goal: input.goal,
          carbCyclingEnabled: input.carbCyclingEnabled,
          trainingDaysPerWeek: input.trainingDaysPerWeek,
        });

        const { todayIsRestOverride, ...profileFields } = input;
        const nextProfile: UserProfile = {
          ...get().profile,
          ...profileFields,
          startWeightKg: get().profile.onboarded
            ? get().profile.startWeightKg
            : input.weightKg,
          dailyTargets,
          waterGoalMl: Math.round(input.weightKg * 38),
          onboarded: true,
        };

        const today = getTodayKey();
        const currentToday = get().dailyLogs[today];
        const todayIsRest =
          todayIsRestOverride !== undefined
            ? todayIsRestOverride
            : currentToday?.isRestDay ?? false;
        const effectiveTodayTargets = getEffectiveDayTargets(
          nextProfile,
          todayIsRest
        );
        const { slots } = recalculateMidDaySchedule({
          dailyTargets: effectiveTodayTargets,
          goal: nextProfile.goal,
          wakeTime: nextProfile.wakeTime,
          sleepTime: nextProfile.sleepTime,
          existingSlots: currentToday?.slots || [],
          existingEntries: currentToday?.entries || [],
          newIsRestDay: todayIsRest,
          newGymTime: todayIsRest
            ? undefined
            : currentToday?.gymTime || nextProfile.usualGymTime,
        });

        const existingHistory = get().weightHistory.filter(
          (w) => w.date !== today
        );
        const nextWeightHistory = [
          ...existingHistory,
          { date: today, weightKg: input.weightKg },
        ].sort((a, b) => a.date.localeCompare(b.date));

        set({
          profile: nextProfile,
          dailyLogs: {
            ...get().dailyLogs,
            [today]: {
              ...(currentToday ||
                createEmptyDailyLog(today, get().presets, nextProfile)),
              isRestDay: todayIsRest,
              gymTime: todayIsRest
                ? undefined
                : currentToday?.gymTime || nextProfile.usualGymTime,
              scheduleLabel: todayIsRest
                ? "Rest Day"
                : `${formatTime12h(
                    currentToday?.gymTime || nextProfile.usualGymTime
                  )} Gym`,
              slots,
            },
          },
          weightHistory: nextWeightHistory,
          lastModifiedAt: Date.now(),
        });
      },

      updateGoal: (goal, goalWeightKg) => {
        const state = get();
        const dailyTargets = calculateDailyTargets({
          sex: state.profile.sex,
          age: state.profile.age,
          heightCm: state.profile.heightCm,
          weightKg: state.profile.weightKg,
          bodyFatPct: state.profile.bodyFatPct,
          activityLevel: state.profile.activityLevel,
          goal,
          carbCyclingEnabled: state.profile.carbCyclingEnabled,
          trainingDaysPerWeek: state.profile.trainingDaysPerWeek,
        });

        const nextProfile: UserProfile = {
          ...state.profile,
          goal,
          goalWeightKg: goalWeightKg ?? state.profile.goalWeightKg,
          dailyTargets,
        };

        const today = getTodayKey();
        const currentToday = state.dailyLogs[today];
        const todayIsRest = currentToday?.isRestDay ?? false;
        const effectiveTodayTargets = getEffectiveDayTargets(
          nextProfile,
          todayIsRest
        );

        const { slots, note } = recalculateMidDaySchedule({
          dailyTargets: effectiveTodayTargets,
          goal,
          wakeTime: nextProfile.wakeTime,
          sleepTime: nextProfile.sleepTime,
          existingSlots: currentToday?.slots || [],
          existingEntries: currentToday?.entries || [],
          newIsRestDay: todayIsRest,
          newGymTime: currentToday?.gymTime || nextProfile.usualGymTime,
        });

        set({
          profile: nextProfile,
          dailyLogs: {
            ...state.dailyLogs,
            [today]: {
              ...(currentToday ||
                createEmptyDailyLog(today, state.presets, nextProfile)),
              slots,
              aiNote: note,
            },
          },
          lastModifiedAt: Date.now(),
        });
      },

      switchDaySchedule: ({
        date,
        presetId,
        customGymTime,
        isRestDay,
        aiSlots,
        aiNote,
      }) => {
        const state = get();
        const existingLog =
          state.dailyLogs[date] || createEmptyDailyLog(date, state.presets);
        const preset = presetId
          ? state.presets.find((p) => p.id === presetId)
          : undefined;

        const targetIsRest = isRestDay ?? preset?.isRestDay ?? false;
        const targetGymTime = targetIsRest
          ? undefined
          : customGymTime || preset?.gymTime || state.profile.usualGymTime;

        const scheduleLabel = preset
          ? preset.name
          : targetIsRest
          ? "Rest & Recovery Day"
          : `${formatTime12h(targetGymTime || "18:00")} Custom Gym`;

        let nextSlots: MealSlot[];
        let note = aiNote;

        if (aiSlots && aiSlots.length > 0) {
          nextSlots = aiSlots;
        } else {
          const recalculated = recalculateMidDaySchedule({
            dailyTargets: getEffectiveDayTargets(state.profile, targetIsRest),
            goal: state.profile.goal,
            wakeTime: state.profile.wakeTime,
            sleepTime: state.profile.sleepTime,
            existingSlots: existingLog.slots,
            existingEntries: existingLog.entries,
            newIsRestDay: targetIsRest,
            newGymTime: targetGymTime,
          });
          nextSlots = recalculated.slots;
          note = note || recalculated.note;
        }

        set({
          dailyLogs: {
            ...state.dailyLogs,
            [date]: {
              ...existingLog,
              activePresetId: preset?.id || "custom",
              scheduleLabel,
              isRestDay: targetIsRest,
              gymTime: targetGymTime,
              slots: nextSlots,
              aiNote: note,
            },
          },
          lastModifiedAt: Date.now(),
        });
      },

      addPreset: (preset) => {
        set((state) => ({
          presets: [...state.presets, preset],
          lastModifiedAt: Date.now(),
        }));
      },

      deletePreset: (presetId) => {
        set((state) => ({
          presets: state.presets.filter((p) => p.id !== presetId),
          lastModifiedAt: Date.now(),
        }));
      },

      addFoodEntry: (date, entry) => {
        const state = get();
        const log =
          state.dailyLogs[date] ||
          createEmptyDailyLog(date, state.presets, state.profile);
        const newEntry: FoodEntry = {
          ...entry,
          id: `food-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          loggedAt: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
        };

        set({
          dailyLogs: {
            ...state.dailyLogs,
            [date]: {
              ...log,
              entries: [...log.entries, newEntry],
            },
          },
          lastModifiedAt: Date.now(),
        });
        return newEntry;
      },

      updateFoodEntry: (date, entryId, updates) => {
        const state = get();
        const log = state.dailyLogs[date];
        if (!log) return;
        set({
          dailyLogs: {
            ...state.dailyLogs,
            [date]: {
              ...log,
              entries: log.entries.map((e) =>
                e.id === entryId ? { ...e, ...updates } : e
              ),
            },
          },
          lastModifiedAt: Date.now(),
        });
      },

      restoreFoodEntry: (date, entry) => {
        const state = get();
        const log =
          state.dailyLogs[date] ||
          createEmptyDailyLog(date, state.presets, state.profile);
        if (log.entries.some((e) => e.id === entry.id)) return;
        set({
          dailyLogs: {
            ...state.dailyLogs,
            [date]: {
              ...log,
              entries: [...log.entries, entry],
            },
          },
          lastModifiedAt: Date.now(),
        });
      },

      deleteFoodEntry: (date, entryId) => {
        const state = get();
        const log = state.dailyLogs[date];
        if (!log) return null;
        const removed = log.entries.find((e) => e.id === entryId) || null;
        set({
          dailyLogs: {
            ...state.dailyLogs,
            [date]: {
              ...log,
              entries: log.entries.filter((e) => e.id !== entryId),
            },
          },
          lastModifiedAt: Date.now(),
        });
        return removed;
      },

      clearDayEntries: (date) => {
        const state = get();
        const log = state.dailyLogs[date];
        if (!log || log.entries.length === 0) return [];
        const removed = [...log.entries];
        set({
          dailyLogs: {
            ...state.dailyLogs,
            [date]: {
              ...log,
              entries: [],
            },
          },
          lastModifiedAt: Date.now(),
        });
        return removed;
      },

      restoreDayEntries: (date, entries) => {
        if (entries.length === 0) return;
        const state = get();
        const log =
          state.dailyLogs[date] || createEmptyDailyLog(date, state.presets, state.profile);
        set({
          dailyLogs: {
            ...state.dailyLogs,
            [date]: {
              ...log,
              entries,
            },
          },
          lastModifiedAt: Date.now(),
        });
      },

      addWater: (date, deltaMl) => {
        const state = get();
        const log =
          state.dailyLogs[date] || createEmptyDailyLog(date, state.presets);
        set({
          dailyLogs: {
            ...state.dailyLogs,
            [date]: {
              ...log,
              waterMl: Math.max(0, log.waterMl + deltaMl),
            },
          },
          lastModifiedAt: Date.now(),
        });
      },

      toggleFasting: (date) => {
        const state = get();
        const log =
          state.dailyLogs[date] || createEmptyDailyLog(date, state.presets);
        set({
          dailyLogs: {
            ...state.dailyLogs,
            [date]: {
              ...log,
              fastingStartedAt: log.fastingStartedAt
                ? null
                : new Date().toISOString(),
            },
          },
          lastModifiedAt: Date.now(),
        });
      },

      toggleWorkoutCompleted: (date) => {
        const state = get();
        const log =
          state.dailyLogs[date] || createEmptyDailyLog(date, state.presets);
        set({
          dailyLogs: {
            ...state.dailyLogs,
            [date]: {
              ...log,
              workoutCompleted: !log.workoutCompleted,
            },
          },
          lastModifiedAt: Date.now(),
        });
      },

      addWeightEntry: (weightKg, date) => {
        const targetDate = date || getTodayKey();
        const state = get();
        const filtered = state.weightHistory.filter(
          (w) => w.date !== targetDate
        );
        const nextHistory = [...filtered, { date: targetDate, weightKg }].sort(
          (a, b) => a.date.localeCompare(b.date)
        );
        const dailyTargets = calculateDailyTargets({
          sex: state.profile.sex,
          age: state.profile.age,
          heightCm: state.profile.heightCm,
          weightKg,
          bodyFatPct: state.profile.bodyFatPct,
          activityLevel: state.profile.activityLevel,
          goal: state.profile.goal,
          carbCyclingEnabled: state.profile.carbCyclingEnabled,
          trainingDaysPerWeek: state.profile.trainingDaysPerWeek,
        });
        set({
          weightHistory: nextHistory,
          profile: {
            ...state.profile,
            weightKg,
            dailyTargets,
          },
          lastModifiedAt: Date.now(),
        });
      },

      setGeminiApiKey: (key) => set({ geminiApiKey: key.trim() }),

      setSyncMeta: (uid, lastModifiedAt) =>
        set({ syncedUid: uid, lastModifiedAt }),

      hydrateFromCloud: (payload) => {
        set((state) => ({
          profile: payload.profile
            ? { ...state.profile, ...payload.profile }
            : state.profile,
          presets: Array.isArray(payload.presets)
            ? payload.presets
            : state.presets,
          dailyLogs:
            payload.dailyLogs && Object.keys(payload.dailyLogs).length > 0
              ? payload.dailyLogs
              : state.dailyLogs,
          weightHistory:
            Array.isArray(payload.weightHistory) &&
            payload.weightHistory.length > 0
              ? payload.weightHistory
              : state.weightHistory,
          syncedUid:
            payload.syncedUid !== undefined ? payload.syncedUid : state.syncedUid,
          lastModifiedAt:
            payload.lastModifiedAt !== undefined
              ? payload.lastModifiedAt
              : state.lastModifiedAt,
        }));
      },

      resetAllData: () => {
        const today = getTodayKey();
        set({
          profile: INITIAL_PROFILE,
          presets: [],
          dailyLogs: { [today]: createEmptyDailyLog(today, [], INITIAL_PROFILE) },
          weightHistory: [{ date: today, weightKg: INITIAL_PROFILE.weightKg }],
          syncedUid: null,
          lastModifiedAt: 0,
        });
      },
    }),
    {
      name: "eat-well-storage-v1",
      version: 2,
      migrate: (persistedState: unknown) => {
        const st = persistedState as Partial<EatWellState> | undefined;
        if (!st) return persistedState as EatWellState;
        const hardcodedIds = new Set([
          "preset-usual",
          "preset-midday",
          "preset-morning",
          "preset-rest",
        ]);
        return {
          ...st,
          presets: (st.presets || []).filter((p) => !hardcodedIds.has(p.id)),
        } as EatWellState;
      },
    }
  )
);
