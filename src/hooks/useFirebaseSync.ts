"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { onAuthStateChanged, signOut, User } from "firebase/auth";
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { auth, db, isFirebaseConfigured } from "@/lib/firebase";
import { useEatWellStore } from "@/store/useEatWellStore";
import {
  DailyLog,
  SchedulePreset,
  UserProfile,
  WeightEntry,
} from "@/types/nutrition";

/**
 * Recursively strips all `undefined` fields (Firestore rejects `undefined` anywhere in a document)
 * and omits oversized base64 thumbnails so the user doc stays compact (< 1MB).
 */
function sanitizeDailyLogsForCloud(
  logs: Record<string, DailyLog>
): Record<string, DailyLog> {
  const out: Record<string, DailyLog> = {};
  const keys = Object.keys(logs).sort().slice(-60);
  for (const k of keys) {
    const log = logs[k];
    out[k] = {
      ...log,
      entries: (log.entries || []).map((e) => {
        const copy = { ...e };
        if (!copy.imageUrl || copy.imageUrl.length > 45_000) {
          delete copy.imageUrl;
        }
        return copy;
      }),
    };
  }
  return out;
}

function stripUndefined<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function countTotalEntries(logs?: Record<string, DailyLog>): number {
  if (!logs) return 0;
  return Object.values(logs).reduce(
    (sum, day) => sum + (day.entries?.length || 0),
    0
  );
}

function buildCloudPayload(
  user: User,
  state: ReturnType<typeof useEatWellStore.getState>,
  clientUpdatedAt: number
) {
  return stripUndefined({
    email: user.email || "",
    displayName: user.displayName || "",
    photoURL: user.photoURL || "",
    profile: state.profile,
    presets: state.presets,
    dailyLogs: sanitizeDailyLogsForCloud(state.dailyLogs),
    weightHistory: state.weightHistory,
    clientUpdatedAt,
  });
}

export function useFirebaseSync() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!isFirebaseConfigured);
  const [syncing, setSyncing] = useState(false);

  const isHydratingRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyRef = useRef(false);
  const activeUserRef = useRef<User | null>(null);

  const flushToCloud = useCallback(async (targetUser?: User | null) => {
    const u = targetUser ?? activeUserRef.current;
    if (!u || !db) return;
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    const store = useEatWellStore.getState();
    const ts = store.lastModifiedAt || Date.now();
    dirtyRef.current = false;

    try {
      const payload = buildCloudPayload(u, store, ts);
      await setDoc(
        doc(db, "users", u.uid),
        {
          ...payload,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (err) {
      // Keep dirty flag so online reconnect or next mutation retries cleanly
      dirtyRef.current = true;
      console.error("Firestore save error:", err);
    }
  }, []);

  useEffect(() => {
    if (!auth) {
      setAuthReady(true);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      activeUserRef.current = nextUser;
      setUser(nextUser);

      if (nextUser && db) {
        setSyncing(true);
        isHydratingRef.current = true;
        try {
          const ref = doc(db, "users", nextUser.uid);
          const snap = await getDoc(ref);
          const store = useEatWellStore.getState();
          const sameLocalUser =
            store.syncedUid === nextUser.uid || store.syncedUid === null;
          const localEntryCount = countTotalEntries(store.dailyLogs);

          if (snap.exists()) {
            const data = snap.data() as {
              profile?: UserProfile;
              presets?: SchedulePreset[];
              dailyLogs?: Record<string, DailyLog>;
              weightHistory?: WeightEntry[];
              clientUpdatedAt?: number;
            };
            const cloudUpdatedAt = Number(data.clientUpdatedAt || 0);
            const cloudEntryCount = countTotalEntries(data.dailyLogs);

            // Protect newer local offline logs from being overwritten by an older cloud snapshot
            const localIsNewer =
              sameLocalUser &&
              ((store.lastModifiedAt > cloudUpdatedAt && store.lastModifiedAt > 0) ||
                (localEntryCount > 0 && cloudEntryCount === 0));

            if (localIsNewer) {
              const ts = Math.max(store.lastModifiedAt, Date.now());
              store.setSyncMeta(nextUser.uid, ts);
              const payload = buildCloudPayload(
                nextUser,
                useEatWellStore.getState(),
                ts
              );
              await setDoc(
                ref,
                { ...payload, updatedAt: serverTimestamp() },
                { merge: true }
              );
            } else {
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
                syncedUid: nextUser.uid,
                lastModifiedAt: cloudUpdatedAt || Date.now(),
              });
            }
          } else {
            // First-time sign-in: launch Onboarding Wizard if user has no logged entries yet
            const hasLocalLogs = localEntryCount > 0;
            const ts = Date.now();
            const initialProfile: UserProfile = {
              ...store.profile,
              name: nextUser.displayName || store.profile.name,
              onboarded: hasLocalLogs ? true : false,
            };
            store.hydrateFromCloud({
              profile: initialProfile,
              syncedUid: nextUser.uid,
              lastModifiedAt: ts,
            });
            const payload = buildCloudPayload(
              nextUser,
              useEatWellStore.getState(),
              ts
            );
            await setDoc(
              ref,
              { ...payload, updatedAt: serverTimestamp() },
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

  // Auto-save to Firestore (fast 350ms debounce) + flush immediately on app hide/close or online reconnect
  useEffect(() => {
    if (!user || !db) return;

    const unsubStore = useEatWellStore.subscribe((state, prevState) => {
      if (isHydratingRef.current) return;

      const dataChanged =
        state.dailyLogs !== prevState.dailyLogs ||
        state.profile !== prevState.profile ||
        state.presets !== prevState.presets ||
        state.weightHistory !== prevState.weightHistory;

      if (!dataChanged) return;

      const now = Date.now();
      isHydratingRef.current = true;
      useEatWellStore.setState({ syncedUid: user.uid, lastModifiedAt: now });
      isHydratingRef.current = false;

      dirtyRef.current = true;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        void flushToCloud(user);
      }, 350);
    });

    // Real-time cross-device sync (only applies when remote snapshot is strictly newer than local)
    const unsubSnapshot = onSnapshot(doc(db, "users", user.uid), (snap) => {
      if (!snap.exists() || snap.metadata.hasPendingWrites) return;
      const data = snap.data() as {
        profile?: UserProfile;
        presets?: SchedulePreset[];
        dailyLogs?: Record<string, DailyLog>;
        weightHistory?: WeightEntry[];
        clientUpdatedAt?: number;
      };
      const cloudUpdatedAt = Number(data.clientUpdatedAt || 0);
      const localState = useEatWellStore.getState();

      if (cloudUpdatedAt > localState.lastModifiedAt && !dirtyRef.current) {
        isHydratingRef.current = true;
        localState.hydrateFromCloud({
          profile: data.profile,
          presets: data.presets,
          dailyLogs: data.dailyLogs,
          weightHistory: data.weightHistory,
          syncedUid: user.uid,
          lastModifiedAt: cloudUpdatedAt,
        });
        isHydratingRef.current = false;
      }
    });

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden" && dirtyRef.current) {
        void flushToCloud(user);
      }
    };
    const onPageHide = () => {
      if (dirtyRef.current) {
        void flushToCloud(user);
      }
    };
    const onOnline = () => {
      if (dirtyRef.current) {
        void flushToCloud(user);
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("online", onOnline);

    return () => {
      unsubStore();
      unsubSnapshot();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("online", onOnline);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [user, flushToCloud]);

  const handleSignOut = async () => {
    if (dirtyRef.current) {
      await flushToCloud();
    }
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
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
