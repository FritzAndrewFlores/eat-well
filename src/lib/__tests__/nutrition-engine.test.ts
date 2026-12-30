import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  calculateMacroPercentages,
  computeNutritionPlan,
  evaluateRoutineAdvisories,
} from "../nutrition-engine.ts";
import { CURATED_MEALS } from "../../data/meals.ts";
import { parseGeminiMealText } from "../gemini-parser.ts";
import type { ActivityLevel, FitnessGoal } from "../../types/nutrition.ts";

const GOALS: FitnessGoal[] = [
  "aggressive_cut",
  "cut",
  "recomp",
  "lean_bulk",
  "bulk",
];

const SEXES: Array<"male" | "female"> = ["male", "female"];
const WEIGHTS = [48, 65, 78.5, 96];
const BODY_FATS: Array<number | null> = [null, 10, 15.5, 22, 30];
const ACTIVITIES: ActivityLevel[] = ["sedentary", "moderate", "athlete"];

test("All goals (with & without BF%) satisfy 4/4/9 reconciliation, 100% split, and fat floor", () => {
  for (const goal of GOALS) {
    for (const sex of SEXES) {
      for (const weightKg of WEIGHTS) {
        for (const bodyFatPct of BODY_FATS) {
          for (const activityLevel of ACTIVITIES) {
            const plan = computeNutritionPlan({
              sex,
              age: 25,
              heightCm: 171.5,
              weightKg,
              bodyFatPct,
              activityLevel,
              goal,
              carbCyclingEnabled: true,
              trainingDaysPerWeek: 4,
            });

            const expectedFloor = Math.max(40, Math.round(0.65 * weightKg));

            for (const dayTargets of [
              plan.average,
              plan.trainingDay,
              plan.restDay,
            ]) {
              // 1. Exact 0-kcal 4/4/9 reconciliation
              assert.equal(
                dayTargets.calories,
                dayTargets.protein * 4 +
                  dayTargets.carbs * 4 +
                  dayTargets.fat * 9,
                `4/4/9 mismatch for ${goal}, weight=${weightKg}, bf=${bodyFatPct}`
              );

              // 2. Percentages sum to exactly 100%
              const pcts = calculateMacroPercentages(dayTargets);
              assert.equal(
                pcts.proteinPct + pcts.carbsPct + pcts.fatPct,
                100,
                `Pct sum !== 100 for ${goal}`
              );

              // 3. Hormone-safety fat floor respected
              assert.ok(
                dayTargets.fat >= expectedFloor,
                `Fat ${dayTargets.fat}g fell below floor ${expectedFloor}g`
              );

              // 4. Carb residual hard floor >= 50g
              assert.ok(dayTargets.carbs >= 50);
            }
          }
        }
      }
    }
  }
});

test("Lean Bulk caps fat <= 1.0 g/kg BW and routes extra surplus to carbs", () => {
  for (const weightKg of [50, 65, 80, 95]) {
    for (const bodyFatPct of [null, 14, 20]) {
      const recomp = computeNutritionPlan({
        sex: "male",
        age: 24,
        heightCm: 175,
        weightKg,
        bodyFatPct,
        activityLevel: "moderate",
        goal: "recomp",
      });

      const leanBulk = computeNutritionPlan({
        sex: "male",
        age: 24,
        heightCm: 175,
        weightKg,
        bodyFatPct,
        activityLevel: "moderate",
        goal: "lean_bulk",
      });

      assert.ok(
        leanBulk.average.fat <= 1.0 * weightKg,
        `Lean Bulk fat ${leanBulk.average.fat}g exceeded 1.0 g/kg for ${weightKg}kg`
      );
      assert.ok(
        leanBulk.average.carbs > recomp.average.carbs,
        `Expected Lean Bulk surplus to route to carbs (${leanBulk.average.carbs}g vs Recomp ${recomp.average.carbs}g)`
      );
    }
  }
});

