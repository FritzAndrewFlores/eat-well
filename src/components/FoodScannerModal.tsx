"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Camera,
  Check,
  ChevronRight,
  ClipboardPaste,
  Database,
  ImagePlus,
  Loader2,
  PenLine,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { BottomSheet } from "@/components/BottomSheet";
import { SegmentedControl } from "@/components/SegmentedControl";
import { useEatWellStore } from "@/store/useEatWellStore";
import { buildAiHeaders } from "@/lib/api-client";
import { parseGeminiMealText } from "@/lib/gemini-parser";
import { formatTime12h } from "@/lib/nutrition-engine";
import { FoodItemBreakdown, MealSlot } from "@/types/nutrition";
import { CURATED_MEALS } from "@/data/meals";
import {
  getCachedPhilFctFoods,
  loadPhilFctFoods,
  type PhilFctFood,
} from "@/lib/philfct-loader";

interface FoodScannerModalProps {
  isOpen: boolean;
  selectedDate: string;
  initialSlotId?: string;
  slots: MealSlot[];
  onNotify: (message: string, onUndo?: () => void) => void;
  onClose: () => void;
}

type Mode = "photo" | "text" | "db" | "manual";

interface AnalyzedDraft {
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  confidenceNote?: string;
  items?: FoodItemBreakdown[];
  imageUrl?: string;
  source: "photo" | "text" | "manual";
}

