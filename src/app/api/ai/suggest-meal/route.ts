import { NextResponse } from "next/server";
import { Type } from "@google/genai";
import { guardAiRequest } from "@/lib/api-auth";
import { generateStructuredJson, hasAnyAiProvider } from "@/lib/ai-router";
import { CURATED_MEALS } from "@/data/meals";
import { FILIPINO_PORTION_REFERENCE } from "@/lib/ai-guardrails";
import { FitnessGoal, MacroTargets, MealRole } from "@/types/nutrition";

interface SuggestedMeal {
  name: string;
  description: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  whyItFits: string;
}

const SUGGEST_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    suggestions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          description: {
            type: Type.STRING,
            description: "Exact ingredients with gram/cup portions",
          },
          protein: { type: Type.NUMBER },
          carbs: { type: Type.NUMBER },
          fat: { type: Type.NUMBER },
          fiber: { type: Type.NUMBER },
          whyItFits: { type: Type.STRING },
        },
        required: [
          "name",
          "description",
          "protein",
          "carbs",
          "fat",
          "fiber",
          "whyItFits",
        ],
      },
    },
  },
  required: ["suggestions"],
};

const SUGGEST_JSON_CONTRACT = `{
  "suggestions": [
    {
      "name": "Chicken Inasal Breast with Rice",
      "description": "150g grilled chicken breast, 1 cup white rice (158g), atchara",
      "protein": 48,
      "carbs": 47,
      "fat": 6,
      "fiber": 2,
      "whyItFits": "Lean protein and fast carbs for this window."
    }
  ]
}`;

function buildCuratedFallback(
  slotLabel: string,
  remaining: MacroTargets
): SuggestedMeal[] {
  return [...CURATED_MEALS]
    .sort(
      (a, b) =>
        Math.abs(a.calories - remaining.calories) -
        Math.abs(b.calories - remaining.calories)
    )
    .slice(0, 3)
    .map<SuggestedMeal>((m) => ({
      name: m.name,
      description: m.subtitle,
      calories: m.protein * 4 + m.carbs * 4 + m.fat * 9,
      protein: m.protein,
      carbs: m.carbs,
      fat: m.fat,
      fiber: m.fiber,
      whyItFits: `Fits your ${slotLabel} target (~${remaining.calories} kcal, ${remaining.protein}g P).`,
    }));
}

export async function POST(req: Request) {
  try {
    const blocked = await guardAiRequest(req);
    if (blocked) return blocked;

    const body = (await req.json()) as {
      slotLabel: string;
      role: MealRole;
      remaining: MacroTargets;
      goal: FitnessGoal;
      dietaryNotes?: string;
    };

    if (!hasAnyAiProvider(req, false)) {
      return NextResponse.json({
        suggestions: buildCuratedFallback(body.slotLabel, body.remaining),
        usedFallback: true,
      });
    }

    const prompt = `You are a precision Filipino sports nutritionist.
Suggest 3 practical meals (prioritize everyday Filipino dishes like lean adobo, sinigang, chicken inasal, tapsilog, tinola, bangus, kamote, pandesal, oats/whey) that closely hit this exact eating window budget:
- Window: ${body.slotLabel} (role: ${body.role})
- Fitness Goal: ${body.goal}
- Target Macros for this window: ${body.remaining.calories} kcal, ${body.remaining.protein}g Protein, ${body.remaining.carbs}g Carbs, ${body.remaining.fat}g Fat, ${body.remaining.fiber || 6}g Fiber
- Preferences: ${body.dietaryNotes || "Filipino & high-protein fitness meals"}

Scale portion weights (e.g. grams of meat + cups of rice) so each meal's macros land within ±5g of the window's Protein, Carbs, and Fat targets!
${FILIPINO_PORTION_REFERENCE}`;

    try {
      const result = await generateStructuredJson<{
        suggestions?: Array<{
          name: string;
          description: string;
          protein: number;
          carbs: number;
          fat: number;
          fiber: number;
          whyItFits: string;
        }>;
      }>(req, {
        prompt,
        jsonContract: SUGGEST_JSON_CONTRACT,
        geminiSchema: SUGGEST_RESPONSE_SCHEMA,
        temperature: 0.2,
      });

      const reconciled: SuggestedMeal[] = (result.data.suggestions || []).map(
        (s) => {
          const protein = Math.max(0, Math.round(Number(s.protein) || 0));
          const carbs = Math.max(0, Math.round(Number(s.carbs) || 0));
          const fat = Math.max(0, Math.round(Number(s.fat) || 0));
          const fiber = Math.min(
            carbs,
            Math.max(0, Math.round(Number(s.fiber) || 0))
          );
          const calories = protein * 4 + carbs * 4 + fat * 9;
          return {
            name: s.name,
            description: s.description,
            calories,
            protein,
            carbs,
            fat,
            fiber,
            whyItFits: s.whyItFits,
          };
        }
      );

      if (reconciled.length === 0) {
        return NextResponse.json({
          suggestions: buildCuratedFallback(body.slotLabel, body.remaining),
          usedFallback: true,
        });
      }

      return NextResponse.json({
        suggestions: reconciled,
        provider: result.provider,
        usedFallback: false,
      });
    } catch (providerErr) {
      console.warn(
        "suggest-meal falling back to curated Filipino meals:",
        providerErr instanceof Error ? providerErr.message : providerErr
      );
      return NextResponse.json({
        suggestions: buildCuratedFallback(body.slotLabel, body.remaining),
        usedFallback: true,
      });
    }
  } catch (err) {
    console.error("suggest-meal error:", err);
    return NextResponse.json(
      { error: "Failed to suggest meals." },
      { status: 500 }
    );
  }
}
