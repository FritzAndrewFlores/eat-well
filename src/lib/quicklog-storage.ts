import { parseGeminiMealText } from "@/lib/gemini-parser";

export interface QuickLogPayload {
  name: string;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  calories: number;
  slotHint?: string;
}

const STORAGE_KEY = "eatwell_pending_quicklog";
const RAW_SHARE_KEY = "eatwell_pending_raw_share";

export interface RawSharePayload {
  title?: string;
  text?: string;
  url?: string;
}

export interface QuickLogConsumeResult {
  payload: QuickLogPayload | null;
  rawShare: RawSharePayload | null;
}

function clampNum(raw: string | null, max = 5000): number {
  if (!raw) return 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(max, Math.round(n));
}

/**
 * Reads `?quicklog=1&...` or Android Share Target (`share_title`, `share_text`, `share_url`)
 * from the URL (or sessionStorage if preserved across login/sync) and cleans the URL bar.
 */
export function consumePendingQuickLog(): QuickLogConsumeResult {
  if (typeof window === "undefined") return { payload: null, rawShare: null };

  const params = new URLSearchParams(window.location.search);
  const isQuickLog =
    params.get("quicklog") === "1" ||
    params.get("quicklog") === "true" ||
    params.get("log") === "1";

  const shareText = params.get("share_text") || params.get("text") || "";
  const shareUrl = params.get("share_url") || params.get("url") || "";
  const shareTitle = params.get("share_title") || params.get("title") || "";
  const isAndroidShare = Boolean(shareText || shareUrl || shareTitle);

  if (isQuickLog || isAndroidShare) {
    let payload: QuickLogPayload | null = null;

    if (isQuickLog) {
      const name = (params.get("name") || "Logged Meal").trim().slice(0, 80);
      const protein = clampNum(params.get("p") ?? params.get("protein"), 500);
      const carbs = clampNum(params.get("c") ?? params.get("carbs"), 800);
      const fat = clampNum(params.get("f") ?? params.get("fat"), 400);
      const fiber = Math.min(
        carbs,
        clampNum(params.get("fib") ?? params.get("fiber"), 200)
      );
      const computedKcal = protein * 4 + carbs * 4 + fat * 9;
      const rawKcal = clampNum(
        params.get("kcal") ?? params.get("calories"),
        8000
      );
      const calories = computedKcal > 0 ? computedKcal : rawKcal;
      const slotHint =
        (params.get("slot") || "").trim().toLowerCase() || undefined;

      payload = { name, protein, carbs, fat, fiber, calories, slotHint };
    } else {
      const combined = [shareTitle, shareText, shareUrl]
        .filter(Boolean)
        .join("\n");
      payload = parseGeminiMealText(combined, shareTitle || undefined);
    }

    // Clean query params immediately so a refresh won't re-trigger the sheet
    window.history.replaceState({}, "", window.location.pathname);

    if (payload) {
      try {
        window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
        window.sessionStorage.removeItem(RAW_SHARE_KEY);
      } catch {
        // Ignore storage quota errors
      }
      return { payload, rawShare: null };
    }

    const rawShare: RawSharePayload = {
      title: shareTitle || undefined,
      text: shareText || undefined,
      url: shareUrl || undefined,
    };
    try {
      window.sessionStorage.setItem(RAW_SHARE_KEY, JSON.stringify(rawShare));
    } catch {
      // Ignore
    }
    return { payload: null, rawShare };
  }

  try {
    const saved = window.sessionStorage.getItem(STORAGE_KEY);
    if (saved) {
      return {
        payload: JSON.parse(saved) as QuickLogPayload,
        rawShare: null,
      };
    }
    const savedRaw = window.sessionStorage.getItem(RAW_SHARE_KEY);
    if (savedRaw) {
      return {
        payload: null,
        rawShare: JSON.parse(savedRaw) as RawSharePayload,
      };
    }
  } catch {
    // Ignore parse errors
  }

  return { payload: null, rawShare: null };
}

export function clearPendingQuickLog(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
    window.sessionStorage.removeItem(RAW_SHARE_KEY);
  } catch {
    // Ignore
  }
}
