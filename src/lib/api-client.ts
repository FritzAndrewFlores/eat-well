import { auth } from "@/lib/firebase";

export async function buildAiHeaders(
  geminiApiKey?: string
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (geminiApiKey) {
    headers["x-gemini-api-key"] = geminiApiKey;
  }
  try {
    const token = await auth?.currentUser?.getIdToken();
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
  } catch {
    // Offline or guest mode — proceed without auth header
  }
  return headers;
}
