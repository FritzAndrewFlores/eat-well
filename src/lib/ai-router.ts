import { GoogleGenAI } from "@google/genai";
import { extractJson } from "@/lib/gemini";

export interface AiImageInput {
  base64: string;
  mimeType: string;
}

export interface GenerateJsonOptions {
  prompt: string;
  /** Compact JSON shape example for OpenAI-compatible providers (Groq, Mistral, OpenRouter, etc.) */
  jsonContract: string;
  /** Optional native Gemini responseSchema */
  geminiSchema?: Record<string, unknown>;
  image?: AiImageInput;
  temperature?: number;
}

export interface GenerateJsonResult<T> {
  data: T;
  provider: string;
  model: string;
}

interface OpenAiCompatProvider {
  name: string;
  apiKey: string | undefined;
  endpoint: string;
  textModels: string[];
  visionModels: string[];
  extraHeaders?: Record<string, string>;
}

function getOpenAiCompatProviders(): OpenAiCompatProvider[] {
  return [
    {
      name: "groq",
      apiKey: process.env.GROQ_API_KEY?.trim(),
      endpoint: "https://api.groq.com/openai/v1/chat/completions",
      textModels: [
        "llama-3.3-70b-versatile",
        "meta-llama/llama-4-scout-17b-16e-instruct",
      ],
      visionModels: ["meta-llama/llama-4-scout-17b-16e-instruct"],
    },
    {
      name: "mistral",
      apiKey: process.env.MISTRAL_API_KEY?.trim(),
      endpoint: "https://api.mistral.ai/v1/chat/completions",
      textModels: ["mistral-small-latest"],
      visionModels: ["mistral-small-latest", "pixtral-12b-2409"],
    },
    {
      name: "openrouter",
      apiKey: process.env.OPENROUTER_API_KEY?.trim(),
      endpoint: "https://openrouter.ai/api/v1/chat/completions",
      textModels: [
        "google/gemini-2.0-flash-exp:free",
        "meta-llama/llama-3.3-70b-instruct:free",
        "deepseek/deepseek-chat-v3-0324:free",
      ],
      visionModels: [
        "google/gemini-2.0-flash-exp:free",
        "meta-llama/llama-4-scout:free",
        "qwen/qwen2.5-vl-72b-instruct:free",
      ],
      extraHeaders: {
        "HTTP-Referer": "https://eat-well-eta.vercel.app",
        "X-Title": "Eat Well",
      },
    },
    {
      name: "cerebras",
      apiKey: process.env.CEREBRAS_API_KEY?.trim(),
      endpoint: "https://api.cerebras.ai/v1/chat/completions",
      textModels: ["llama-3.3-70b", "llama3.1-8b"],
      visionModels: [], // Text-only provider — skipped automatically for photo scans
    },
    {
      name: "github-models",
      apiKey: process.env.GITHUB_MODELS_TOKEN?.trim(),
      endpoint: "https://models.inference.ai.azure.com/chat/completions",
      textModels: ["gpt-4o-mini", "Llama-3.3-70B-Instruct"],
      visionModels: ["gpt-4o-mini"],
    },
    {
      name: "sambanova",
      apiKey: process.env.SAMBANOVA_API_KEY?.trim(),
      endpoint: "https://api.sambanova.ai/v1/chat/completions",
      textModels: [
        "Meta-Llama-3.3-70B-Instruct",
        "Llama-4-Scout-17B-16E-Instruct",
      ],
      visionModels: ["Llama-4-Scout-17B-16E-Instruct"],
    },
  ];
}

export function hasAnyAiProvider(req: Request, needsVision = false): boolean {
  const geminiKey =
    req.headers.get("x-gemini-api-key")?.trim() ||
    process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) return true;

  return getOpenAiCompatProviders().some(
    (p) => Boolean(p.apiKey) && (needsVision ? p.visionModels.length > 0 : p.textModels.length > 0)
  );
}

