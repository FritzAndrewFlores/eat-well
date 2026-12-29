import { CURATED_MEALS } from "@/data/meals";
import philfctData from "@/data/philfct-foods.json";
import { timeToMinutes } from "@/lib/nutrition-engine";
import {
  FoodEntry,
  FoodItemBreakdown,
  MacroTargets,
  MealRole,
  MealSlot,
} from "@/types/nutrition";

interface PhilFctRecord {
  id: string;
  name: string;
  alt: string;
  group: string;
  kcal: number;
  p: number;
  c: number;
  f: number;
  fib: number;
}

const PHILFCT = philfctData as PhilFctRecord[];

const STOP_WORDS = new Set([
  "and",
  "with",
  "of",
  "the",
  "a",
  "an",
  "in",
  "on",
  "cup",
  "cups",
  "bowl",
  "plate",
  "pc",
  "pcs",
  "piece",
  "pieces",
  "serving",
  "servings",
  "g",
  "gram",
  "grams",
  "oz",
  "tbsp",
  "tsp",
  "large",
  "medium",
  "small",
]);

export const FILIPINO_PORTION_REFERENCE = `Authoritative Filipino & Sports Nutrition Baselines (use these exact densities when estimating):
- Cooked white rice (kanin): 1 standard cup = 158g -> 4g P, 45g C, 0g F, 1g Fib (~200 kcal)
- Sinangag (garlic fried rice): 1 cup = 165g -> 5g P, 46g C, 6g F, 1g Fib (~258 kcal)
- Pandesal: 1 regular piece (35g) -> 4g P, 20g C, 2g F, 1g Fib (~114 kcal)
- Boiled kamote (sweet potato): 100g -> 2g P, 21g C, 0g F, 3g Fib (~92 kcal)
- Saba banana (boiled/ripe): 1 piece (75g) -> 1g P, 22g C, 0g F, 2g Fib (~92 kcal)
- Cooked skinless chicken breast (pitso): 100g cooked -> 31g P, 0g C, 4g F (~160 kcal)
- Cooked chicken thigh/drumstick (with skin): 100g cooked -> 25g P, 0g C, 12g F (~208 kcal)
- Cooked lean pork (kasim/lomo): 100g cooked -> 27g P, 0g C, 12g F (~216 kcal)
- Cooked pork belly (liempo): 100g cooked -> 17g P, 0g C, 35g F (~383 kcal)
- Cooked lean beef (sirloin/tapa/bistek cut): 100g cooked -> 29g P, 0g C, 10g F (~206 kcal)
- Cooked bangus (milkfish): 100g cooked -> 22g P, 0g C, 12g F (~196 kcal)
- Cooked tilapia or galunggong: 100g cooked -> 26g P, 0g C, 3g F (~131 kcal)
- Shrimp (hipon): 100g cooked -> 24g P, 0g C, 1g F (~105 kcal)
- Firm tofu (tokwa): 100g -> 12g P, 2g C, 6g F, 1g Fib (~110 kcal)
- Whole chicken egg (itlog): 1 large (50g) -> 6g P, 1g C, 5g F (~73 kcal)
- Cooking method adjustments: account separately or add into fat/carbs for frying oil (+6-12g F for deep/pan-fried items), gata/coconut cream (+8-14g F), peanut kare-kare sauce (+12g F, +6g P, +8g C), and sweet glazes like tocino/bbq/teriyaki (+6-12g C).`;

/**
 * Retrieves matching DOST-FNRI PhilFCT & curated Filipino dish references
 * for a given user text query or photo hint so Gemini grounds its macro math in lab data.
 */
