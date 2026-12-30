"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, ChevronRight, Database, Search } from "lucide-react";
import { CURATED_MEALS } from "@/data/meals";
import {
  getCachedPhilFctFoods,
  loadPhilFctFoods,
  PHILFCT_COUNT,
  type PhilFctFood,
} from "@/lib/philfct-loader";
import { useEatWellStore } from "@/store/useEatWellStore";
import { SegmentedControl } from "@/components/SegmentedControl";
import { findUpNextSlotId, formatTime12h } from "@/lib/nutrition-engine";
import { CuratedMeal, MealSlot } from "@/types/nutrition";

const GROUP_FILTERS = [
  { id: "all", label: "All (1,542)" },
  { id: "Combination Foods", label: "Mixed Dishes" },
  { id: "Meat and Other", label: "Meat & Poultry" },
  { id: "Finfish", label: "Fish & Seafood" },
  { id: "Cereals", label: "Rice & Bread" },
  { id: "Vegetables", label: "Vegetables" },
  { id: "Fruits", label: "Fruits" },
  { id: "Eggs", label: "Eggs" },
  { id: "Starchy Roots", label: "Roots & Tubers" },
  { id: "Nuts, Dried Beans", label: "Beans & Nuts" },
];

interface MealsViewProps {
  selectedDate: string;
  onRequestNextSlotSuggestions: (slot: MealSlot) => void;
  onNotify: (message: string, onUndo?: () => void) => void;
}