async function callGemini<T>(
  apiKey: string,
  options: GenerateJsonOptions
): Promise<GenerateJsonResult<T>> {
  const ai = new GoogleGenAI({ apiKey });
  const modelsToTry = [
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-2.0-flash",
  ];
  let lastError: unknown;

  for (const model of modelsToTry) {
    try {
      const contents = options.image
        ? [
            {
              role: "user" as const,
              parts: [
                { text: options.prompt },
                {
                  inlineData: {
                    mimeType: options.image.mimeType,
                    data: options.image.base64,
                  },
                },
              ],
            },
          ]
        : options.prompt;

      const response = await ai.models.generateContent({
        model,
        contents,
        config: {
          temperature: options.temperature ?? 0.15,
          responseMimeType: "application/json",
          ...(options.geminiSchema
            ? { responseSchema: options.geminiSchema }
            : {}),
        },
      });

      const parsed = extractJson<T>(response.text || "{}");
      return { data: parsed, provider: "gemini", model };
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError;
}

async function callOpenAiCompat<T>(
  provider: OpenAiCompatProvider,
  options: GenerateJsonOptions
): Promise<GenerateJsonResult<T>> {
  const models = options.image ? provider.visionModels : provider.textModels;
  let lastError: unknown;

  const systemContent = `You are a strict JSON API. Return ONLY a valid JSON object matching this exact schema (no markdown, no explanation):\n${options.jsonContract}`;

  for (const model of models) {
    try {
      const userContent = options.image
        ? [
            { type: "text", text: options.prompt },
            {
              type: "image_url",
              image_url: {
                url: `data:${options.image.mimeType};base64,${options.image.base64}`,
              },
            },
          ]
        : options.prompt;

      const body: Record<string, unknown> = {
        model,
        temperature: options.temperature ?? 0.15,
        messages: [
          { role: "system", content: systemContent },
          { role: "user", content: userContent },
        ],
      };

      // Most OpenAI-compatible endpoints support json_object mode for text; some vision models prefer prompt-only JSON
      if (!options.image || provider.name === "groq" || provider.name === "mistral" || provider.name === "github-models") {
        body.response_format = { type: "json_object" };
      }

      const res = await fetch(provider.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${provider.apiKey}`,
          ...(provider.extraHeaders || {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        throw new Error(
          `${provider.name}/${model} HTTP ${res.status}: ${errText.slice(0, 180)}`
        );
      }

      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const rawText = json.choices?.[0]?.message?.content;
      if (!rawText) {
        throw new Error(`${provider.name}/${model} returned empty content`);
      }

      const parsed = extractJson<T>(rawText);
      return { data: parsed, provider: provider.name, model };
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError;
}

/**
 * Cascades through every configured free AI provider in priority order:
 *   Gemini (AI Studio) -> Groq -> Mistral -> OpenRouter (:free) -> Cerebras -> GitHub Models -> SambaNova
 * Automatically skips providers without keys or without vision support (for image scans).
 */
export async function generateStructuredJson<T>(
  req: Request,
  options: GenerateJsonOptions
): Promise<GenerateJsonResult<T>> {
  const errors: string[] = [];

  // 1. Primary: Google Gemini (AI Studio)
  const geminiKey =
    req.headers.get("x-gemini-api-key")?.trim() ||
    process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    try {
      return await callGemini<T>(geminiKey, options);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`gemini: ${msg.slice(0, 140)}`);
    }
  }

  // 2. Automatic Fallback Chain across all configured OpenAI-compatible free providers
  const providers = getOpenAiCompatProviders();
  for (const provider of providers) {
    if (!provider.apiKey) continue;
    const models = options.image ? provider.visionModels : provider.textModels;
    if (models.length === 0) continue;

    try {
      return await callOpenAiCompat<T>(provider, options);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`${provider.name}: ${msg.slice(0, 140)}`);
    }
  }

  throw new Error(
    errors.length > 0
      ? `All configured AI providers failed: ${errors.join(" | ")}`
      : "No AI provider API keys configured."
  );
}
