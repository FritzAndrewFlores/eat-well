export interface ParsedGeminiMeal {
  name: string;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  calories: number;
  slotHint?: string;
}

function clampInt(val: number, max: number): number {
  if (!Number.isFinite(val) || val < 0) return 0;
  return Math.min(max, Math.round(val));
}

function buildResult(
  name: string,
  protein: number,
  carbs: number,
  fat: number,
  fiber: number,
  slotHint?: string
): ParsedGeminiMeal | null {
  const p = clampInt(protein, 500);
  const c = clampInt(carbs, 800);
  const f = clampInt(fat, 400);
  const fib = Math.min(c, clampInt(fiber, 200));
  const calories = p * 4 + c * 4 + f * 9;
  if (calories <= 0) return null;

  const cleanName =
    name
      .replace(/[*_`#[\]()]/g, "")
      .replace(/^(here is|estimated breakdown for( the)?|meal:?)\s+/i, "")
      .trim()
      .slice(0, 80) || "Gemini Meal";

  return {
    name: cleanName,
    protein: p,
    carbs: c,
    fat: f,
    fiber: fib,
    calories,
    slotHint: slotHint?.trim().toLowerCase() || undefined,
  };
}

function extractNameFromProse(text: string, fallback?: string): string {
  // 1. Bolded dish name like **Double Cheeseburger**
  const boldMatch = text.match(/\*\*([^*\n]{2,60})\*\*/);
  if (
    boldMatch &&
    !/^(total|item|protein|carbs|fat|fiber|estimated|calories)/i.test(
      boldMatch[1].trim()
    )
  ) {
    return boldMatch[1].trim();
  }
  // 2. "breakdown for the <Meal Name>"
  const forMatch = text.match(
    /(?:breakdown|macros|nutrition|estimate)\s+for\s+(?:the\s+|a\s+|an\s+)?([^(\n:]{2,55})/i
  );
  if (forMatch) return forMatch[1].trim();

  // 3. Pipe format prefix: "Double Cheeseburger | 61P 44C 65F"
  const pipeMatch = text.match(/^([^|\n]{2,60})\|/);
  if (pipeMatch && !/item|total/i.test(pipeMatch[1])) {
    return pipeMatch[1].trim();
  }

  // 4. First short non-header line if clean
  const firstLine = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(
      (l) =>
        l.length >= 3 &&
        l.length <= 55 &&
        !/^https?:\/\//i.test(l) &&
        !/^(here is|item\b|total\b|protein\b|estimated\b)/i.test(l)
    );
  if (firstLine && !/\d+\s*g\b/i.test(firstLine)) {
    return firstLine;
  }

  return fallback?.trim() || "Gemini Meal";
}

/**
 * Parses a meal shared or pasted from Gemini (zero API calls):
 * 1. Eat Well Quick-Log URL (`?quicklog=1&name=...&p=...&c=...&f=...&fib=...`)
 * 2. Compact shorthand (`Double Cheeseburger | 61P 44C 65F 4Fib`)
 * 3. Gemini Markdown or Android-flattened Total row (with or without 'g' units)
 * 4. Gemini Atwater formula including LaTeX `\times` (`4 × 61 + 4 × 44 + 9 × 65` or `4 \times 61 + ...`)
 * 5. Forward or reversed macro labels (`Protein: 61g` OR `61g Protein`)
 */
export function parseGeminiMealText(
  rawText: string,
  fallbackTitle?: string
): ParsedGeminiMeal | null {
  // Normalize non-breaking spaces and HTML multiplication entities
  const text = rawText
    .replace(/\u00a0/g, " ")
    .replace(/&times;/gi, "×")
    .trim();
  if (!text) return null;

  // 1. Check for embedded or standalone Quick-Log URL
  const urlMatches = text.match(/https?:\/\/[^\s)>"'\]]+/gi) || [];
  for (const rawUrl of urlMatches) {
    try {
      const parsedUrl = new URL(rawUrl);
      const sp = parsedUrl.searchParams;
      if (
        sp.get("quicklog") === "1" ||
        sp.get("log") === "1" ||
        (sp.has("p") && sp.has("c") && sp.has("f"))
      ) {
        const res = buildResult(
          sp.get("name") || fallbackTitle || "Gemini Meal",
          Number(sp.get("p") ?? sp.get("protein") ?? 0),
          Number(sp.get("c") ?? sp.get("carbs") ?? 0),
          Number(sp.get("f") ?? sp.get("fat") ?? 0),
          Number(sp.get("fib") ?? sp.get("fiber") ?? 0),
          sp.get("slot") || undefined
        );
        if (res) return res;
      }
    } catch {
      // Continue
    }
  }

  // 2. Compact macro shorthand: "61P 44C 65F" (+ optional "4Fib" / "4Fiber")
  const pShort = text.match(/\b(\d+(?:\.\d+)?)\s*g?\s*P\b/i);
  const cShort = text.match(/\b(\d+(?:\.\d+)?)\s*g?\s*C\b/i);
  const fShort = text.match(/\b(\d+(?:\.\d+)?)\s*g?\s*F\b(?!ib)/i);
  const fibShort = text.match(/\b(\d+(?:\.\d+)?)\s*g?\s*Fib(?:er)?\b/i);
  if (pShort && cShort && fShort) {
    const res = buildResult(
      extractNameFromProse(text, fallbackTitle),
      Number(pShort[1]),
      Number(cShort[1]),
      Number(fShort[1]),
      fibShort ? Number(fibShort[1]) : 0
    );
    if (res) return res;
  }

  // 3. Gemini table "Total" row (single-line or multi-line, with or without 'g')
  const totalBlockMatch = text.match(
    /(?:^|\n|\|)\s*\*{0,2}Total\*{0,2}\b([\s\S]{0,220})/i
  );
  if (totalBlockMatch) {
    // Stop at blank line or "Estimated" footer line so we don't bleed into the Atwater equation
    const block = totalBlockMatch[1].split(/\n\s*\n|Estimated\b/i)[0];
    const numsWithG = [...block.matchAll(/(\d+(?:\.\d+)?)\s*g\b/gi)].map((m) =>
      Number(m[1])
    );
    const nums =
      numsWithG.length >= 4
        ? numsWithG
        : [...block.matchAll(/\b(\d+(?:\.\d+)?)\b/g)].map((m) => Number(m[1]));

    if (nums.length >= 5) {
      const res = buildResult(
        extractNameFromProse(text, fallbackTitle),
        nums[1],
        nums[2],
        nums[3],
        nums[4]
      );
      if (res) return res;
    }
    if (nums.length === 4) {
      const res = buildResult(
        extractNameFromProse(text, fallbackTitle),
        nums[0],
        nums[1],
        nums[2],
        nums[3]
      );
      if (res) return res;
    }
    if (nums.length === 3) {
      const res = buildResult(
        extractNameFromProse(text, fallbackTitle),
        nums[0],
        nums[1],
        nums[2],
        0
      );
      if (res) return res;
    }
  }

  // 4. Gemini Atwater formula (Unicode ×, *, x, or LaTeX \times / \cdot)
  const atwaterMatch = text.match(
    /4\s*(?:[×x*]|\\times|\\cdot)\s*(\d+(?:\.\d+)?)\s*\+\s*4\s*(?:[×x*]|\\times|\\cdot)\s*(\d+(?:\.\d+)?)\s*\+\s*9\s*(?:[×x*]|\\times|\\cdot)\s*(\d+(?:\.\d+)?)/i
  );
  if (atwaterMatch) {
    const fibMatch =
      text.match(/fiber[:\s*()]+(\d+(?:\.\d+)?)\s*g?\b/i) ||
      text.match(/\b(\d+(?:\.\d+)?)\s*g?\s*fiber\b/i);
    const res = buildResult(
      extractNameFromProse(text, fallbackTitle),
      Number(atwaterMatch[1]),
      Number(atwaterMatch[2]),
      Number(atwaterMatch[3]),
      fibMatch ? Number(fibMatch[1]) : 0
    );
    if (res) return res;
  }

  // 5. Forward OR Reversed labeled macros:
  //    "Protein: 61g" / "Protein (g): 61" OR "61g protein" / "61 g of protein"
  const pLab =
    text.match(/protein(?:\s*\(g\))?[:\s*-]+(\d+(?:\.\d+)?)\s*g?\b/i) ||
    text.match(/\b(\d+(?:\.\d+)?)\s*g\s+(?:of\s+)?protein\b/i);
  const cLab =
    text.match(/carb(?:ohydrate)?s?(?:\s*\(g\))?[:\s*-]+(\d+(?:\.\d+)?)\s*g?\b/i) ||
    text.match(/\b(\d+(?:\.\d+)?)\s*g\s+(?:of\s+)?carb(?:ohydrate)?s?\b/i);
  const fLab =
    text.match(/(?:total\s+)?fats?(?:\s*\(g\))?[:\s*-]+(\d+(?:\.\d+)?)\s*g?\b/i) ||
    text.match(/\b(\d+(?:\.\d+)?)\s*g\s+(?:of\s+)?fats?\b/i);
  const fibLab =
    text.match(/fiber(?:\s*\(g\))?[:\s*-]+(\d+(?:\.\d+)?)\s*g?\b/i) ||
    text.match(/\b(\d+(?:\.\d+)?)\s*g\s+(?:of\s+)?fiber\b/i);

  if (pLab && cLab && fLab) {
    const res = buildResult(
      extractNameFromProse(text, fallbackTitle),
      Number(pLab[1]),
      Number(cLab[1]),
      Number(fLab[1]),
      fibLab ? Number(fibLab[1]) : 0
    );
    if (res) return res;
  }

  return null;
}
