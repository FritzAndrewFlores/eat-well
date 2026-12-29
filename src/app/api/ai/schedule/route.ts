import { NextResponse } from "next/server";
import { Type } from "@google/genai";
import { guardAiRequest } from "@/lib/api-auth";
import { generateStructuredJson, hasAnyAiProvider } from "@/lib/ai-router";
import { normalizeAndLockSchedule } from "@/lib/ai-guardrails";
import {
  GOAL_META,
  recalculateMidDaySchedule,
} from "@/lib/nutrition-engine";
import {
  FitnessGoal,
  FoodEntry,
  MacroTargets,
  MealSlot,
} from "@/types/nutrition";

const SCHEDULE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    gymTime: {
      type: Type.STRING,
      description: "24-hour HH:MM format, e.g. '18:00' or '12:00'",
    },
    note: { type: Type.STRING },
    slots: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          label: { type: Type.STRING },
          time: {
            type: Type.STRING,
            description: "24-hour HH:MM format, e.g. '08:00', '16:30'",
          },
          role: {
            type: Type.STRING,
            enum: [
              "breakfast",
              "lunch",
              "pre_workout",
              "post_workout",
              "dinner",
              "snack",
            ],
          },
          target: {
            type: Type.OBJECT,
            properties: {
              protein: { type: Type.NUMBER },
              carbs: { type: Type.NUMBER },
              fat: { type: Type.NUMBER },
              fiber: { type: Type.NUMBER },
            },
            required: ["protein", "carbs", "fat", "fiber"],
          },
        },
        required: ["id", "label", "time", "role", "target"],
      },
    },
  },
  required: ["note", "slots"],
};

const SCHEDULE_JSON_CONTRACT = `{
  "gymTime": "18:00",
  "note": "Short schedule summary",
  "slots": [
    {
      "id": "slot-1",
      "label": "Breakfast",
      "time": "08:00",
      "role": "breakfast",
      "target": { "protein": 35, "carbs": 55, "fat": 15, "fiber": 7 }
    }
  ]
}`;