export function retrievePhilFctContext(queryText?: string): string {
  if (!queryText || !queryText.trim()) return "";

  const tokens = queryText
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t) && !/^\d+$/.test(t));

  if (tokens.length === 0) return "";

  // Match curated complete Filipino dishes
  const matchedCurated = CURATED_MEALS.map((meal) => {
    const hay = `${meal.name} ${meal.subtitle}`.toLowerCase();
    const score = tokens.reduce(
      (s, tok) => s + (hay.includes(tok) ? (meal.name.toLowerCase().includes(tok) ? 3 : 1) : 0),
      0
    );
    return { meal, score };
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map(
      ({ meal }) =>
        `- [Complete Dish] ${meal.name} (${meal.portion}: ${meal.subtitle}): ${meal.calories} kcal, ${meal.protein}g P, ${meal.carbs}g C, ${meal.fat}g F, ${meal.fiber}g Fib`
    );

  // Match official DOST-FNRI PhilFCT entries (per 100g edible portion)
  const matchedPhilFct = PHILFCT.map((item) => {
    const nameLower = item.name.toLowerCase();
    const altLower = item.alt.toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      if (nameLower.includes(tok)) score += nameLower.startsWith(tok) ? 4 : 2;
      if (altLower.includes(tok)) score += altLower.startsWith(tok) ? 4 : 2;
    }
    return { item, score };
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map(
      ({ item }) =>
        `- [DOST-FNRI PhilFCT per 100g edible portion] ${item.name}${
          item.alt && item.alt !== "N/A" ? ` (${item.alt})` : ""
        }: ${item.kcal} kcal, ${item.p}g P, ${item.c}g C, ${item.f}g F, ${item.fib}g Fib`
    );

  const lines = [...matchedCurated, ...matchedPhilFct];
  if (lines.length === 0) return "";

  return `\nMatched Philippine Food Composition Table (DOST-FNRI PhilFCT) & Curated References (note: raw PhilFCT meats lose ~25% water weight when cooked, concentrating macros by ~1.3x per 100g cooked):\n${lines.join("\n")}\n`;
}

/**
 * Enforces strict mathematical consistency on AI food outputs:
 * 1. Non-negative integers for P, C, F, Fiber (with Fiber <= Carbs)
 * 2. Exact Atwater calorie equation per item: kcal = 4*P + 4*C + 9*F
 * 3. Top-level meal macros & calories strictly equal the exact sum of items[]
 */
export function reconcileFoodAnalysis<
  T extends {
    name?: string;
    calories?: number;
    protein?: number;
    carbs?: number;
    fat?: number;
    fiber?: number;
    confidenceNote?: string;
    items?: Array<{
      name?: string;
      portion?: string;
      calories?: number;
      protein?: number;
      carbs?: number;
      fat?: number;
      fiber?: number;
    }>;
  }
>(
  raw: T,
  fallbackName = "Analyzed Meal"
): {
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  confidenceNote?: string;
  items: FoodItemBreakdown[];
} {
  const rawItems =
    Array.isArray(raw.items) && raw.items.length > 0
      ? raw.items
      : [
          {
            name: raw.name || fallbackName,
            portion: "1 serving",
            calories: raw.calories ?? 0,
            protein: raw.protein ?? 0,
            carbs: raw.carbs ?? 0,
            fat: raw.fat ?? 0,
            fiber: raw.fiber ?? 0,
          },
        ];

  const items: FoodItemBreakdown[] = rawItems.map((it) => {
    const protein = Math.max(0, Math.round(Number(it.protein) || 0));
    const carbs = Math.max(0, Math.round(Number(it.carbs) || 0));
    const fat = Math.max(0, Math.round(Number(it.fat) || 0));
    const fiber = Math.min(carbs, Math.max(0, Math.round(Number(it.fiber) || 0)));
    const calories = protein * 4 + carbs * 4 + fat * 9;

    return {
      name: (it.name || "Food Item").trim(),
      portion: (it.portion || "1 serving").trim(),
      calories,
      protein,
      carbs,
      fat,
      fiber,
    };
  });

  const totals = items.reduce(
    (acc, item) => ({
      calories: acc.calories + item.calories,
      protein: acc.protein + item.protein,
      carbs: acc.carbs + item.carbs,
      fat: acc.fat + item.fat,
      fiber: acc.fiber + item.fiber,
    }),
    { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 }
  );

  return {
    name: (raw.name || fallbackName).trim(),
    ...totals,
    ...(raw.confidenceNote ? { confidenceNote: raw.confidenceNote.trim() } : {}),
    items,
  };
}

/**
 * Largest Remainder Method (Hamilton apportionment):
 * Distributes an exact integer `total` across `weights` so the returned integers
 * ALWAYS sum to `total` with zero rounding drift (±0g).
 */
function apportionExact(total: number, weights: number[]): number[] {
  if (weights.length === 0) return [];
  const cleanTotal = Math.max(0, Math.round(total));
  const safeWeights = weights.map((w) => Math.max(0.01, Number(w) || 0.01));
  const sumW = safeWeights.reduce((a, b) => a + b, 0);

  const exactQuotas = safeWeights.map((w) => (cleanTotal * w) / sumW);
  const floors = exactQuotas.map((q) => Math.floor(q));
  let remainder = cleanTotal - floors.reduce((a, b) => a + b, 0);

  const order = exactQuotas
    .map((q, idx) => ({ idx, frac: q - floors[idx] }))
    .sort((a, b) => b.frac - a.frac);

  for (let i = 0; i < remainder; i++) {
    floors[order[i % order.length].idx] += 1;
  }
  return floors;
}

const VALID_ROLES = new Set<MealRole>([
  "breakfast",
  "lunch",
  "pre_workout",
  "post_workout",
  "dinner",
  "snack",
]);

function normalizeTime24h(t: string | undefined, fallback: string): string {
  if (!t) return fallback;
  const trimmed = t.trim();
  const match24 = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (match24) {
    const h = Math.min(23, Math.max(0, parseInt(match24[1], 10)));
    const m = Math.min(59, Math.max(0, parseInt(match24[2], 10)));
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }
  const match12 = trimmed.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (match12) {
    let h = parseInt(match12[1], 10);
    const m = parseInt(match12[2], 10);
    const mer = match12[3].toUpperCase();
    if (mer === "PM" && h < 12) h += 12;
    if (mer === "AM" && h === 12) h = 0;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }
  return fallback;
}

/**
 * Code-enforced schedule guardrail:
 * 1. Strictly locks any slots that already have logged food entries so user logs are never lost.
 * 2. Normalizes AI-proposed upcoming slots via Largest Remainder Method so daily P, C, F, and Fiber
 *    always sum to 100% of the exact remaining daily targets (±0g drift), with exact 4/4/9 slot calories.
 */
export function normalizeAndLockSchedule(params: {
  dailyTargets: MacroTargets;
  existingSlots: MealSlot[];
  existingEntries: FoodEntry[];
  proposedSlots: MealSlot[];
  fallbackSlots: MealSlot[];
}): MealSlot[] {
  const {
    dailyTargets,
    existingSlots,
    existingEntries,
    proposedSlots,
    fallbackSlots,
  } = params;

  const loggedSlotIds = new Set(existingEntries.map((e) => e.slotId));
  const lockedSlots = existingSlots.filter((s) => loggedSlotIds.has(s.id));

  const consumed = existingEntries.reduce(
    (acc, e) => ({
      protein: acc.protein + e.protein,
      carbs: acc.carbs + e.carbs,
      fat: acc.fat + e.fat,
      fiber: acc.fiber + e.fiber,
    }),
    { protein: 0, carbs: 0, fat: 0, fiber: 0 }
  );

  const hasLogged = lockedSlots.length > 0;
  const remProtein = hasLogged
    ? Math.max(15, dailyTargets.protein - consumed.protein)
    : dailyTargets.protein;
  const remCarbs = hasLogged
    ? Math.max(15, dailyTargets.carbs - consumed.carbs)
    : dailyTargets.carbs;
  const remFat = hasLogged
    ? Math.max(8, dailyTargets.fat - consumed.fat)
    : dailyTargets.fat;
  const remFiber = hasLogged
    ? Math.max(4, dailyTargets.fiber - consumed.fiber)
    : dailyTargets.fiber;

  const sanitizedProposed: MealSlot[] = (
    proposedSlots.length > 0 ? proposedSlots : fallbackSlots
  )
    .map((s, idx) => ({
      id: s.id || `ai-slot-${idx + 1}`,
      label: (s.label || `Meal ${idx + 1}`).trim(),
      time: normalizeTime24h(s.time, fallbackSlots[idx]?.time || "12:00"),
      role: VALID_ROLES.has(s.role) ? s.role : "lunch",
      target: {
        calories: Number(s.target?.calories) || 400,
        protein: Math.max(1, Number(s.target?.protein) || 25),
        carbs: Math.max(1, Number(s.target?.carbs) || 40),
        fat: Math.max(1, Number(s.target?.fat) || 10),
        fiber: Math.max(1, Number(s.target?.fiber) || 6),
      },
      tip: (s.tip || "").trim(),
    }))
    .sort((a, b) => timeToMinutes(a.time) - timeToMinutes(b.time));

  let candidateUnlocked = sanitizedProposed;
  if (hasLogged) {
    const latestLockedMin = Math.max(
      ...lockedSlots.map((s) => timeToMinutes(s.time))
    );
    const afterLocked = sanitizedProposed.filter(
      (s) => timeToMinutes(s.time) > latestLockedMin + 25
    );
    candidateUnlocked =
      afterLocked.length > 0
        ? afterLocked
        : [sanitizedProposed[sanitizedProposed.length - 1]];
  }

  const exactP = apportionExact(
    remProtein,
    candidateUnlocked.map((s) => s.target.protein)
  );
  const exactC = apportionExact(
    remCarbs,
    candidateUnlocked.map((s) => s.target.carbs)
  );
  const exactF = apportionExact(
    remFat,
    candidateUnlocked.map((s) => s.target.fat)
  );
  const exactFib = apportionExact(
    remFiber,
    candidateUnlocked.map((s) => s.target.fiber)
  );

  const normalizedUnlocked: MealSlot[] = candidateUnlocked.map((slot, idx) => {
    const protein = exactP[idx];
    const carbs = exactC[idx];
    const fat = exactF[idx];
    const fiber = Math.min(carbs, exactFib[idx]);
    const calories = protein * 4 + carbs * 4 + fat * 9;

    return {
      ...slot,
      id: hasLogged
        ? `ai-recalc-${Date.now()}-${idx}-${slot.role}`
        : `slot-${idx + 1}-${slot.role}`,
      target: {
        calories,
        protein,
        carbs,
        fat,
        fiber,
      },
    };
  });

  return [...lockedSlots, ...normalizedUnlocked].sort(
    (a, b) => timeToMinutes(a.time) - timeToMinutes(b.time)
  );
}
