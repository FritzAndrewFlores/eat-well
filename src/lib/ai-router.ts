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

/**
 * In-memory Circuit Breaker state (persists across warm invocations on Vercel Fluid Compute).
 * Maps provider name or `provider:model` key -> epoch ms when cooldown expires.
 */
const providerCooldownUntil = new Map<string, number>();
const modelCooldownUntil = new Map<string, number>();

const COOLDOWN_AUTH_MS = 60 * 60 * 1000; // 60 min for invalid/expired key (401/403)
const COOLDOWN_BILLING_MS = 30 * 60 * 1000; // 30 min for hard account quota/billing (402)
const COOLDOWN_RATELIMIT_MS = 5 * 60 * 1000; // 5 min default for 429 rate limit
const COOLDOWN_TRANSIENT_MS = 30 * 1000; // 30 sec for 5xx / timeout

function cleanApiKey(raw: string | undefined | null): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed || trimmed.toUpperCase() === "DISABLED") return undefined;
  return trimmed;
}

function isProviderCooledDown(providerName: string): boolean {
  const until = providerCooldownUntil.get(providerName);
  if (!until) return false;
  if (Date.now() >= until) {
    providerCooldownUntil.delete(providerName);
    return false;
  }
  return true;
}

function isModelCooledDown(providerName: string, model: string): boolean {
  const key = `${providerName}:${model}`;
  const until = modelCooldownUntil.get(key);
  if (!until) return false;
  if (Date.now() >= until) {
    modelCooldownUntil.delete(key);
    return false;
  }
  return true;
}

function parseRetryAfterMs(headerVal: string | null): number | undefined {
  if (!headerVal) return undefined;
  const secs = Number(headerVal);
  if (Number.isFinite(secs) && secs > 0) {
    return Math.min(3600, Math.max(15, secs)) * 1000;
  }
  return undefined;
}

function recordFailure(
  providerName: string,
  model: string,
  status: number | undefined,
  message: string,
  retryAfterMs?: number
): "abort_provider" | "next_model" {
  const lower = message.toLowerCase();
  const now = Date.now();

  // 1. Hard Auth / Expired Key -> trip entire provider immediately (don't waste calls on backup models)
  if (
    status === 401 ||
    status === 403 ||
    lower.includes("api_key_invalid") ||
    lower.includes("invalid_api_key") ||
    lower.includes("invalid api key") ||
    lower.includes("permission_denied") ||
    lower.includes("bad credentials") ||
    lower.includes("unauthorized")
  ) {
    providerCooldownUntil.set(providerName, now + COOLDOWN_AUTH_MS);
    return "abort_provider";
  }

  // 2. Hard Account Quota / Billing Exhausted -> trip entire provider for 30 min
  if (
    status === 402 ||
    lower.includes("insufficient_quota") ||
    lower.includes("credit balance") ||
    lower.includes("billing")
  ) {
    providerCooldownUntil.set(providerName, now + COOLDOWN_BILLING_MS);
    return "abort_provider";
  }

  // 3. Per-Model Rate Limit / Daily Cap (429 / RESOURCE_EXHAUSTED) -> cool down this model, try sibling model
  if (
    status === 429 ||
    lower.includes("429") ||
    lower.includes("resource_exhausted") ||
    lower.includes("rate_limit") ||
    lower.includes("too many requests")
  ) {
    modelCooldownUntil.set(
      `${providerName}:${model}`,
      now + (retryAfterMs ?? COOLDOWN_RATELIMIT_MS)
    );
    return "next_model";
  }

  // 4. Transient 5xx / Overloaded / Timeout -> short 30s model cooldown
  if (
    (status && status >= 500) ||
    lower.includes("503") ||
    lower.includes("unavailable") ||
    lower.includes("overloaded") ||
    lower.includes("timeout") ||
    lower.includes("abort")
  ) {
    modelCooldownUntil.set(
      `${providerName}:${model}`,
      now + COOLDOWN_TRANSIENT_MS
    );
    return "next_model";
  }

  return "next_model";
}