test("Dual-formula BMR switches between Mifflin-St Jeor and Katch-McArdle accurately", () => {
  const withoutBf = computeNutritionPlan({
    sex: "male",
    age: 24,
    heightCm: 171,
    weightKg: 65,
    bodyFatPct: null,
    activityLevel: "moderate",
    goal: "cut",
  });
  assert.equal(withoutBf.formula, "mifflin_st_jeor");
  assert.equal(withoutBf.lbmKg, null);
  // Mifflin male: 10*65 + 6.25*171 - 5*24 + 5 = 650 + 1068.75 - 120 + 5 = 1603.75 -> 1604
  assert.equal(withoutBf.bmr, 1604);
  assert.equal(withoutBf.average.protein, Math.round(65 * 2.1));

  const withBf = computeNutritionPlan({
    sex: "male",
    age: 24,
    heightCm: 171,
    weightKg: 80,
    bodyFatPct: 20, // LBM = 64 kg
    activityLevel: "moderate",
    goal: "cut",
  });
  assert.equal(withBf.formula, "katch_mcardle");
  assert.equal(withBf.lbmKg, 64);
  // Katch-McArdle: 370 + 21.6 * 64 = 1752.4 -> 1752
  assert.equal(withBf.bmr, 1752);
  // Cut LBM protein = 2.5 g/kg LBM -> 2.5 * 64 = 160g
  assert.equal(withBf.average.protein, 160);
});

test("Carb cycling keeps protein fixed, shifts carbs/fats, and preserves weekly calorie average", () => {
  const plan = computeNutritionPlan({
    sex: "male",
    age: 24,
    heightCm: 175,
    weightKg: 72,
    bodyFatPct: 15,
    activityLevel: "moderate",
    goal: "lean_bulk",
    carbCyclingEnabled: true,
    trainingDaysPerWeek: 4,
  });

  assert.equal(plan.trainingDay.protein, plan.average.protein);
  assert.equal(plan.restDay.protein, plan.average.protein);
  assert.ok(plan.trainingDay.carbs > plan.average.carbs);
  assert.ok(plan.restDay.carbs < plan.average.carbs);
  assert.ok(plan.restDay.fat > plan.trainingDay.fat);
  assert.ok(
    Math.abs(plan.weeklyAverageCalories - plan.average.calories) <= 3,
    `Weekly average ${plan.weeklyAverageCalories} drifted from ${plan.average.calories}`
  );
});

test("Smart guardrails detect goal-weight mismatch, aligned pace, high-BF bulk, and low-BF aggressive cut", () => {
  // 1. Cut selected while goalKg > weightKg
  const mismatch = evaluateRoutineAdvisories({
    sex: "male",
    weightKg: 65,
    goalWeightKg: 72,
    bodyFatPct: null,
    goal: "cut",
    tdee: 2500,
    averageCalories: 2125,
  });
  assert.equal(mismatch.pace.aligned, false);
  assert.ok(
    mismatch.advisories.some((a) => a.id === "goal-weight-mismatch-cut")
  );

  // 2. High BF% male (>=20%) picking Bulk
  const highBfBulk = evaluateRoutineAdvisories({
    sex: "male",
    weightKg: 82,
    goalWeightKg: 88,
    bodyFatPct: 23,
    goal: "bulk",
    tdee: 2700,
    averageCalories: 3186,
  });
  assert.ok(highBfBulk.advisories.some((a) => a.id === "high-bf-bulk"));
  assert.ok(highBfBulk.pace.estimatedWeeks !== null && highBfBulk.pace.estimatedWeeks > 0);

  // 3. Low BF% female (<=18%) picking Aggressive Cut
  const lowBfCut = evaluateRoutineAdvisories({
    sex: "female",
    weightKg: 54,
    goalWeightKg: 51,
    bodyFatPct: 17.5,
    goal: "aggressive_cut",
    tdee: 1950,
    averageCalories: 1521,
  });
  assert.ok(lowBfCut.advisories.some((a) => a.id === "low-bf-agg-cut"));
});

