import { NextResponse } from "next/server";
import { Type } from "@google/genai";
import { guardAiRequest } from "@/lib/api-auth";
import { generateStructuredJson, hasAnyAiProvider } from "@/lib/ai-router";
import {
  FILIPINO_PORTION_REFERENCE,
  reconcileFoodAnalysis,
  retrievePhilFctContext,
} from "@/lib/ai-guardrails";

const PARSE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING },
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          portion: {
            type: Type.STRING,
            description:
              "Exact quantity and gram equivalent, e.g. '200g cooked' or '1.5 cups (237g)'",
          },
          protein: { type: Type.NUMBER },
          carbs: { type: Type.NUMBER },
          fat: { type: Type.NUMBER },
          fiber: { type: Type.NUMBER },
        },
        required: ["name", "portion", "protein", "carbs", "fat", "fiber"],
      },
    },
  },
  required: ["name", "items"],
};

const PARSE_JSON_CONTRACT = `{
  "name": "Concise meal title",
  "items": [
    {
      "name": "Ingredient name",
      "portion": "150g cooked",
      "protein": 30,
      "carbs": 40,
      "fat": 8,
      "fiber": 2
    }
  ]
}`;

function localEstimate(text: string) {
  const lower = text.toLowerCase();
  const items: Array<{
    name: string;
    portion: string;
    protein: number;
    carbs: number;
    fat: number;
    fiber: number;
  }> = [];

  if (lower.includes("chicken")) {
    const gMatch = lower.match(/(\d+)\s*g\s*(?:grilled\s+|cooked\s+)?chicken/);
    const grams = gMatch
      ? Math.min(1000, Math.max(30, parseInt(gMatch[1], 10)))
      : 150;
    const scale = grams / 100;
    items.push({
      name: "Cooked Chicken Breast",
      portion: `${grams}g`,
      protein: Math.round(31 * scale),
      carbs: 0,
      fat: Math.round(3.6 * scale),
      fiber: 0,
    });
  }
  if (lower.includes("rice") || lower.includes("kanin")) {
    const riceMatch = lower.match(
      /(\d+(?:\.\d+)?)\s*(?:cups?|c\b)?\s*(?:white\s+|brown\s+|garlic\s+)?(?:rice|kanin)/
    );
    const cups = riceMatch
      ? Math.min(5, Math.max(0.25, parseFloat(riceMatch[1])))
      : 1;
    items.push({
      name: "Steamed White Rice",
      portion: `${cups} cup(s) (${Math.round(158 * cups)}g)`,
      protein: Math.round(4.3 * cups),
      carbs: Math.round(45 * cups),
      fat: Math.round(0.4 * cups),
      fiber: Math.round(0.8 * cups),
    });
  }
  if (lower.includes("egg") || lower.includes("itlog")) {
    const eggMatch = lower.match(
      /(\d+)\s*(?:boiled\s+|fried\s+|scrambled\s+|whole\s+)?(?:eggs?|itlog)/
    );
    const count = eggMatch
      ? Math.min(12, Math.max(1, parseInt(eggMatch[1], 10)))
      : 1;
    items.push({
      name: "Whole Eggs",
      portion: `${count} large (${count * 50}g)`,
      protein: Math.round(6.3 * count),
      carbs: Math.round(0.4 * count),
      fat: Math.round(4.8 * count),
      fiber: 0,
    });
  }
  if (lower.includes("whey") || lower.includes("protein shake")) {
    items.push({
      name: "Whey Protein Scoop",
      portion: "1 scoop (32g)",
      protein: 24,
      carbs: 3,
      fat: 1,
      fiber: 0,
    });
  }
  if (lower.includes("banana") || lower.includes("saba")) {
    items.push({
      name: "Banana",
      portion: "1 medium (118g)",
      protein: 1,
      carbs: 27,
      fat: 0,
      fiber: 3,
    });
  }
  if (lower.includes("oats") || lower.includes("oatmeal")) {
    items.push({
      name: "Rolled Oats",
      portion: "60g dry",
      protein: 8,
      carbs: 40,
      fat: 4,
      fiber: 6,
    });
  }

  if (items.length === 0) {
    items.push({
      name: text.trim().slice(0, 48) || "Logged Meal",
      portion: "1 serving",
      protein: 30,
      carbs: 45,
      fat: 12,
      fiber: 4,
    });
  }

  return {
    ...reconcileFoodAnalysis(
      { name: text.trim().slice(0, 48) || "Quick Meal", items },
      "Quick Meal"
    ),
    usedFallback: true,
  };
}

export async function POST(req: Request) {
  try {
    const blocked = await guardAiRequest(req);
    if (blocked) return blocked;

    const body = (await req.json()) as { text?: string };
    const text = body.text?.trim();
    if (!text) {
      return NextResponse.json(
        { error: "Enter a meal description." },
        { status: 400 }
      );
    }

    if (!hasAnyAiProvider(req, false)) {
      return NextResponse.json(localEstimate(text));
    }

    const philFctContext = retrievePhilFctContext(text);

    const prompt = `You are a precision sports nutritionist fluent in Filipino and global foods.
Break down every ingredient and exact quantity described in: "${text}"

Rules:
1. Respect exact gram weights, cup counts, piece counts, and cooking state (raw vs cooked, fried vs boiled/grilled) stated by the user. Unless stated as "raw" or "dry", treat meat/rice weights as cooked edible weight.
2. Cross-check against the matched DOST-FNRI PhilFCT & baseline densities below.
3. Output exact protein, total carbs, total fat, and dietary fiber in grams per item. Server code will compute exact Atwater calories (4*P + 4*C + 9*F) and sum all items.

${FILIPINO_PORTION_REFERENCE}
${philFctContext}`;

    try {
      const result = await generateStructuredJson<{
        name?: string;
        items?: Array<{
          name?: string;
          portion?: string;
          protein?: number;
          carbs?: number;
          fat?: number;
          fiber?: number;
        }>;
      }>(req, {
        prompt,
        jsonContract: PARSE_JSON_CONTRACT,
        geminiSchema: PARSE_RESPONSE_SCHEMA,
        temperature: 0.1,
      });

      const reconciled = reconcileFoodAnalysis(result.data, text.slice(0, 48));
      return NextResponse.json({
        ...reconciled,
        provider: result.provider,
        usedFallback: false,
      });
    } catch (providerErr) {
      console.warn(
        "parse-meal falling back to local estimator:",
        providerErr instanceof Error ? providerErr.message : providerErr
      );
      return NextResponse.json(localEstimate(text));
    }
  } catch (err) {
    console.error("parse-meal error:", err);
    return NextResponse.json(
      { error: "Failed to parse meal text." },
      { status: 500 }
    );
  }
}