export async function POST(req: Request) {
  try {
    const blocked = await guardAiRequest(req);
    if (blocked) return blocked;

    const body = (await req.json()) as {
      dailyTargets: MacroTargets;
      goal: FitnessGoal;
      wakeTime: string;
      sleepTime: string;
      isRestDay: boolean;
      gymTime?: string;
      promptText?: string;
      dietaryNotes?: string;
      existingSlots?: MealSlot[];
      existingEntries?: FoodEntry[];
    };

    const existingSlots = body.existingSlots || [];
    const existingEntries = body.existingEntries || [];

    const deterministic = recalculateMidDaySchedule({
      dailyTargets: body.dailyTargets,
      goal: body.goal,
      wakeTime: body.wakeTime || "07:00",
      sleepTime: body.sleepTime || "23:00",
      existingSlots,
      existingEntries,
      newIsRestDay: body.isRestDay,
      newGymTime: body.gymTime,
    });

    // Guarantee deterministic baseline is also 100% Hamilton-exact
    const exactDeterministicSlots = normalizeAndLockSchedule({
      dailyTargets: body.dailyTargets,
      existingSlots,
      existingEntries,
      proposedSlots: deterministic.slots,
      fallbackSlots: deterministic.slots,
    });

    if (!hasAnyAiProvider(req, false)) {
      return NextResponse.json({
        slots: exactDeterministicSlots,
        note: deterministic.note,
        usedFallback: true,
      });
    }

    const goalMeta = GOAL_META[body.goal];
    const loggedSlotIds = new Set(existingEntries.map((e) => e.slotId));
    const lockedSlots = existingSlots.filter((s) => loggedSlotIds.has(s.id));
    const consumed = existingEntries.reduce(
      (acc, e) => ({
        calories: acc.calories + e.calories,
        protein: acc.protein + e.protein,
        carbs: acc.carbs + e.carbs,
        fat: acc.fat + e.fat,
      }),
      { calories: 0, protein: 0, carbs: 0, fat: 0 }
    );

    const lockedSummary =
      lockedSlots.length > 0
        ? `Already completed windows today (LOCKED — only propose upcoming windows AFTER these times): ${lockedSlots
            .map((s) => `${s.time} ${s.label}`)
            .join(", ")}. Consumed so far: ${consumed.calories} kcal (${consumed.protein}g P, ${consumed.carbs}g C, ${consumed.fat}g F).`
        : "No meals logged yet today — design the full day's 4 eating windows.";

    const prompt = `You are an elite evidence-based sports nutritionist designing a workout-anchored eating schedule.
Goal: ${goalMeta.label} (${goalMeta.description})
Peri-Workout Strategy: ${goalMeta.periWorkoutStrategy}
Full Daily Targets: ${body.dailyTargets.calories} kcal, ${body.dailyTargets.protein}g protein, ${body.dailyTargets.carbs}g carbs, ${body.dailyTargets.fat}g fat, ${body.dailyTargets.fiber}g fiber.
Wake time: ${body.wakeTime || "07:00"}, Sleep time: ${body.sleepTime || "23:00"}.
Today's Training: ${
      body.isRestDay
        ? "Rest Day (no gym — space protein evenly every 3.5-4.5h for muscle protein synthesis)"
        : `Gym at ${body.gymTime || "18:00"} (24h)${
            body.promptText ? ` — context: "${body.promptText}"` : ""
          }`
    }.
${lockedSummary}

Sports-Nutrition Timing Rules:
1. Pre-Workout window (~75-105 min before gym): high digestible carbs (25-32% of daily carbs), moderate lean protein, LOW fat (<=12% of daily fat) and moderate-low fiber for fast gastric emptying.
2. Post-Workout window (~45-95 min after gym starts, i.e. right after training): highest protein (30-35% of daily protein) + high carbs (30-36% of daily carbs) to maximize MPS and glycogen resynthesis.
3. Even Waking Spacing: NEVER leave more than 4.5-5 hours between consecutive daytime eating windows! For example, if wake is 07:00 and gym is 18:00, include Breakfast (~08:00), Lunch (~12:30), Pre-Workout (~16:30), and Post-Workout Dinner (~19:35).
4. Non-peri-workout windows: distribute remaining protein (>=0.4g/kg per meal) and healthy fats evenly between wake and sleep (last meal >=90 min before sleep).
5. All times MUST be 24-hour "HH:MM". Server code will normalize your macro ratios so the unlocked slots sum to 100.0% of the exact remaining daily P/C/F/Fiber targets.`;

    try {
      const result = await generateStructuredJson<{
        gymTime?: string;
        note?: string;
        slots?: MealSlot[];
      }>(req, {
        prompt,
        jsonContract: SCHEDULE_JSON_CONTRACT,
        geminiSchema: SCHEDULE_RESPONSE_SCHEMA,
        temperature: 0.15,
      });

      const parsed = result.data;
      if (!Array.isArray(parsed.slots) || parsed.slots.length === 0) {
        return NextResponse.json({
          slots: exactDeterministicSlots,
          note: deterministic.note,
          usedFallback: true,
        });
      }

      const normalizedSlots = normalizeAndLockSchedule({
        dailyTargets: body.dailyTargets,
        existingSlots,
        existingEntries,
        proposedSlots: parsed.slots,
        fallbackSlots: exactDeterministicSlots,
      });

      return NextResponse.json({
        gymTime: parsed.gymTime || body.gymTime,
        note: parsed.note || deterministic.note,
        slots: normalizedSlots,
        provider: result.provider,
        usedFallback: false,
      });
    } catch (providerErr) {
      console.warn(
        "ai/schedule falling back to deterministic engine:",
        providerErr instanceof Error ? providerErr.message : providerErr
      );
      return NextResponse.json({
        slots: exactDeterministicSlots,
        note: deterministic.note,
        usedFallback: true,
      });
    }
  } catch (err) {
    console.error("ai/schedule error:", err);
    return NextResponse.json(
      { error: "Failed to generate AI schedule." },
      { status: 500 }
    );
  }
}
