"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Trash2, X } from "lucide-react";
import { BottomSheet } from "@/components/BottomSheet";
import { FoodEntry, MealSlot } from "@/types/nutrition";
import { formatTime12h } from "@/lib/nutrition-engine";

interface EditFoodModalProps {
  entry: FoodEntry | null;
  slots: MealSlot[];
  onSave: (
    entryId: string,
    updates: Partial<Omit<FoodEntry, "id">>
  ) => void;
  onDelete: (entryId: string) => void;
  onClose: () => void;
}

const MULTIPLIERS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export function EditFoodModal({
  entry,
  slots,
  onSave,
  onDelete,
  onClose,
}: EditFoodModalProps) {
  const [name, setName] = useState("");
  const [slotId, setSlotId] = useState("");
  const [multiplier, setMultiplier] = useState(1);
  const [calories, setCalories] = useState("");
  const [protein, setProtein] = useState("");
  const [carbs, setCarbs] = useState("");
  const [fat, setFat] = useState("");
  const [fiber, setFiber] = useState("");

  useEffect(() => {
    if (!entry) return;
    setName(entry.name);
    setSlotId(entry.slotId);
    setMultiplier(1);
    setCalories(String(entry.calories));
    setProtein(String(entry.protein));
    setCarbs(String(entry.carbs));
    setFat(String(entry.fat));
    setFiber(String(entry.fiber));
  }, [entry]);

  const lastEntryRef = useRef<FoodEntry | null>(entry);
  if (entry) lastEntryRef.current = entry;
  const activeEntry = entry || lastEntryRef.current;

  const applyMultiplier = (mult: number) => {
    if (!activeEntry) return;
    setMultiplier(mult);
    const p = Math.round(activeEntry.protein * mult);
    const c = Math.round(activeEntry.carbs * mult);
    const f = Math.round(activeEntry.fat * mult);
    const fib = Math.round(activeEntry.fiber * mult);
    const cal = p * 4 + c * 4 + f * 9;
    setProtein(String(p));
    setCarbs(String(c));
    setFat(String(f));
    setFiber(String(fib));
    setCalories(String(cal));
  };

  const handleSave = () => {
    if (!activeEntry) return;
    const p = Math.max(0, Math.round(Number(protein) || 0));
    const c = Math.max(0, Math.round(Number(carbs) || 0));
    const f = Math.max(0, Math.round(Number(fat) || 0));
    const fib = Math.min(c, Math.max(0, Math.round(Number(fiber) || 0)));
    const cal =
      calories.trim() !== ""
        ? Math.max(0, Math.round(Number(calories) || 0))
        : p * 4 + c * 4 + f * 9;

    onSave(activeEntry.id, {
      name: name.trim() || activeEntry.name,
      slotId: slotId || activeEntry.slotId,
      calories: cal,
      protein: p,
      carbs: c,
      fat: f,
      fiber: fib,
    });
    onClose();
  };

  return (
    <BottomSheet
      isOpen={Boolean(entry)}
      onClose={onClose}
      panelClassName="px-5 pb-5 pt-1 max-h-[90dvh] overflow-y-auto space-y-4"
    >
      {activeEntry && (
        <>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">Edit Meal</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/8 text-[#B0BAB4] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full rounded-2xl border border-white/10 bg-[#0A0C0B] px-3.5 py-2.5 text-sm font-semibold text-white focus:border-white/30 focus:outline-none"
        />

        {/* Quick Portion Multiplier */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#8F9993]">Portion</span>
          <div className="flex gap-1">
            {MULTIPLIERS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => applyMultiplier(m)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold tabular-nums transition-colors ${
                  multiplier === m
                    ? "bg-white text-[#0A0C0B]"
                    : "bg-white/8 text-[#B0BAB4] hover:text-white"
                }`}
              >
                {m}×
              </button>
            ))}
          </div>
        </div>

        {/* Unified Nutrition Sheet */}
        <div className="rounded-2xl border border-white/8 bg-[#0A0C0B] divide-y divide-white/[0.06]">
          <label className="flex items-center justify-between px-4 py-3">
            <span className="text-xs font-semibold text-[#9EA8A2]">
              Calories
            </span>
            <div className="flex items-baseline gap-1.5">
              <input
                type="number"
                inputMode="numeric"
                value={calories}
                onChange={(e) => setCalories(e.target.value)}
                className="w-24 bg-transparent text-right text-xl font-bold text-white focus:outline-none tabular-nums"
              />
              <span className="text-xs text-[#6D7771]">kcal</span>
            </div>
          </label>

          {[
            { label: "Protein", dot: "#34C77B", val: protein, set: setProtein },
            { label: "Carbs", dot: "#E5B43B", val: carbs, set: setCarbs },
            { label: "Fat", dot: "#E05D5D", val: fat, set: setFat },
            { label: "Fiber", dot: "#9EA856", val: fiber, set: setFiber },
          ].map((row) => (
            <label
              key={row.label}
              className="flex items-center justify-between px-4 py-2.5"
            >
              <span className="flex items-center gap-2 text-xs font-medium text-[#D7DFDA]">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: row.dot }}
                />
                {row.label}
              </span>
              <div className="flex items-baseline gap-1">
                <input
                  type="number"
                  inputMode="decimal"
                  value={row.val}
                  onChange={(e) => row.set(e.target.value)}
                  className="w-20 bg-transparent text-right text-sm font-bold text-white focus:outline-none tabular-nums"
                />
                <span className="text-xs text-[#6D7771]">g</span>
              </div>
            </label>
          ))}
        </div>

        {/* Move to Another Eating Window */}
        <div>
          <p className="mb-2 text-[11px] font-semibold text-[#8F9993]">
            Eating Window
          </p>
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {slots.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSlotId(s.id)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                  slotId === s.id
                    ? "bg-white text-[#0A0C0B]"
                    : "border border-white/10 bg-[#0A0C0B] text-[#9EA8A2] hover:text-white"
                }`}
              >
                {formatTime12h(s.time)} · {s.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              onDelete(activeEntry.id);
              onClose();
            }}
            aria-label="Delete meal"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/12 bg-[#0A0C0B] text-[#8F9993] hover:border-[#E05D5D]/50 hover:text-[#E05D5D] transition-colors"
          >
            <Trash2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-white py-3.5 text-sm font-bold text-[#0A0C0B] active:scale-[0.99] transition-transform"
          >
            <Check className="h-4 w-4" />
            Save Changes
          </button>
        </div>
        </>
      )}
    </BottomSheet>
  );
}
