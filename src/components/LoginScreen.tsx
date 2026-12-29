"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { signInWithPopup, signInWithRedirect } from "firebase/auth";
import { auth, googleProvider } from "@/lib/firebase";

interface LoginScreenProps {
  onContinueAsGuest: () => void;
}

export function LoginScreen({ onContinueAsGuest }: LoginScreenProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleLogin = async () => {
    if (!auth) {
      setError("Firebase Authentication is not configured.");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || "";
      if (
        code === "auth/popup-blocked" ||
        code === "auth/cancelled-popup-request"
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          setError(
            redirectErr instanceof Error
              ? redirectErr.message
              : "Could not complete Google sign-in."
          );
        }
      } else if (code === "auth/unauthorized-domain") {
        const host =
          typeof window !== "undefined" ? window.location.hostname : "localhost";
        setError(
          `Domain "${host}" is not authorized yet. Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains.`
        );
      } else if (code !== "auth/popup-closed-by-user") {
        setError(
          err instanceof Error ? err.message : "Google sign-in failed."
        );
      }
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#050606] flex justify-center">
      <main
        className="relative flex w-full max-w-[440px] min-h-dvh flex-col items-center justify-center px-7 text-center sm:border-x sm:border-white/[0.06] overflow-hidden"
        style={{
          background:
            "radial-gradient(circle at 50% 42%, rgba(34, 88, 62, 0.42) 0%, rgba(14, 30, 22, 0.92) 48%, #0A1410 100%)",
        }}
      >
        {/* Subtle ambient emblem behind heading (Bitalyze login reference) */}
        <div className="pointer-events-none absolute left-1/2 top-[44%] -translate-x-1/2 -translate-y-1/2 opacity-25 blur-[2px]">
          <img
            src="/icon-512.png"
            alt="Eat Well"
            className="h-28 w-28 rounded-[26px] shadow-2xl"
          />
        </div>

        <div className="relative z-10 w-full space-y-6">
          <div className="space-y-2.5">
            <h1 className="text-[34px] font-extrabold leading-[1.06] tracking-tight text-white uppercase">
              LOGIN TO
              <br />
              CONNECT
            </h1>
            <p className="text-sm text-white/75">
              Track your activity and save your progress.
            </p>
          </div>

          <div className="pt-2 space-y-3">
            <button
              type="button"
              disabled={loading}
              onClick={handleGoogleLogin}
              className="flex w-full items-center justify-center gap-3 rounded-full border border-white/25 bg-white/[0.06] px-6 py-4 text-xs font-bold tracking-wider text-white uppercase backdrop-blur-md transition-all hover:bg-white/[0.12] active:scale-[0.98] disabled:opacity-60"
            >
              {loading ? (
                <Loader2 className="h-5 w-5 animate-spin text-white" />
              ) : (
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white">
                  <svg viewBox="0 0 24 24" className="h-4 w-4">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    />
                  </svg>
                </span>
              )}
              <span>
                {loading ? "Connecting..." : "Continue with Google"}
              </span>
            </button>

            {error && (
              <p className="rounded-xl border border-[#E05D5D]/35 bg-[#E05D5D]/15 px-3.5 py-2 text-xs text-[#FCA5A5]">
                {error}
              </p>
            )}

            <button
              type="button"
              onClick={onContinueAsGuest}
              className="pt-1 text-xs font-medium text-white/45 hover:text-white/80 transition-colors"
            >
              Continue offline without account
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