export function FoodScannerModal({
  isOpen,
  selectedDate,
  initialSlotId,
  slots,
  onNotify,
  onClose,
}: FoodScannerModalProps) {
  const { geminiApiKey, dailyLogs, addFoodEntry, deleteFoodEntry } =
    useEatWellStore();

  const [step, setStep] = useState<"window" | "log">(
    initialSlotId ? "log" : "window"
  );
  const [mode, setMode] = useState<Mode>("photo");
  const [slotId, setSlotId] = useState<string>(
    initialSlotId || slots[0]?.id || ""
  );

  // Photo & AI Text state
  const [note, setNote] = useState("");
  const [textInput, setTextInput] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<AnalyzedDraft | null>(null);
  const [multiplier, setMultiplier] = useState<number>(1);

  // Pinoy DB search state (lazy-loaded on demand)
  const [dbQuery, setDbQuery] = useState("");
  const [dbGrams, setDbGrams] = useState(100);
  const [philfctFoods, setPhilfctFoods] = useState<PhilFctFood[]>(
    () => getCachedPhilFctFoods() || []
  );

  useEffect(() => {
    if (!isOpen || mode !== "db" || philfctFoods.length > 0) return;
    let active = true;
    loadPhilFctFoods().then((foods) => {
      if (active) setPhilfctFoods(foods);
    });
    return () => {
      active = false;
    };
  }, [isOpen, mode, philfctFoods.length]);

  // Manual inputs
  const [manualName, setManualName] = useState("");
  const [manualCal, setManualCal] = useState("");
  const [manualP, setManualP] = useState("");
  const [manualC, setManualC] = useState("");
  const [manualF, setManualF] = useState("");
  const [manualFiber, setManualFiber] = useState("");

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);

  // Sync step & selected slot whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setDraft(null);
    setPreviewUrl(null);
    if (initialSlotId && slots.some((s) => s.id === initialSlotId)) {
      setSlotId(initialSlotId);
      setStep("log");
    } else {
      setStep("window");
    }
  }, [isOpen, initialSlotId, slots]);

  const recentMeals = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{
      name: string;
      calories: number;
      protein: number;
      carbs: number;
      fat: number;
      fiber: number;
    }> = [];
    const dates = Object.keys(dailyLogs).sort().reverse();
    for (const d of dates) {
      const entries = [...(dailyLogs[d]?.entries || [])].reverse();
      for (const e of entries) {
        const key = `${e.name.toLowerCase()}|${e.calories}`;
        if (seen.has(key)) continue;
        seen.add(key);
        list.push({
          name: e.name,
          calories: e.calories,
          protein: e.protein,
          carbs: e.carbs,
          fat: e.fat,
          fiber: e.fiber,
        });
        if (list.length >= 6) return list;
      }
    }
    return list;
  }, [dailyLogs]);

  const curatedMatches = useMemo(() => {
    const q = dbQuery.trim().toLowerCase();
    if (!q) return CURATED_MEALS.slice(0, 8);
    return CURATED_MEALS.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.subtitle.toLowerCase().includes(q)
    ).slice(0, 10);
  }, [dbQuery]);

  const philfctMatches = useMemo(() => {
    const q = dbQuery.trim().toLowerCase();
    if (!q) return philfctFoods.slice(0, 12);
    return philfctFoods.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.alt.toLowerCase().includes(q)
    ).slice(0, 20);
  }, [philfctFoods, dbQuery]);

  const activeSlot =
    slots.find((s) => s.id === slotId) || slots[0];
  const activeSlotId = activeSlot?.id || "";

  const resetAndClose = () => {
    setDraft(null);
    setPreviewUrl(null);
    setTextInput("");
    setNote("");
    setError(null);
    onClose();
  };

  const handleFileSelected = async (file: File) => {
    setError(null);
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = reader.result as string;
      setPreviewUrl(dataUrl);
      setLoading(true);
      try {
        const res = await fetch("/api/ai/scan-food", {
          method: "POST",
          headers: await buildAiHeaders(geminiApiKey),
          body: JSON.stringify({
            imageBase64: dataUrl,
            mimeType: file.type || "image/jpeg",
            note,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Scan failed");
        setMultiplier(1);
        setDraft({
          name: data.name,
          calories: Math.round(data.calories),
          protein: Math.round(data.protein),
          carbs: Math.round(data.carbs),
          fat: Math.round(data.fat),
          fiber: Math.round(data.fiber || 0),
          confidenceNote: data.confidenceNote,
          items: data.items,
          imageUrl: dataUrl,
          source: "photo",
        });
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not scan photo.");
      } finally {
        setLoading(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePasteFromGemini = async () => {
    setError(null);
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        setError("Clipboard is empty. Copy a meal breakdown or link from Gemini first.");
        return;
      }
      const parsed = parseGeminiMealText(clip);
      if (parsed) {
        setMultiplier(1);
        setDraft({
          name: parsed.name,
          calories: parsed.calories,
          protein: parsed.protein,
          carbs: parsed.carbs,
          fat: parsed.fat,
          fiber: parsed.fiber,
          confidenceNote: "Imported from Gemini (0 API calls)",
          source: "photo",
        });
        return;
      }
      // If clipboard had plain meal text without macros, prefill Text tab
      setTextInput(clip.trim());
      setMode("text");
    } catch {
      setMode("text");
      setError("Paste your Gemini meal breakdown into the box below.");
    }
  };

  const handleParseText = async () => {
    if (!textInput.trim()) return;
    setError(null);

    // Local fast path: parse Gemini table, macro line, or Quick-Log URL with 0 API calls
    const localParsed = parseGeminiMealText(textInput);
    if (localParsed) {
      setMultiplier(1);
      setDraft({
        name: localParsed.name,
        calories: localParsed.calories,
        protein: localParsed.protein,
        carbs: localParsed.carbs,
        fat: localParsed.fat,
        fiber: localParsed.fiber,
        confidenceNote: "Parsed from Gemini (0 API calls)",
        source: "text",
      });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/ai/parse-meal", {
        method: "POST",
        headers: await buildAiHeaders(geminiApiKey),
        body: JSON.stringify({ text: textInput }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Parse failed");
      setMultiplier(1);
      setDraft({
        name: data.name,
        calories: Math.round(data.calories),
        protein: Math.round(data.protein),
        carbs: Math.round(data.carbs),
        fat: Math.round(data.fat),
        fiber: Math.round(data.fiber || 0),
        items: data.items,
        source: "text",
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not analyze text.");
    } finally {
      setLoading(false);
    }
  };

  const handleSaveDraft = () => {
    if (!draft || !activeSlotId) return;
    const created = addFoodEntry(selectedDate, {
      slotId: activeSlotId,
      name: draft.name,
      calories: Math.round(draft.calories * multiplier),
      protein: Math.round(draft.protein * multiplier),
      carbs: Math.round(draft.carbs * multiplier),
      fat: Math.round(draft.fat * multiplier),
      fiber: Math.round(draft.fiber * multiplier),
      items: draft.items,
      imageUrl: draft.imageUrl,
      source: draft.source,
    });
    onNotify(`Logged ${created.name} to ${activeSlot?.label || "schedule"}`, () =>
      deleteFoodEntry(selectedDate, created.id)
    );
    resetAndClose();
  };

  const handleSaveManual = () => {
    if (!activeSlotId) return;
    const p = Math.max(0, Number(manualP) || 0);
    const c = Math.max(0, Number(manualC) || 0);
    const f = Math.max(0, Number(manualF) || 0);
    const fib = Math.max(0, Number(manualFiber) || 0);
    const computedCal = p * 4 + c * 4 + f * 9;
    const cal =
      manualCal.trim() !== ""
        ? Math.max(0, Number(manualCal) || 0)
        : computedCal;

    const created = addFoodEntry(selectedDate, {
      slotId: activeSlotId,
      name: manualName.trim() || "Custom Meal",
      calories: cal,
      protein: p,
      carbs: c,
      fat: f,
      fiber: fib,
      source: "manual",
    });
    onNotify(`Logged ${created.name} to ${activeSlot?.label || "schedule"}`, () =>
      deleteFoodEntry(selectedDate, created.id)
    );
    setManualName("");
    setManualCal("");
    setManualP("");
    setManualC("");
    setManualF("");
    setManualFiber("");
    resetAndClose();
  };

  const autoCal =
    (Number(manualP) || 0) * 4 +
    (Number(manualC) || 0) * 4 +
    (Number(manualF) || 0) * 9;

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={resetAndClose}
      panelClassName="px-5 pb-5 pt-1 max-h-[90dvh] overflow-y-auto"
    >
        {/* Header */}
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">
            {step === "window" ? "Select Eating Window" : "Log Food"}
          </h2>
          <button
            type="button"
            onClick={resetAndClose}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/8 text-[#B0BAB4] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* STEP 1: UNIFIED EATING WINDOW PICKER */}
        {step === "window" && (
          <div key="step-window" className="anim-step mt-4 space-y-2">
            {slots.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setSlotId(s.id);
                  setStep("log");
                }}
                className="flex w-full items-center justify-between gap-3 rounded-2xl border border-white/8 bg-[#0A0C0B] px-3.5 py-3 text-left hover:bg-[#161917] hover:border-white/20 active:scale-[0.99] transition-all"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="rounded-lg bg-white/8 px-2 py-0.5 text-[11px] font-bold text-white tabular-nums">
                      {formatTime12h(s.time)}
                    </span>
                    <span className="truncate text-sm font-bold text-white">
                      {s.label}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[#8F9993] tabular-nums">
                    <span className="font-semibold text-[#D7DFDA]">
                      {s.target.calories} kcal
                    </span>
                    <span className="text-white/20">·</span>
                    <span>{s.target.protein}P</span>
                    <span>{s.target.carbs}C</span>
                    <span>{s.target.fat}F</span>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-[#6D7771]" />
              </button>
            ))}
          </div>
        )}

        {/* STEP 2: UNIFIED LOGGING TABS FOR SELECTED WINDOW */}
        {step === "log" && (
          <div key="step-log" className="anim-step">
            {/* Selected Eating Window Banner */}
            <div className="mt-3.5 flex items-center justify-between rounded-2xl border border-white/10 bg-[#0A0C0B] px-3 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    setDraft(null);
                    setStep("window");
                  }}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/8 text-[#B0BAB4] hover:text-white"
                  aria-label="Change eating window"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                </button>
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-white">
                    {activeSlot
                      ? `${formatTime12h(activeSlot.time)} · ${activeSlot.label}`
                      : "Eating Window"}
                  </p>
                  {activeSlot && (
                    <p className="text-[10px] text-[#8F9993] tabular-nums">
                      <span className="font-semibold text-[#D7DFDA]">
                        {activeSlot.target.calories} kcal
                      </span>{" "}
                      · {activeSlot.target.protein}P · {activeSlot.target.carbs}C ·{" "}
                      {activeSlot.target.fat}F
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDraft(null);
                  setStep("window");
                }}
                className="shrink-0 text-[11px] font-semibold text-[#B0BAB4] hover:text-white"
              >
                Change
              </button>
            </div>

            {/* 1-Tap Recent Meals Re-Log Strip */}
            {!draft && recentMeals.length > 0 && (
              <div className="mt-3">
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#7F8B84]">
                  Recent · Tap to Re-Log
                </p>
                <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                  {recentMeals.map((rm, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        if (!activeSlotId) return;
                        const created = addFoodEntry(selectedDate, {
                          slotId: activeSlotId,
                          name: rm.name,
                          calories: rm.calories,
                          protein: rm.protein,
                          carbs: rm.carbs,
                          fat: rm.fat,
                          fiber: rm.fiber,
                          source: "manual",
                        });
                        onNotify(
                          `Re-logged ${rm.name} to ${activeSlot?.label || "schedule"}`,
                          () => deleteFoodEntry(selectedDate, created.id)
                        );
                        resetAndClose();
                      }}
                      className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-[#0A0C0B] px-3 py-1.5 text-[11px] font-medium text-[#D7DFDA] hover:bg-white/10 hover:text-white active:scale-95 transition-all"
                    >
                      <span className="max-w-[120px] truncate">{rm.name}</span>
                      <span className="text-[10px] text-[#7F8B84] tabular-nums">
                        {rm.calories}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 4-Tab Mode Switcher */}
            <SegmentedControl
              value={mode}
              onChange={(id) => {
                setMode(id);
                setDraft(null);
                setError(null);
              }}
              className="mt-3.5 bg-[#0A0C0B] border-white/6"
              options={[
                {
                  id: "photo",
                  label: "Photo",
                  icon: <Camera className="h-3.5 w-3.5 shrink-0" />,
                },
                {
                  id: "text",
                  label: "AI Text",
                  icon: <Sparkles className="h-3.5 w-3.5 shrink-0" />,
                },
                {
                  id: "db",
                  label: "Pinoy DB",
                  icon: <Database className="h-3.5 w-3.5 shrink-0" />,
                },
                {
                  id: "manual",
                  label: "Manual",
                  icon: <PenLine className="h-3.5 w-3.5 shrink-0" />,
                },
              ]}
            />

            {error && (
              <div className="mt-3 rounded-xl border border-[#E05D5D]/35 bg-[#E05D5D]/12 px-3 py-2 text-xs text-[#FCA5A5]">
                {error}
              </div>
            )}

            {/* PHOTO SCAN MODE */}
            {mode === "photo" && !draft && (
              <div className="mt-4 space-y-3">
                {/* Direct Phone Rear Camera Input */}
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleFileSelected(file);
                    e.target.value = "";
                  }}
                />
                {/* Photo Library / File Upload Input */}
                <input
                  ref={uploadInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleFileSelected(file);
                    e.target.value = "";
                  }}
                />

                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Optional hint (e.g. '1 cup rice, chicken adobo')"
                  className="w-full rounded-2xl border border-white/10 bg-[#0A0C0B] px-3.5 py-2.5 text-xs text-white placeholder:text-[#6D7771] focus:border-white/30 focus:outline-none"
                />

                <div className="relative flex w-full flex-col items-center justify-center gap-5 overflow-hidden rounded-[26px] border border-white/10 bg-[#080A09] px-5 py-9 text-center">
                  {/* 4 Camera Viewfinder Corner Brackets */}
                  <span className="pointer-events-none absolute left-4 top-4 h-5 w-5 rounded-tl-md border-l-2 border-t-2 border-white/30" />
                  <span className="pointer-events-none absolute right-4 top-4 h-5 w-5 rounded-tr-md border-r-2 border-t-2 border-white/30" />
                  <span className="pointer-events-none absolute bottom-4 left-4 h-5 w-5 rounded-bl-md border-b-2 border-l-2 border-white/30" />
                  <span className="pointer-events-none absolute bottom-4 right-4 h-5 w-5 rounded-br-md border-b-2 border-r-2 border-white/30" />

                  {loading ? (
                    <>
                      <div className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-white/20 bg-white/[0.04]">
                        <Loader2 className="h-6 w-6 animate-spin text-white" />
                      </div>
                      <p className="text-xs font-semibold tracking-wide text-[#B0BAB4]">
                        Analyzing plate...
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-sm font-bold text-white">
                        Scan Meal Photo
                      </p>
                      <div className="grid w-full grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => cameraInputRef.current?.click()}
                          className="flex flex-col items-center justify-center gap-2 rounded-2xl bg-white px-4 py-4 text-[#0A0C0B] active:scale-[0.98] transition-transform"
                        >
                          <Camera className="h-5 w-5 stroke-[2.2]" />
                          <span className="text-xs font-bold">Camera</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => uploadInputRef.current?.click()}
                          className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-white/15 bg-[#141715] px-4 py-4 text-white hover:bg-[#1B1F1D] active:scale-[0.98] transition-all"
                        >
                          <ImagePlus className="h-5 w-5 stroke-[2]" />
                          <span className="text-xs font-bold">Upload</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>

                {/* 1-Tap Paste from Gemini Fallback */}
                <button
                  type="button"
                  onClick={() => void handlePasteFromGemini()}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border border-white/10 bg-[#0A0C0B] py-3 text-xs font-semibold text-[#D7DFDA] transition hover:border-white/25 hover:text-white active:scale-[0.98]"
                >
                  <ClipboardPaste className="h-3.5 w-3.5 text-[#8F9993]" />
                  Paste from Gemini
                </button>
              </div>
            )}

            {/* TEXT AI MODE */}
            {mode === "text" && !draft && (
              <div className="mt-4 space-y-3">
                <textarea
                  rows={3}
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder="Describe a meal or paste a Gemini breakdown / link..."
                  className="w-full rounded-2xl border border-white/10 bg-[#0A0C0B] p-3.5 text-sm text-white placeholder:text-[#6D7771] focus:border-white/30 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handlePasteFromGemini()}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border border-white/10 bg-[#0A0C0B] py-2.5 text-xs font-semibold text-[#D7DFDA] transition hover:border-white/25 hover:text-white active:scale-[0.98]"
                >
                  <ClipboardPaste className="h-3.5 w-3.5 text-[#8F9993]" />
                  Paste from Gemini
                </button>
                <button
                  type="button"
                  disabled={loading || !textInput.trim()}
                  onClick={handleParseText}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-white py-3.5 text-sm font-bold text-[#0A0C0B] disabled:opacity-50"
                >
                  {loading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  {loading ? "Calculating Macros..." : "Analyze with AI"}
                </button>
              </div>
            )}

            {/* PINOY DB SEARCH MODE (65 Pinoy Meals + 1,542 PhilFCT Foods) */}
            {mode === "db" && !draft && (
              <div className="mt-4 space-y-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6D7771]" />
                  <input
                    type="text"
                    value={dbQuery}
                    onChange={(e) => setDbQuery(e.target.value)}
                    placeholder="Search foods"
                    className="w-full rounded-2xl border border-white/10 bg-[#0A0C0B] py-2.5 pl-10 pr-3.5 text-xs text-white placeholder:text-[#6D7771] focus:border-white/30 focus:outline-none"
                  />
                </div>

                <div className="max-h-72 space-y-2 overflow-y-auto pr-0.5">
                  {curatedMatches.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#8F9993]">
                        Pinoy Meals
                      </p>
                      {curatedMatches.map((meal) => (
                        <button
                          key={meal.id}
                          type="button"
                          onClick={() => {
                            if (!activeSlotId) return;
                            addFoodEntry(selectedDate, {
                              slotId: activeSlotId,
                              name: meal.name,
                              calories: meal.calories,
                              protein: meal.protein,
                              carbs: meal.carbs,
                              fat: meal.fat,
                              fiber: meal.fiber,
                              source: "recipe",
                            });
                            resetAndClose();
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-xl border border-white/8 bg-[#0A0C0B] px-3 py-2.5 text-left hover:bg-[#161917] hover:border-white/20 transition-colors"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="text-lg shrink-0">{meal.emoji}</span>
                            <div className="min-w-0">
                              <p className="truncate text-xs font-semibold text-white">
                                {meal.name}
                              </p>
                              <p className="truncate text-[10px] text-[#6D7771]">
                                {meal.portion}
                              </p>
                            </div>
                          </div>
                          <div className="shrink-0 text-right tabular-nums">
                            <p className="text-xs font-bold text-white">
                              {meal.calories}{" "}
                              <span className="font-normal text-[#6D7771]">
                                kcal
                              </span>
                            </p>
                            <p className="text-[10px] text-[#7F8B84]">
                              {meal.protein}P · {meal.carbs}C · {meal.fat}F
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {philfctMatches.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center justify-between">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[#8F9993]">
                          PhilFCT Ingredients
                        </p>
                        <div className="flex gap-1">
                          {[50, 100, 150, 200].map((g) => (
                            <button
                              key={g}
                              type="button"
                              onClick={() => setDbGrams(g)}
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                                dbGrams === g
                                  ? "bg-white text-[#0A0C0B]"
                                  : "bg-white/8 text-[#B0BAB4]"
                              }`}
                            >
                              {g}g
                            </button>
                          ))}
                        </div>
                      </div>
                      {philfctMatches.map((item) => {
                        const scale = dbGrams / 100;
                        const kcal = Math.round(item.kcal * scale);
                        const p = Math.round(item.p * scale);
                        const c = Math.round(item.c * scale);
                        const f = Math.round(item.f * scale);
                        const fib = Math.round(item.fib * scale);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              if (!activeSlotId) return;
                              addFoodEntry(selectedDate, {
                                slotId: activeSlotId,
                                name: `${item.name} (${dbGrams}g)`,
                                calories: kcal,
                                protein: p,
                                carbs: c,
                                fat: f,
                                fiber: fib,
                                source: "recipe",
                              });
                              resetAndClose();
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-xl border border-white/8 bg-[#0A0C0B] px-3 py-2 text-left hover:bg-[#161917] hover:border-white/20 transition-colors"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-xs font-semibold text-white">
                                {item.name}
                              </p>
                              {item.alt && item.alt !== "N/A" && (
                                <p className="truncate text-[10px] text-[#7F8B84]">
                                  {item.alt}
                                </p>
                              )}
                            </div>
                            <div className="shrink-0 text-right tabular-nums">
                              <p className="text-xs font-bold text-white">
                                {kcal}{" "}
                                <span className="font-normal text-[#6D7771]">
                                  kcal
                                </span>
                              </p>
                              <p className="text-[10px] text-[#7F8B84]">
                                {p}P · {c}C · {f}F
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* REVIEW DRAFT (Shared for Photo & Text AI) */}
            {draft && (
              <div className="mt-4 space-y-4">
                <div className="flex items-center gap-3 rounded-2xl bg-[#181C1A] p-3 border border-white/8">
                  {previewUrl && (
                    <img
                      src={previewUrl}
                      alt="Scanned meal"
                      className="h-16 w-16 rounded-xl object-cover border border-white/10 shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <input
                      type="text"
                      value={draft.name}
                      onChange={(e) =>
                        setDraft({ ...draft, name: e.target.value })
                      }
                      className="w-full bg-transparent text-sm font-bold text-white focus:outline-none"
                    />
                    {draft.confidenceNote && (
                      <p className="mt-1 text-[11px] text-[#8F9993]">
                        {draft.confidenceNote}
                      </p>
                    )}
                  </div>
                </div>

                {/* Portion Multiplier */}
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#8F9993]">
                    Portion Size
                  </span>
                  <div className="flex gap-1.5">
                    {[0.5, 0.75, 1, 1.5, 2].map((mult) => (
                      <button
                        key={mult}
                        type="button"
                        onClick={() => setMultiplier(mult)}
                        className={`rounded-full px-2.5 py-1 text-xs font-bold tabular-nums ${
                          multiplier === mult
                            ? "bg-white text-[#0A0C0B]"
                            : "bg-white/8 text-[#B0BAB4]"
                        }`}
                      >
                        {mult}×
                      </button>
                    ))}
                  </div>
                </div>

                {/* Macro Summary Strip */}
                <div className="grid grid-cols-4 gap-2 rounded-2xl bg-[#0A0C0B] p-3 text-center border border-white/6 tabular-nums">
                  <div>
                    <p className="text-base font-bold text-[#E68A3E]">
                      {Math.round(draft.calories * multiplier)}
                    </p>
                    <p className="text-[10px] text-[#8F9993]">KCAL</p>
                  </div>
                  <div>
                    <p className="text-base font-bold text-[#34C77B]">
                      {Math.round(draft.protein * multiplier)}g
                    </p>
                    <p className="text-[10px] text-[#8F9993]">PROTEIN</p>
                  </div>
                  <div>
                    <p className="text-base font-bold text-[#E5B43B]">
                      {Math.round(draft.carbs * multiplier)}g
                    </p>
                    <p className="text-[10px] text-[#8F9993]">CARBS</p>
                  </div>
                  <div>
                    <p className="text-base font-bold text-[#E05D5D]">
                      {Math.round(draft.fat * multiplier)}g
                    </p>
                    <p className="text-[10px] text-[#8F9993]">FATS</p>
                  </div>
                </div>

                {/* Itemized Breakdown */}
                {draft.items && draft.items.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#8F9993]">
                      Detected Items
                    </p>
                    {draft.items.map((item, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between rounded-xl bg-white/[0.03] px-3 py-2 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-white">
                            {item.name}
                          </p>
                          <p className="text-[11px] text-[#8F9993]">
                            {item.portion}
                          </p>
                        </div>
                        <div className="text-right tabular-nums">
                          <p className="font-bold text-[#E68A3E]">
                            {Math.round(item.calories * multiplier)} kcal
                          </p>
                          <p className="text-[10px] font-semibold">
                            <span className="text-[#34C77B]">
                              {Math.round(item.protein * multiplier)}P
                            </span>{" "}
                            <span className="text-[#E5B43B]">
                              {Math.round(item.carbs * multiplier)}C
                            </span>{" "}
                            <span className="text-[#E05D5D]">
                              {Math.round(item.fat * multiplier)}F
                            </span>
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDraft(null);
                      setPreviewUrl(null);
                    }}
                    className="rounded-2xl border border-white/15 px-4 py-3.5 text-xs font-semibold text-white"
                  >
                    Retake
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveDraft}
                    className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-white py-3.5 text-sm font-bold text-[#0A0C0B]"
                  >
                    <Check className="h-4 w-4" />
                    Log to Schedule
                  </button>
                </div>
              </div>
            )}

            {/* MANUAL MODE — Unified Nutrition Label Sheet */}
            {mode === "manual" && (
              <div className="mt-4 space-y-3">
                <input
                  type="text"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="Meal name"
                  className="w-full rounded-2xl border border-white/10 bg-[#0A0C0B] px-3.5 py-3 text-sm font-medium text-white placeholder:text-[#6D7771] focus:border-white/30 focus:outline-none"
                />

                <div className="rounded-2xl border border-white/8 bg-[#0A0C0B] divide-y divide-white/[0.06]">
                  {/* Calories Hero Row */}
                  <label className="flex items-center justify-between px-4 py-3.5">
                    <span className="text-xs font-semibold text-[#9EA8A2]">
                      Calories
                    </span>
                    <div className="flex items-baseline gap-1.5">
                      <input
                        type="number"
                        inputMode="numeric"
                        value={manualCal}
                        onChange={(e) => setManualCal(e.target.value)}
                        placeholder={autoCal > 0 ? String(autoCal) : "0"}
                        className="w-24 bg-transparent text-right text-2xl font-bold text-white placeholder:text-[#4D5651] focus:outline-none tabular-nums"
                      />
                      <span className="text-xs font-medium text-[#6D7771]">
                        kcal
                      </span>
                    </div>
                  </label>

                  {/* Macro Rows */}
                  {[
                    {
                      label: "Protein",
                      dot: "#34C77B",
                      val: manualP,
                      set: setManualP,
                    },
                    {
                      label: "Carbs",
                      dot: "#E5B43B",
                      val: manualC,
                      set: setManualC,
                    },
                    {
                      label: "Fat",
                      dot: "#E05D5D",
                      val: manualF,
                      set: setManualF,
                    },
                    {
                      label: "Fiber",
                      dot: "#9EA856",
                      val: manualFiber,
                      set: setManualFiber,
                    },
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
                          placeholder="0"
                          className="w-20 bg-transparent text-right text-sm font-bold text-white placeholder:text-[#4D5651] focus:outline-none tabular-nums"
                        />
                        <span className="text-xs text-[#6D7771]">g</span>
                      </div>
                    </label>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleSaveManual}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-white py-3.5 text-sm font-bold text-[#0A0C0B] active:scale-[0.99] transition-transform"
                >
                  <Check className="h-4 w-4" />
                  Save Meal
                </button>
              </div>
            )}
          </div>
        )}
    </BottomSheet>
  );
}
