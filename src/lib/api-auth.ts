import { NextResponse } from "next/server";

interface RateBucket {
  count: number;
  resetAt: number;
}

const RATE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const MAX_REQUESTS_PER_WINDOW = 25;
const buckets = new Map<string, RateBucket>();

function checkRateLimit(key: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const existing = buckets.get(key);

  if (!existing || now > existing.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (existing.count >= MAX_REQUESTS_PER_WINDOW) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

async function verifyFirebaseIdToken(idToken: string): Promise<string | null> {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim();
  if (!apiKey) return null;

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(
        apiKey
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      users?: Array<{ localId?: string }>;
    };
    return data.users?.[0]?.localId || null;
  } catch {
    return null;
  }
}

/**
 * Protects /api/ai/* routes in production:
 * - Verifies Firebase Auth ID token in production when Firebase is configured
 * - Applies per-user / per-IP sliding-window rate limiting to protect Gemini quota
 */
export async function guardAiRequest(
  req: Request
): Promise<NextResponse | null> {
  const authHeader = req.headers.get("authorization") || "";
  const bearerToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";

  let uid: string | null = null;
  if (bearerToken) {
    uid = await verifyFirebaseIdToken(bearerToken);
  }

  const isProd = process.env.NODE_ENV === "production";
  const firebaseEnabled = Boolean(process.env.NEXT_PUBLIC_FIREBASE_API_KEY);

  if (isProd && firebaseEnabled && !uid) {
    return NextResponse.json(
      { error: "Please sign in with Google to use AI features." },
      { status: 401 }
    );
  }

  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const rateKey = uid ? `uid:${uid}` : `ip:${forwarded || "local"}`;
  const { allowed, retryAfterSec } = checkRateLimit(rateKey);

  if (!allowed) {
    return NextResponse.json(
      {
        error: `Rate limit reached. Please wait ${retryAfterSec}s before trying again.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(retryAfterSec) },
      }
    );
  }

  return null;
}