test("Food databases (67 Curated Pinoy Meals + 1,542 PhilFCT foods) pass math integrity invariants", () => {
  for (const meal of CURATED_MEALS) {
    const exactKcal = meal.protein * 4 + meal.carbs * 4 + meal.fat * 9;
    assert.equal(
      meal.calories,
      exactKcal,
      `Curated meal ${meal.name} has kcal mismatch (${meal.calories} vs ${exactKcal})`
    );
    assert.ok(
      meal.fiber <= meal.carbs,
      `Curated meal ${meal.name} has fiber > carbs`
    );
  }

  const philfctPath = path.resolve(
    process.cwd(),
    "src/data/philfct-foods.json"
  );
  const philfct = JSON.parse(fs.readFileSync(philfctPath, "utf8")) as Array<{
    id: string;
    name: string;
    group: string;
    kcal: number;
    p: number;
    c: number;
    f: number;
    fib: number;
  }>;

  assert.equal(philfct.length, 1542);
  for (const item of philfct) {
    assert.ok(
      item.p + item.c + item.f <= 100.2,
      `PhilFCT ${item.id} (${item.name}) macros exceed 100g`
    );
    assert.ok(
      item.fib <= item.c + 0.05,
      `PhilFCT ${item.id} (${item.name}) fiber (${item.fib}) > carbs (${item.c})`
    );
  }
});

test("parseGeminiMealText parses Quick-Log URLs, compact lines, and Gemini tables accurately", () => {
  const fromUrl = parseGeminiMealText(
    "https://eat-well-eta.vercel.app/?quicklog=1&name=Double+Cheeseburger&p=61&c=44&f=65&fib=4"
  );
  assert.deepEqual(fromUrl, {
    name: "Double Cheeseburger",
    protein: 61,
    carbs: 44,
    fat: 65,
    fiber: 4,
    calories: 1005,
    slotHint: undefined,
  });

  const fromTable = parseGeminiMealText(`Here is the estimated breakdown for the **Double Cheeseburger** (assuming ~80/20 beef patties):

| Item | Est. Weight | Protein | Carbs | Fat | Fiber |
| --- | --- | --- | --- | --- | --- |
| Total | 380 g | 61 g | 44 g | 65 g | 4 g |`);
  assert.equal(fromTable?.name, "Double Cheeseburger");
  assert.equal(fromTable?.protein, 61);
  assert.equal(fromTable?.carbs, 44);
  assert.equal(fromTable?.fat, 65);
  assert.equal(fromTable?.fiber, 4);
  assert.equal(fromTable?.calories, 1005);

  const fromPipe = parseGeminiMealText("Chicken Adobo | 42P 49C 14F 1Fib");
  assert.equal(fromPipe?.name, "Chicken Adobo");
  assert.equal(fromPipe?.calories, 42 * 4 + 49 * 4 + 14 * 9);

  // LaTeX \times Atwater formula
  const fromLatex = parseGeminiMealText(
    "Breakdown for **Pork Sinigang**:\nEstimated Atwater Calories: 620 kcal ($4 \\times 45 + 4 \\times 55 + 9 \\times 24$)"
  );
  assert.equal(fromLatex?.name, "Pork Sinigang");
  assert.equal(fromLatex?.protein, 45);
  assert.equal(fromLatex?.carbs, 55);
  assert.equal(fromLatex?.fat, 24);

  // Reversed macro labels ("61g protein")
  const fromReversed = parseGeminiMealText(
    "Tapsilog Plate\n38g protein, 52g carbs, 18g fat, 2g fiber"
  );
  assert.equal(fromReversed?.name, "Tapsilog Plate");
  assert.equal(fromReversed?.protein, 38);
  assert.equal(fromReversed?.fiber, 2);
});
