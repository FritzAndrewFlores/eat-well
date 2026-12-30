import https from "node:https";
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

const ALLOWED_SHARE_HOSTS = [
  "gemini.google",
  "share.gemini.google",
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

/**
 * Node https requester with 128KB maxHeaderSize (Gemini share pages send >16KB CSP/Cookie headers,
 * which overflows standard Node undici fetch).
 */
function httpsRequestLargeHeaders(
  urlStr: string,
  opts: {
    method?: "GET" | "POST";
    headers?: Record<string, string>;
    body?: string;
  } = {},
  redirectsLeft = 5
): Promise<{ status: number; finalUrl: string; body: string }> {
  return new Promise((resolve, reject) => {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(urlStr);
    } catch (e) {
      reject(e);
      return;
    }

    const req = https.request(
      {
        method: opts.method || "GET",
        hostname: parsedUrl.hostname,
        path: parsedUrl.pathname + parsedUrl.search,
        maxHeaderSize: 131072,
        timeout: 9000,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,*/*",
          ...(opts.headers || {}),
        },
      },
      (res) => {
        const code = res.statusCode || 0;
        if (
          code >= 300 &&
          code < 400 &&
          res.headers.location &&
          redirectsLeft > 0
        ) {
          const nextUrl = new URL(res.headers.location, urlStr).toString();
          res.resume();
          if (!isAllowedShareUrl(nextUrl)) {
            reject(new Error("Redirected to non-whitelisted host"));
            return;
          }
          resolve(httpsRequestLargeHeaders(nextUrl, {}, redirectsLeft - 1));
          return;
        }

        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () =>
          resolve({
            status: code,
            finalUrl: urlStr,
            body: Buffer.concat(chunks).toString("utf8"),
          })
        );
      }
    );

    req.on("timeout", () => {
      req.destroy(new Error("Share fetch timeout"));
    });
    req.on("error", reject);
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

function collectStringsFromNestedJson(node: unknown, out: string[]): void {
  if (typeof node === "string") {
    if (node.length >= 4 && !node.startsWith("https://lh3.")) {
      out.push(node);
    }
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      collectStringsFromNestedJson(item, out);
    }
  }
}

/**
 * Resolves a public Gemini share URL (`https://share.gemini.google/...` -> `gemini.google.com/share/<id>`)
 * and fetches the shared turn text via Gemini's public `ujx1Bf` RPC.
 */
async function fetchGeminiShareTranscript(shareUrl: string): Promise<string> {
  const { finalUrl, body } = await httpsRequestLargeHeaders(shareUrl);
  const finalParsed = new URL(finalUrl);
  const shareMatch = finalParsed.pathname.match(/\/share\/([a-zA-Z0-9_-]+)/);
  if (!shareMatch) return "";

  const shareId = shareMatch[1];
  const bl = body.match(/"cfb2h":"([^"]+)"/)?.[1] || "";

  const fReq = JSON.stringify([
    [["ujx1Bf", JSON.stringify([null, shareId]), null, "generic"]],
  ]);
  const rpcUrl = `https://gemini.google.com/_/BardChatUi/data/batchexecute?rpcids=ujx1Bf&source-path=%2Fshare%2F${encodeURIComponent(
    shareId
  )}${bl ? `&bl=${encodeURIComponent(bl)}` : ""}&rt=c`;

  const rpcRes = await httpsRequestLargeHeaders(rpcUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
    },
    body: `f.req=${encodeURIComponent(fReq)}&`,
  });

  if (rpcRes.status < 200 || rpcRes.status >= 300) return "";

  const wrbLine = rpcRes.body
    .split("\n")
    .find((l) => l.trim().startsWith('[["wrb.fr"'));
  if (!wrbLine) return "";

  const outer = JSON.parse(wrbLine) as Array<[string, string, string | null]>;
  const payloadJsonStr = outer?.[0]?.[2];
  if (!payloadJsonStr) return "";

  const nested = JSON.parse(payloadJsonStr) as unknown;
  const strings: string[] = [];
  collectStringsFromNestedJson(nested, strings);

  // Put longest markdown response chunks first so full response + quicklog link is prioritized
  const richChunks = strings
    .filter(
      (s) =>
        s.includes("quicklog=") ||
        s.includes("Total") ||
        s.includes("Protein") ||
        s.includes("kcal")
    )
    .sort((a, b) => b.length - a.length);

  return (richChunks.length > 0 ? richChunks : strings).join("\n\n");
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

    if (!rawCombined) {
      return NextResponse.json(
        { error: "Empty share payload." },
        { status: 400 }
      );
    }

    // 1. Fast local deterministic parser if text/URL already contains macros
    const direct = parseGeminiMealText(rawCombined, body.title);
    if (direct) {
      return NextResponse.json({ meal: direct, source: "local" });
    }

    // 2. Resolve public Gemini share link (`https://share.gemini.google/...`, `g.co`, etc.)
    let candidateText = rawCombined;
    const urlMatches = rawCombined.match(/https?:\/\/[^\s)>"'\]]+/gi) || [];
    const shareLink = urlMatches.find(isAllowedShareUrl);

    if (shareLink) {
      try {
        const transcript = await fetchGeminiShareTranscript(shareLink);
        if (transcript) {
          const fromShare = parseGeminiMealText(transcript, body.title);
          if (fromShare) {
            return NextResponse.json({
              meal: fromShare,
              source: "gemini_share",
            });
          }
          candidateText = transcript;
        }
      } catch (fetchErr) {
        console.warn("[resolve-share] Gemini share fetch failed:", fetchErr);
      }
    }

    // 3. Fallback: if we have readable meal prose without structured macros, extract via fast Groq text LLM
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
      const fib = Math.min(
        c,
        Math.max(0, Math.round(Number(result.data.fiber) || 0))
      );
      const calories = p * 4 + c * 4 + f * 9;

      if (calories > 0) {
        return NextResponse.json({
          meal: {
            name: (result.data.name || body.title || "Gemini Meal")
              .trim()
              .slice(0, 80),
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
        error:
          "Could not extract macros from that link. Tap Copy on Gemini's reply, then tap Paste from Clipboard below.",
      },
      { status: 422 }
    );
  } catch (err) {
    console.error("resolve-share error:", err);
    return NextResponse.json(
      { error: "Failed to import shared meal." },
      { status: 500 }
    );
  }
}