export function MealsView({
  selectedDate,
  onRequestNextSlotSuggestions,
  onNotify,
}: MealsViewProps) {
  const { dailyLogs, addFoodEntry, deleteFoodEntry } = useEatWellStore();
  const [viewMode, setViewMode] = useState<"curated" | "philfct">("curated");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("all");
  const [groupFilter, setGroupFilter] = useState<string>("all");
  const [grams, setGrams] = useState<number>(100);
  const [targetSlotId, setTargetSlotId] = useState<string>("");
  const [justLoggedId, setJustLoggedId] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState<number>(40);

  const log =
    dailyLogs[selectedDate] ||
    useEatWellStore.getState().getOrCreateDailyLog(selectedDate);

  const upNextId = findUpNextSlotId(log.slots, log.entries);
  const activeSlot =
    log.slots.find((s) => s.id === targetSlotId) ||
    log.slots.find((s) => s.id === upNextId) ||
    log.slots[0];

  const filteredCurated = useMemo(() => {
    return CURATED_MEALS.filter((m) => {
      const matchesCat = category === "all" || m.category === category;
      const matchesQuery =
        !query.trim() ||
        m.name.toLowerCase().includes(query.toLowerCase()) ||
        m.subtitle.toLowerCase().includes(query.toLowerCase());
      return matchesCat && matchesQuery;
    });
  }, [category, query]);

  const [philfctFoods, setPhilfctFoods] = useState<PhilFctFood[]>(
    () => getCachedPhilFctFoods() || []
  );

  useEffect(() => {
    if (viewMode !== "philfct" || philfctFoods.length > 0) return;
    let active = true;
    loadPhilFctFoods().then((foods) => {
      if (active) setPhilfctFoods(foods);
    });
    return () => {
      active = false;
    };
  }, [viewMode, philfctFoods.length]);

  const filteredPhilFct = useMemo(() => {
    const q = query.trim().toLowerCase();
    return philfctFoods.filter((item) => {
      const matchesGroup =
        groupFilter === "all" || item.group.startsWith(groupFilter);
      if (!matchesGroup) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.alt.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q)
      );
    });
  }, [philfctFoods, groupFilter, query]);

  const handleQuickLogCurated = (meal: CuratedMeal) => {
    if (!activeSlot) return;
    const created = addFoodEntry(selectedDate, {
      slotId: activeSlot.id,
      name: meal.name,
      calories: meal.calories,
      protein: meal.protein,
      carbs: meal.carbs,
      fat: meal.fat,
      fiber: meal.fiber,
      source: "recipe",
    });
    setJustLoggedId(meal.id);
    setTimeout(() => setJustLoggedId(null), 1100);
    onNotify(`Logged ${meal.name} to ${activeSlot.label}`, () =>
      deleteFoodEntry(selectedDate, created.id)
    );
  };

  const handleQuickLogPhilFct = (item: PhilFctFood) => {
    if (!activeSlot) return;
    const scale = grams / 100;
    const created = addFoodEntry(selectedDate, {
      slotId: activeSlot.id,
      name: `${item.name} (${grams}g)`,
      calories: Math.round(item.kcal * scale),
      protein: Math.round(item.p * scale),
      carbs: Math.round(item.c * scale),
      fat: Math.round(item.f * scale),
      fiber: Math.round(item.fib * scale),
      source: "recipe",
    });
    setJustLoggedId(item.id);
    setTimeout(() => setJustLoggedId(null), 1100);
    onNotify(`Logged ${item.name} (${grams}g) to ${activeSlot.label}`, () =>
      deleteFoodEntry(selectedDate, created.id)
    );
  };

  return (
    <div className="space-y-5 pb-32 sm:pb-8">
      <header className="sticky top-0 z-30 -mx-4 sm:-mx-6 lg:-mx-8 border-b border-white/[0.06] bg-[#0A0C0B]/[0.97] px-4 sm:px-6 lg:px-8 pt-5 pb-3">
        <h1 className="text-[28px] font-bold tracking-tight text-white">
          Meals
        </h1>
      </header>

      {/* Sleek Next-Window Card */}
      {(() => {
        const p = activeSlot?.target.protein || 0;
        const c = activeSlot?.target.carbs || 0;
        const f = activeSlot?.target.fat || 0;
        const totalMacroCal = p * 4 + c * 4 + f * 9 || 1;
        const pPct = Math.round(((p * 4) / totalMacroCal) * 100);
        const cPct = Math.round(((c * 4) / totalMacroCal) * 100);
        const fPct = Math.max(0, 100 - pPct - cPct);

        return (
          <section className="bitalyze-card p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#7F8B84]">
                  Logging to
                </p>
                <h2 className="mt-0.5 truncate text-base font-bold text-white">
                  {activeSlot ? activeSlot.label : "Next Meal"}
                  <span className="ml-1.5 text-xs font-medium text-[#8F9993] tabular-nums">
                    {activeSlot ? formatTime12h(activeSlot.time) : ""}
                  </span>
                </h2>
              </div>
              <button
                type="button"
                onClick={() =>
                  activeSlot && onRequestNextSlotSuggestions(activeSlot)
                }
                className="shrink-0 inline-flex items-center gap-1 rounded-full bg-white px-3.5 py-2 text-xs font-bold text-[#0A0C0B] active:scale-95 transition-transform"
              >
                Suggest
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Calorie + Proportional Macro Bar */}
            <div className="space-y-2">
              <div className="flex items-baseline justify-between tabular-nums">
                <div className="flex items-baseline gap-1">
                  <span className="text-xl font-bold text-white">
                    {activeSlot?.target.calories || 0}
                  </span>
                  <span className="text-[11px] text-[#8F9993]">kcal</span>
                </div>
                <div className="flex items-center gap-2.5 text-xs font-bold">
                  <span className="text-[#34C77B]">{p}g P</span>
                  <span className="text-[#E5B43B]">{c}g C</span>
                  <span className="text-[#E05D5D]">{f}g F</span>
                </div>
              </div>

              <div className="flex h-1.5 w-full gap-1 overflow-hidden rounded-full">
                <div
                  className="h-full rounded-full bg-[#34C77B] transition-all duration-300"
                  style={{ width: `${pPct}%` }}
                />
                <div
                  className="h-full rounded-full bg-[#E5B43B] transition-all duration-300"
                  style={{ width: `${cPct}%` }}
                />
                <div
                  className="h-full rounded-full bg-[#E05D5D] transition-all duration-300"
                  style={{ width: `${fPct}%` }}
                />
              </div>
            </div>

            {/* Monochrome Slot Switcher Pills */}
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
              {log.slots.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setTargetSlotId(s.id)}
                  className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
                    activeSlot?.id === s.id
                      ? "bg-white text-[#0A0C0B]"
                      : "bg-white/[0.06] text-[#9EA8A2] hover:text-white"
                  }`}
                >
                  {formatTime12h(s.time)} · {s.label}
                </button>
              ))}
            </div>
          </section>
        );
      })()}

      {/* Primary Mode Switcher: Curated Pinoy Meals vs Full DOST-FNRI PhilFCT DB */}
      <SegmentedControl
        value={viewMode}
        onChange={setViewMode}
        options={[
          { id: "curated", label: `Pinoy Meals (${CURATED_MEALS.length})` },
          {
            id: "philfct",
            label: `PhilFCT DB (${PHILFCT_COUNT.toLocaleString()})`,
            icon: <Database className="h-3.5 w-3.5 shrink-0" />,
          },
        ]}
      />

      {/* Search Bar */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6D7771]" />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setVisibleCount(40);
          }}
          placeholder={
            viewMode === "philfct" ? "Search foods" : "Search meals"
          }
          className="w-full rounded-full border border-white/10 bg-[#141715] py-3 pl-10 pr-4 text-xs text-white placeholder:text-[#6D7771] focus:border-white/25 focus:outline-none"
        />
      </div>

      {/* CURATED PINOY MEALS VIEW */}
      {viewMode === "curated" && (
        <>
          <div className="flex gap-5 overflow-x-auto no-scrollbar border-b border-white/8 pb-2 text-xs font-bold tracking-wider uppercase">
            {[
              { id: "all", label: "ALL" },
              { id: "filipino", label: "ULAM" },
              { id: "silog", label: "SILOG" },
              { id: "pre_workout", label: "PRE-WORKOUT" },
              { id: "post_workout", label: "POST-WORKOUT" },
              { id: "merienda", label: "MERIENDA" },
              { id: "quick", label: "QUICK" },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setCategory(t.id)}
                className={`relative shrink-0 pb-1.5 transition-colors ${
                  category === t.id ? "text-white" : "text-[#6D7771]"
                }`}
              >
                {t.label}
                {category === t.id && (
                  <span className="absolute inset-x-0 -bottom-2 h-[2px] rounded-full bg-white" />
                )}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {filteredCurated.map((meal) => {
              const logged = justLoggedId === meal.id;
              return (
                <button
                  key={meal.id}
                  type="button"
                  onClick={() => handleQuickLogCurated(meal)}
                  className="bitalyze-card overflow-hidden text-left transition-transform active:scale-[0.98]"
                >
                  <div
                    className="relative flex h-28 items-center justify-center"
                    style={{
                      background: `radial-gradient(circle at 50% 45%, ${meal.accentFrom}, ${meal.accentTo})`,
                    }}
                  >
                    <span className="text-4xl drop-shadow-lg">{meal.emoji}</span>
                    {logged && (
                      <div className="absolute inset-0 flex items-center justify-center bg-[#22C58B]/85 text-[#07150F] font-bold text-xs gap-1">
                        <Check className="h-4 w-4" />
                        Logged!
                      </div>
                    )}
                  </div>
                  <div className="p-3">
                    <h3 className="truncate text-sm font-bold text-white">
                      {meal.name}
                    </h3>
                    <p className="mt-1 text-sm font-bold text-white tabular-nums">
                      {meal.calories}{" "}
                      <span className="text-xs font-normal text-[#8F9993]">
                        kcal
                      </span>
                    </p>
                    <p className="mt-1.5 text-[11px] text-[#B0BAB4] tabular-nums">
                      <span className="font-semibold text-white">
                        {meal.protein}
                      </span>{" "}
                      <span className="text-[#6D7771]">P</span>{" "}
                      <span className="font-semibold text-white">
                        {meal.fat}
                      </span>{" "}
                      <span className="text-[#6D7771]">F</span>{" "}
                      <span className="font-semibold text-white">
                        {meal.carbs}
                      </span>{" "}
                      <span className="text-[#6D7771]">C</span>{" "}
                      <span className="font-semibold text-white">
                        {meal.fiber}
                      </span>{" "}
                      <span className="text-[#6D7771]">Fib</span>
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* OFFICIAL DOST-FNRI PHILFCT DATABASE VIEW (1,542 FILIPINO FOODS) */}
      {viewMode === "philfct" && (
        <div className="space-y-3">
          {/* Serving Gram Selector */}
          <div className="flex items-center justify-between rounded-2xl border border-white/8 bg-[#141715] px-3.5 py-2">
            <span className="text-xs font-medium text-[#8F9993]">
              Serving
            </span>
            <div className="flex gap-1">
              {[50, 100, 150, 200, 250].map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGrams(g)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-bold tabular-nums transition-colors ${
                    grams === g
                      ? "bg-white text-[#0A0C0B]"
                      : "text-[#8F9993] hover:text-white"
                  }`}
                >
                  {g}g
                </button>
              ))}
            </div>
          </div>

          {/* Food Group Filter Pills */}
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {GROUP_FILTERS.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => {
                  setGroupFilter(g.id);
                  setVisibleCount(40);
                }}
                className={`shrink-0 rounded-full px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                  groupFilter === g.id
                    ? "bg-white text-[#0A0C0B]"
                    : "border border-white/10 bg-[#141715] text-[#9EA8A2] hover:text-white"
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>

          {/* Unified Obsidian Food List (2-col grid on landscape & desktop) */}
          <div className="overflow-hidden rounded-2xl border border-white/8 bg-[#141715] divide-y divide-white/[0.06] sm:grid sm:grid-cols-2 sm:gap-2.5 sm:divide-y-0 sm:overflow-visible sm:border-0 sm:bg-transparent">
            {filteredPhilFct.slice(0, visibleCount).map((item) => {
              const scale = grams / 100;
              const kcal = Math.round(item.kcal * scale);
              const p = Math.round(item.p * scale);
              const c = Math.round(item.c * scale);
              const f = Math.round(item.f * scale);
              const logged = justLoggedId === item.id;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleQuickLogPhilFct(item)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-white/[0.04] active:bg-white/[0.06] transition-colors sm:rounded-2xl sm:border sm:border-white/8 sm:bg-[#141715] sm:hover:border-white/20"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-white">
                      {item.name}
                    </p>
                    {item.alt && item.alt !== "N/A" && (
                      <p className="mt-0.5 truncate text-[11px] text-[#7F8B84]">
                        {item.alt}
                      </p>
                    )}
                  </div>

                  {logged ? (
                    <span className="flex shrink-0 items-center gap-1 rounded-full bg-white px-3 py-1 text-[11px] font-bold text-[#0A0C0B]">
                      <Check className="h-3.5 w-3.5" />
                      Logged
                    </span>
                  ) : (
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="text-xs font-bold text-white">
                        {kcal}{" "}
                        <span className="font-normal text-[#6D7771]">kcal</span>
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#7F8B84]">
                        {p}P · {c}C · {f}F
                      </p>
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {visibleCount < filteredPhilFct.length && (
            <button
              type="button"
              onClick={() => setVisibleCount((n) => n + 50)}
              className="w-full rounded-2xl border border-white/10 bg-[#141715] py-3 text-xs font-semibold text-[#D7DFDA] hover:bg-white/[0.06]"
            >
              Load more ({filteredPhilFct.length - visibleCount})
            </button>
          )}
        </div>
      )}
    </div>
  );
}
