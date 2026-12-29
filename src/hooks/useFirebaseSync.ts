"use client";

import { useEffect, useRef, useState } from "react";
import { onAuthStateChanged, signOut, User } from "firebase/auth";
import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { auth, db, isFirebaseConfigured } from "@/lib/firebase";
import { useEatWellStore } from "@/store/useEatWellStore";
import { DailyLog, SchedulePreset, UserProfile, WeightEntry } from "@/types/nutrition";

function sanitizeDailyLogsForCloud(
  logs: Record<string, DailyLog>
): Record<string, DailyLog> {
  const out: Record<string, DailyLog> = {};
  // Keep latest 60 days and omit oversized base64 thumbnails so Firestore doc stays well under 1MB
  const keys = Object.keys(logs).sort().slice(-60);
  for (const k of keys) {
    const log = logs[k];
    out[k] = {
      ...log,
      entries: (log.entries || []).map((e) => ({
        ...e,
        imageUrl:
          e.imageUrl && e.imageUrl.length > 45_000 ? undefined : e.imageUrl,
      })),
    };
  }
  return out;
}

export function useFirebaseSync() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!isFirebaseConfigured);
  const [syncing, setSyncing] = useState(false);

  const isHydratingRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!auth) {
      setAuthReady(true);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);

      if (nextUser && db) {
        setSyncing(true);
        isHydratingRef.current = true;
        try {
          const ref = doc(db, "users", nextUser.uid);
          const snap = await getDoc(ref);
          const store = useEatWellStore.getState();

          if (snap.exists()) {
            const data = snap.data() as {
              profile?: UserProfile;
              presets?: SchedulePreset[];
              dailyLogs?: Record<string, DailyLog>;
              weightHistory?: WeightEntry[];
            };
            store.hydrateFromCloud({
              profile: data.profile
                ? {
                    ...data.profile,
                    name: nextUser.displayName || data.profile.name,
                  }
                : undefined,
              presets: data.presets,
              dailyLogs: data.dailyLogs,
              weightHistory: data.weightHistory,
            });
          } else {
            // First-time sign-in: launch Onboarding Wizard if user has no logged entries yet
            const hasLocalLogs = Object.values(store.dailyLogs).some(
              (l) => (l.entries || []).length > 0
            );
            const initialProfile: UserProfile = {
              ...store.profile,
              name: nextUser.displayName || store.profile.name,
              onboarded: hasLocalLogs ? true : false,
            };
            store.hydrateFromCloud({ profile: initialProfile });
            await setDoc(
              ref,
              {
                email: nextUser.email || "",
                displayName: nextUser.displayName || "",
                photoURL: nextUser.photoURL || "",
                profile: initialProfile,
                presets: store.presets,
                dailyLogs: sanitizeDailyLogsForCloud(store.dailyLogs),
                weightHistory: store.weightHistory,
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            );
          }
        } catch (err) {
          console.error("Firestore initial sync error:", err);
        } finally {
          isHydratingRef.current = false;
          setSyncing(false);
        }
      }

      setAuthReady(true);
    });

    return () => unsubscribe();
  }, []);

  // Debounced auto-save to Firestore whenever store changes while signed in
  useEffect(() => {
    if (!user || !db) return;

    const unsubStore = useEatWellStore.subscribe((state) => {
      if (isHydratingRef.current) return;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);

      saveTimerRef.current = setTimeout(async () => {
        if (!db || !user) return;
        try {
          await setDoc(
            doc(db, "users", user.uid),
            {
              email: user.email || "",
              displayName: user.displayName || "",
              photoURL: user.photoURL || "",
              profile: state.profile,
              presets: state.presets,
              dailyLogs: sanitizeDailyLogsForCloud(state.dailyLogs),
              weightHistory: state.weightHistory,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        } catch (err) {
          console.error("Firestore auto-save error:", err);
        }
      }, 1200);
    });

    return () => {
      unsubStore();
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [user]);

  const handleSignOut = async () => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    // Wipe local persisted state so another account on the same device never inherits previous logs
    useEatWellStore.getState().resetAllData();
    if (!auth) return;
    await signOut(auth);
  };

  return {
    user,
    authReady,
    syncing,
    signOut: handleSignOut,
  };
}
