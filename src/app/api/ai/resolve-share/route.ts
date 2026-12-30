import { NextResponse } from "next/server";
import { guardAiRequest } from "@/lib/api-auth";
import { generateStructuredJson, hasAnyAiProvider } from "@/lib/ai-router";
import { parseGeminiMealText } from "@/lib/gemini-parser";

const EXTRACT_CONTRACT = `{
  "name": "Dish name",
  "protein": 35,
  "carbs": 45,
  "fat": 15,
  "fiber": 3
}`;

function stripHtmlToText(html: string): string {
  // Pull meta description / og:description too (many share pages put the snippet there)
  const metaMatches = [
    ...html.matchAll(
      /<meta[^>]+(?:name|property)=["'](?:description|og:description|twitter:description|og:title)["'][^>]+content=["']([^"']+)["']/gi
    ),
    ...html.matchAll(
      /<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["'](?:description|og:description|twitter:description|og:title)["']/gi
    ),
  ].map((m) => m[1]);

  const bodyText = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, "\n")
    .replace(/&nbsp;/gi, " ")
    .replace(/&times;/gi, "×")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return [...metaMatches, bodyText].filter(Boolean).join("\n").slice(0, 12000);
}

const ALLOWED_SHARE_HOSTS = [
  "gemini.google.com",
  "g.co",
  "search.app",
  "share.google",
];

function isAllowedShareUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:") return false;
    return ALLOWED_SHARE_HOSTS.some(
      (h) => u.hostname === h || u.hostname.endsWith(`.${h}`)
    );
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  try {
    const blocked = await guardAiRequest(req);
    if (blocked) return blocked;

    const body = (await req.json()) as {
      text?: string;
      title?: string;
      url?: string;
    };

    const rawCombined = [body.title, body.text, body.url]
      .filter(Boolean)
      .join("\n")
      .trim();

    console.info(
      "[resolve-share] payload preview:",
      JSON.stringify({
        title: (body.title || "").slice(0, 80),
        url: (body.url || "").slice(0, 140),
        textLen: (body.text || "").length,
        textHead: (body.text || "").slice(0, 240),
      })
    );

    if (!rawCombined) {
      return NextResponse.json(
        { error: "Empty share payload." },
        { status: 400 }
      );
    }

    // 1. Try local deterministic parser first
    const direct = parseGeminiMealText(rawCombined, body.title);
    if (direct) {
      return NextResponse.json({ meal: direct, source: "local" });
    }

    // 2. If Android Gemini shared a public link (g.co/gemini/share, gemini.google.com/share, search.app), fetch it
    let candidateText = rawCombined;
    const urlMatches = rawCombined.match(/https?:\/\/[^\s)>"'\]]+/gi) || [];
    const shareLink = urlMatches.find(isAllowedShareUrl);

    if (shareLink) {
      try {
        const res = await fetch(shareLink, {
          redirect: "follow",
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36",
            Accept: "text/html,application/xhtml+xml",
          },
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          const html = await res.text();
          const extracted = stripHtmlToText(html);
          const fromPage = parseGeminiMealText(extracted, body.title);
          if (fromPage) {
            return NextResponse.json({ meal: fromPage, source: "share_url" });
          }
          if (extracted.length > 40) {
            candidateText = `${rawCombined}\n\n${extracted.slice(0, 5000)}`;
          }
        }
      } catch (fetchErr) {
        console.warn("[resolve-share] link fetch failed:", fetchErr);
      }
    }

    // 3. If text has food/nutrition content (not just a bare opaque URL), use fast Groq text LLM to extract macros
    const strippedUrls = candidateText.replace(/https?:\/\/\S+/g, "").trim();
    if (strippedUrls.length >= 4 && hasAnyAiProvider(req, false)) {
      const result = await generateStructuredJson<{
        name?: string;
        protein?: number;
        carbs?: number;
        fat?: number;
        fiber?: number;
      }>(req, {
        prompt: `Extract or estimate the total meal name, protein (g), carbs (g), fat (g), and fiber (g) from this shared text:\n\n${strippedUrls.slice(0, 4000)}`,
        jsonContract: EXTRACT_CONTRACT,
        temperature: 0.1,
      });

      const p = Math.max(0, Math.round(Number(result.data.protein) || 0));
      const c = Math.max(0, Math.round(Number(result.data.carbs) || 0));
      const f = Math.max(0, Math.round(Number(result.data.fat) || 0));
      const fib = Math.min(c, Math.max(0, Math.round(Number(result.data.fiber) || 0)));
      const calories = p * 4 + c * 4 + f * 9;

      if (calories > 0) {
        return NextResponse.json({
          meal: {
            name: (result.data.name || body.title || "Gemini Meal").trim().slice(0, 80),
            protein: p,
            carbs: c,
            fat: f,
            fiber: fib,
            calories,
          },
          source: result.provider,
        });
      }
    }

    return NextResponse.json(
      {
        error: shareLink
          ? "Gemini shared a link without readable text — tap Copy on Gemini's reply, then tap Paste from Gemini."
          : "Could not read macros from shared content — tap Copy in Gemini, then Paste from Gemini.",
      },
      { status: 422 }
    );
  } catch (err) {
    console.error("resolve-share error:", err);
    return NextResponse.json(
      { error: "Failed to resolve shared meal." },
      { status: 500 }
    );
  }
}