function getProvidersByName(): Record<string, OpenAiCompatProvider> {
  return {
    groq: {
      name: "groq",
      apiKey: cleanApiKey(process.env.GROQ_API_KEY),
      endpoint: "https://api.groq.com/openai/v1/chat/completions",
      textModels: [
        "llama-3.3-70b-versatile",
        "meta-llama/llama-4-scout-17b-16e-instruct",
      ],
      visionModels: ["meta-llama/llama-4-scout-17b-16e-instruct"],
    },
    mistral: {
      name: "mistral",
      apiKey: cleanApiKey(process.env.MISTRAL_API_KEY),
      endpoint: "https://api.mistral.ai/v1/chat/completions",
      textModels: ["mistral-small-latest"],
      visionModels: ["mistral-small-latest", "pixtral-12b-2409"],
    },
    "github-models": {
      name: "github-models",
      apiKey: cleanApiKey(process.env.GITHUB_MODELS_TOKEN),
      endpoint: "https://models.inference.ai.azure.com/chat/completions",
      textModels: ["gpt-4o-mini", "Llama-3.3-70B-Instruct"],
      visionModels: ["gpt-4o-mini"],
    },
    openrouter: {
      name: "openrouter",
      apiKey: cleanApiKey(process.env.OPENROUTER_API_KEY),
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
    sambanova: {
      name: "sambanova",
      apiKey: cleanApiKey(process.env.SAMBANOVA_API_KEY),
      endpoint: "https://api.sambanova.ai/v1/chat/completions",
      textModels: [
        "Meta-Llama-3.3-70B-Instruct",
        "Llama-4-Scout-17B-16E-Instruct",
      ],
      visionModels: ["Llama-4-Scout-17B-16E-Instruct"],
    },
    cerebras: {
      name: "cerebras",
      apiKey: cleanApiKey(process.env.CEREBRAS_API_KEY),
      endpoint: "https://api.cerebras.ai/v1/chat/completions",
      textModels: ["llama-3.3-70b", "llama3.1-8b"],
      visionModels: [],
    },
  };
}

/**
 * Task-aware provider sequence:
 * - Vision (photo food scanning): prioritizes strongest multimodal accuracy first.
 * - Text (schedules, meal parsing, meal suggestions): prioritizes ultra-low-latency 70B JSON inference first.
 */
const VISION_ORDER = [
  "gemini",
  "groq",
  "mistral",
  "github-models",
  "openrouter",
  "sambanova",
] as const;

const TEXT_ORDER = [
  "groq",
  "gemini",
  "sambanova",
  "cerebras",
  "mistral",
  "github-models",
  "openrouter",
] as const;

export function hasAnyAiProvider(req: Request, needsVision = false): boolean {
  const geminiKey =
    cleanApiKey(req.headers.get("x-gemini-api-key")) ||
    cleanApiKey(process.env.GEMINI_API_KEY);
  if (geminiKey) return true;

  const map = getProvidersByName();
  return Object.values(map).some(
    (p) =>
      Boolean(p.apiKey) &&
      (needsVision ? p.visionModels.length > 0 : p.textModels.length > 0)
  );
}

async function callGemini<T>(
  apiKey: string,
  options: GenerateJsonOptions
): Promise<GenerateJsonResult<T>> {
  if (isProviderCooledDown("gemini")) {
    throw new Error("gemini skipped (circuit breaker active)");
  }

  const ai = new GoogleGenAI({ apiKey });
  const modelsToTry = [
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-2.0-flash",
  ];
  let lastError: unknown;

  for (const model of modelsToTry) {
    if (isModelCooledDown("gemini", model)) continue;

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
      modelCooldownUntil.delete(`gemini:${model}`);
      return { data: parsed, provider: "gemini", model };
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const statusMatch = msg.match(/\b(401|402|403|429|500|502|503|504)\b/);
      const status = statusMatch ? Number(statusMatch[1]) : undefined;
      const action = recordFailure("gemini", model, status, msg);
      if (action === "abort_provider") break;
    }
  }

  throw lastError ?? new Error("gemini models cooling down");
}

async function callOpenAiCompat<T>(
  provider: OpenAiCompatProvider,
  options: GenerateJsonOptions
): Promise<GenerateJsonResult<T>> {
  if (isProviderCooledDown(provider.name)) {
    throw new Error(`${provider.name} skipped (circuit breaker active)`);
  }

  const models = options.image ? provider.visionModels : provider.textModels;
  let lastError: unknown;

  const systemContent = `You are a strict JSON API. Return ONLY a valid JSON object matching this exact schema (no markdown, no explanation):\n${options.jsonContract}`;

  for (const model of models) {
    if (isModelCooledDown(provider.name, model)) continue;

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

      if (
        !options.image ||
        provider.name === "groq" ||
        provider.name === "mistral" ||
        provider.name === "github-models"
      ) {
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
        signal: AbortSignal.timeout(14000),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        const retryAfterMs = parseRetryAfterMs(res.headers.get("retry-after"));
        const action = recordFailure(
          provider.name,
          model,
          res.status,
          errText,
          retryAfterMs
        );
        const err = new Error(
          `${provider.name}/${model} HTTP ${res.status}: ${errText.slice(0, 160)}`
        );
        lastError = err;
        if (action === "abort_provider") break;
        continue;
      }

      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const rawText = json.choices?.[0]?.message?.content;
      if (!rawText) {
        throw new Error(`${provider.name}/${model} returned empty content`);
      }

      const parsed = extractJson<T>(rawText);
      modelCooldownUntil.delete(`${provider.name}:${model}`);
      return { data: parsed, provider: provider.name, model };
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const action = recordFailure(provider.name, model, undefined, msg);
      if (action === "abort_provider") break;
    }
  }

  throw lastError ?? new Error(`${provider.name} models cooling down`);
}

/**
 * Task-aware, circuit-breaker-protected multi-provider JSON generator.
 */
export async function generateStructuredJson<T>(
  req: Request,
  options: GenerateJsonOptions
): Promise<GenerateJsonResult<T>> {
  const errors: string[] = [];
  const geminiKey =
    cleanApiKey(req.headers.get("x-gemini-api-key")) ||
    cleanApiKey(process.env.GEMINI_API_KEY);
  const providersMap = getProvidersByName();
  const sequence = options.image ? VISION_ORDER : TEXT_ORDER;

  for (const name of sequence) {
    if (name === "gemini") {
      if (!geminiKey) continue;
      try {
        return await callGemini<T>(geminiKey, options);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`gemini: ${msg.slice(0, 120)}`);
        continue;
      }
    }

    const provider = providersMap[name];
    if (!provider || !provider.apiKey) continue;
    const models = options.image ? provider.visionModels : provider.textModels;
    if (models.length === 0) continue;

    try {
      return await callOpenAiCompat<T>(provider, options);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`${provider.name}: ${msg.slice(0, 120)}`);
    }
  }

  throw new Error(
    errors.length > 0
      ? `All configured AI providers failed: ${errors.join(" | ")}`
      : "No AI provider API keys configured."
  );
}
