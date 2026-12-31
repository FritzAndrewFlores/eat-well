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

export type SyncStatus = "synced" | "syncing" | "offline";

const PENDING_SYNC_KEY = "eatwell_pending_cloud_sync";

function getPendingSyncFlag(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(PENDING_SYNC_KEY) === "1";
  } catch {
    return false;
  }
}

function setPendingSyncFlag(val: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (val) window.localStorage.setItem(PENDING_SYNC_KEY, "1");
    else window.localStorage.removeItem(PENDING_SYNC_KEY);
  } catch {
    // Ignore storage errors
  }
}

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
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefined(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v !== undefined) {
      out[k] = stripUndefined(v);
    }
  }
  return out as T;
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

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("sync_timeout")), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export function useFirebaseSync() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!isFirebaseConfigured);
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() =>
    typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "synced"
  );

  const isHydratingRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyRef = useRef(getPendingSyncFlag());
  const activeUserRef = useRef<User | null>(null);

  const flushToCloud = useCallback(async (targetUser?: User | null) => {
    const u = targetUser ?? activeUserRef.current;
    if (!u || !db) return;
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      dirtyRef.current = true;
      setPendingSyncFlag(true);
      setSyncStatus("offline");
      return;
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
      setPendingSyncFlag(false);
      setSyncStatus((prev) => (prev === "synced" ? prev : "synced"));
    } catch (err) {
      dirtyRef.current = true;
      setPendingSyncFlag(true);
      const nextStatus: SyncStatus =
        typeof navigator !== "undefined" && !navigator.onLine
          ? "offline"
          : "synced";
      setSyncStatus((prev) => (prev === nextStatus ? prev : nextStatus));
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
        const isOffline =
          typeof navigator !== "undefined" && !navigator.onLine;

        // Instant offline boot: never block on network when offline
        if (isOffline) {
          setSyncStatus("offline");
          setSyncing(false);
          setAuthReady(true);
          return;
        }

        setSyncing(true);
        setSyncStatus("syncing");
        isHydratingRef.current = true;
        try {
          const ref = doc(db, "users", nextUser.uid);
          // 3.5s timeout so spotty mobile connections never hang on the splash screen
          const snap = await withTimeout(getDoc(ref), 3500);
          const store = useEatWellStore.getState();
          const sameLocalUser =
            store.syncedUid === nextUser.uid || store.syncedUid === null;
          const localEntryCount = countTotalEntries(store.dailyLogs);
          const hadPendingOffline = getPendingSyncFlag();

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

            const localIsNewer =
              sameLocalUser &&
              (hadPendingOffline ||
                (store.lastModifiedAt > cloudUpdatedAt &&
                  store.lastModifiedAt > 0) ||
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
              dirtyRef.current = false;
              setPendingSyncFlag(false);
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
            setPendingSyncFlag(false);
          }
          setSyncStatus("synced");
        } catch (err) {
          console.warn("Firestore initial sync deferred (using local data):", err);
          setSyncStatus(
            typeof navigator !== "undefined" && !navigator.onLine
              ? "offline"
              : "synced"
          );
        } finally {
          isHydratingRef.current = false;
          setSyncing(false);
        }
      }

      setAuthReady(true);
    });

    return () => unsubscribe();
  }, []);

  // Auto-save to Firestore (fast 350ms debounce) + instant flush on app hide/close & online reconnect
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

      // `lastModifiedAt` is already updated atomically inside each store action (0 double localStorage writes!)
      dirtyRef.current = true;
      setPendingSyncFlag(true);

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setSyncStatus((prev) => (prev === "offline" ? prev : "offline"));
        return;
      }

      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        void flushToCloud(user);
      }, 800);
    });

    // Real-time cross-device sync (only applies when remote snapshot is strictly newer than local)
    const unsubSnapshot = onSnapshot(
      doc(db, "users", user.uid),
      (snap) => {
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
      },
      () => {
        // Offline snapshot listener error is expected when network drops; ignore cleanly
      }
    );

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden" && dirtyRef.current) {
        void flushToCloud(user);
      } else if (
        document.visibilityState === "visible" &&
        navigator.onLine &&
        (dirtyRef.current || getPendingSyncFlag())
      ) {
        void flushToCloud(user);
      }
    };
    const onPageHide = () => {
      if (dirtyRef.current) {
        void flushToCloud(user);
      }
    };
    const onOnline = () => {
      if (dirtyRef.current || getPendingSyncFlag()) {
        void flushToCloud(user);
      } else {
        setSyncStatus("synced");
      }
    };
    const onOffline = () => {
      setSyncStatus("offline");
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    return () => {
      unsubStore();
      unsubSnapshot();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [user, flushToCloud]);

  const handleSignOut = async () => {
    if (dirtyRef.current) {
      await flushToCloud();
    }
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    setPendingSyncFlag(false);
    useEatWellStore.getState().resetAllData();
    if (!auth) return;
    await signOut(auth);
  };

  return {
    user,
    authReady,
    syncing,
    syncStatus,
    signOut: handleSignOut,
  };
}
