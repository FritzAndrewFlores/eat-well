import { NextResponse } from "next/server";
import { Type } from "@google/genai";
import { guardAiRequest } from "@/lib/api-auth";
import { generateStructuredJson, hasAnyAiProvider } from "@/lib/ai-router";
import {
  FILIPINO_PORTION_REFERENCE,
  reconcileFoodAnalysis,
  retrievePhilFctContext,
} from "@/lib/ai-guardrails";

const SCAN_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING },
    confidenceNote: { type: Type.STRING },
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          portion: {
            type: Type.STRING,
            description:
              "Include estimated cooked weight in grams, e.g. '1 cup (158g)' or '145g cooked'",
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
  required: ["name", "confidenceNote", "items"],
};

const SCAN_JSON_CONTRACT = `{
  "name": "Overall dish name",
  "confidenceNote": "Short note on visual portion confidence",
  "items": [
    {
      "name": "Component name",
      "portion": "150g cooked",
      "protein": 30,
      "carbs": 40,
      "fat": 10,
      "fiber": 2
    }
  ]
}`;

export async function POST(req: Request) {
  try {
    const blocked = await guardAiRequest(req);
    if (blocked) return blocked;

    const body = (await req.json()) as {
      imageBase64?: string;
      mimeType?: string;
      note?: string;
    };

    if (!body.imageBase64) {
      return NextResponse.json(
        { error: "No image provided." },
        { status: 400 }
      );
    }

    if (!hasAnyAiProvider(req, true)) {
      const demo = reconcileFoodAnalysis({
        name: body.note?.trim() || "Chicken Adobo with White Rice",
        confidenceNote:
          "Demo estimate (add GEMINI_API_KEY, GROQ_API_KEY, MISTRAL_API_KEY, or OPENROUTER_API_KEY for live photo vision).",
        items: [
          {
            name: "Braised Chicken Adobo",
            portion: "150g cooked",
            protein: 38,
            carbs: 4,
            fat: 14,
            fiber: 0,
          },
          {
            name: "Steamed White Rice",
            portion: "1 cup (158g)",
            protein: 4,
            carbs: 45,
            fat: 0,
            fiber: 1,
          },
        ],
      });
      return NextResponse.json({ ...demo, usedFallback: true });
    }

    const base64Data = body.imageBase64.includes(",")
      ? body.imageBase64.split(",")[1]
      : body.imageBase64;

    const hintContext = retrievePhilFctContext(body.note);

    const prompt = `You are a clinical sports dietitian and computer-vision portion analyst specializing in Filipino dishes (ulam, silog, carinderia meals, street foods, fast food) and global fitness meals.

Analyze this meal photo systematically:
1. Identify every distinct food component on the plate/bowl/container, plus visible sauces, gravies, breading, or frying oil sheen.
2. Estimate each component's cooked gram weight using visual reference cues (standard dinner plate ~24-26cm diameter, standard rice cup dome ~158g cooked, palm-sized meat cut ~120-150g cooked, whole egg ~50g).
3. Account for cooking method: deep-fried/breaded items absorb +6-12g fat; gata (coconut milk) or peanut sauces add fat; sweet marinades (tocino, bbq, bistek/adobo glaze) add carbs.
4. Compute exact protein, total carbs, total fat, and dietary fiber in grams for each item based on its estimated gram weight.
${body.note ? `\nUser hint (treat user-stated quantities/ingredients as ground truth): "${body.note}"` : ""}

${FILIPINO_PORTION_REFERENCE}
${hintContext}

Return strict JSON matching the schema. Server code will compute exact Atwater calories (4*P + 4*C + 9*F) and sum all items.`;

    const result = await generateStructuredJson<{
      name?: string;
      confidenceNote?: string;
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
      jsonContract: SCAN_JSON_CONTRACT,
      geminiSchema: SCAN_RESPONSE_SCHEMA,
      image: {
        base64: base64Data,
        mimeType: body.mimeType || "image/jpeg",
      },
      temperature: 0.15,
    });

    const reconciled = reconcileFoodAnalysis(result.data, "Scanned Meal");
    return NextResponse.json({
      ...reconciled,
      provider: result.provider,
      usedFallback: false,
    });
  } catch (err) {
    console.error("scan-food error:", err);
    return NextResponse.json(
      {
        error:
          "All configured vision AI providers are currently at quota. Try again shortly or add another free provider key.",
      },
      { status: 503 }
    );
  }
}
