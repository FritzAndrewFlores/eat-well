"use client";

import { useCallback, useEffect, useState } from "react";
import { AppTab, FoodEntry, MealSlot } from "@/types/nutrition";
import { getTodayKey } from "@/lib/nutrition-engine";
import { buildAiHeaders } from "@/lib/api-client";
import { useEatWellStore } from "@/store/useEatWellStore";
import { useFirebaseSync } from "@/hooks/useFirebaseSync";
import { LoginScreen } from "@/components/LoginScreen";
import { OnboardingWizard } from "@/components/OnboardingWizard";
import { BottomNav } from "@/components/BottomNav";
import { TodayView } from "@/components/TodayView";
import { ProgressView } from "@/components/ProgressView";
import { ScheduleView } from "@/components/ScheduleView";
import { MealsView } from "@/components/MealsView";
import { FoodScannerModal } from "@/components/FoodScannerModal";
import { EditFoodModal } from "@/components/EditFoodModal";
import { CoachGoalModal } from "@/components/CoachGoalModal";
import { SlotSuggestionModal } from "@/components/SlotSuggestionModal";
import { CustomScheduleSheet } from "@/components/CustomScheduleSheet";
import {
  clearPendingQuickLog,
  consumePendingQuickLog,
  QuickLogModal,
  QuickLogPayload,
  RawSharePayload,
} from "@/components/QuickLogModal";
import { ToastBanner, ToastData } from "@/components/ToastBanner";

export default function HomePage() {
  const [hydrated, setHydrated] = useState(false);
  const [guestMode, setGuestMode] = useState(false);
  const [activeTab, setActiveTab] = useState<AppTab>("today");
  const [selectedDate, setSelectedDate] = useState<string>(getTodayKey());
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerSlotId, setScannerSlotId] = useState<string | undefined>(
    undefined
  );
  const [editingEntry, setEditingEntry] = useState<FoodEntry | null>(null);
  const [coachOpen, setCoachOpen] = useState(false);
  const [customScheduleOpen, setCustomScheduleOpen] = useState(false);
  const [suggestionSlot, setSuggestionSlot] = useState<MealSlot | null>(null);
  const [quickLogPayload, setQuickLogPayload] =
    useState<QuickLogPayload | null>(null);
  const [pendingRawShare, setPendingRawShare] =
    useState<RawSharePayload | null>(null);
  const [toast, setToast] = useState<ToastData | null>(null);

  const {
    profile,
    dailyLogs,
    geminiApiKey,
    getOrCreateDailyLog,
    addFoodEntry,
    updateFoodEntry,
    deleteFoodEntry,
    restoreFoodEntry,
  } = useEatWellStore();
  const { user, authReady, syncing, signOut } = useFirebaseSync();

  useEffect(() => {
    setHydrated(true);
    const { payload, rawShare } = consumePendingQuickLog();
    if (payload) {
      setQuickLogPayload(payload);
      setSelectedDate(getTodayKey());
      setActiveTab("today");
    } else if (rawShare) {
      setPendingRawShare(rawShare);
      setSelectedDate(getTodayKey());
      setActiveTab("today");
    }
  }, []);

  // Resolve any unparsed Android share (e.g. Gemini share URL or freeform text) once auth is ready
  useEffect(() => {
    if (!hydrated || !authReady || syncing || !pendingRawShare) return;
    if (!user && !guestMode) return;

    let cancelled = false;
    const raw = pendingRawShare;
    setPendingRawShare(null);
    clearPendingQuickLog();
    setToast({ id: Date.now(), message: "Importing shared meal from Gemini..." });

    (async () => {
      try {
        const res = await fetch("/api/ai/resolve-share", {
          method: "POST",
          headers: await buildAiHeaders(geminiApiKey),
          body: JSON.stringify(raw),
        });
        const data = await res.json();
        if (cancelled) return;
        if (res.ok && data.meal) {
          setToast(null);
          setQuickLogPayload(data.meal as QuickLogPayload);
        } else {
          setToast({
            id: Date.now(),
            message:
              data.error ||
              "Tap Copy on Gemini's reply, then tap Paste from Gemini.",
          });
        }
      } catch {
        if (!cancelled) {
          setToast({
            id: Date.now(),
            message: "Tap Copy on Gemini's reply, then tap Paste from Gemini.",
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [hydrated, authReady, syncing, user, guestMode, pendingRawShare, geminiApiKey]);

  const showToast = useCallback((message: string, onUndo?: () => void) => {
    setToast({ id: Date.now(), message, onUndo });
  }, []);

  if (!hydrated || !authReady || syncing) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center bg-[#0A0C0B] text-white">
        <div className="h-9 w-9 animate-spin rounded-full border-2 border-[#9EA856] border-t-transparent" />
        <p className="mt-4 text-sm font-bold">Loading your profile...</p>
        <p className="mt-1 text-xs text-[#8F9993]">
          {syncing
            ? "Eat Well is syncing your saved data from the cloud."
            : "Checking your account..."}
        </p>
      </main>
    );
  }

  if (!user && !guestMode) {
    return <LoginScreen onContinueAsGuest={() => setGuestMode(true)} />;
  }

  if (!profile.onboarded) {
    return <OnboardingWizard displayName={user?.displayName || undefined} />;
  }

  const currentLog = dailyLogs[selectedDate] || getOrCreateDailyLog(selectedDate);

  return (
    <div className="min-h-dvh bg-[#050606] flex justify-center">
      {/* Mobile-first Bitalyze App Shell */}
      <main className="relative w-full max-w-[440px] min-h-dvh bg-[#0A0C0B] px-4 sm:border-x sm:border-white/[0.06] shadow-2xl">
        <div key={activeTab} className="anim-view">
          {activeTab === "today" && (
            <TodayView
              selectedDate={selectedDate}
              onChangeDate={setSelectedDate}
              onOpenScannerForSlot={(slotId) => {
                setScannerSlotId(slotId);
                setScannerOpen(true);
              }}
              onOpenScheduleSheet={() => setCustomScheduleOpen(true)}
              onOpenCoach={() => setCoachOpen(true)}
              onRequestSlotSuggestions={(slot) => setSuggestionSlot(slot)}
              onEditFoodEntry={(entry) => setEditingEntry(entry)}
              onNotify={showToast}
            />
          )}

          {activeTab === "progress" && <ProgressView />}

          {activeTab === "schedule" && (
            <ScheduleView
              selectedDate={selectedDate}
              onSwitched={() => setActiveTab("today")}
            />
          )}

          {activeTab === "meals" && (
            <MealsView
              selectedDate={selectedDate}
              onRequestNextSlotSuggestions={(slot) => setSuggestionSlot(slot)}
              onNotify={showToast}
            />
          )}
        </div>

        <ToastBanner toast={toast} onDismiss={() => setToast(null)} />

        <BottomNav
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          onOpenScanner={() => {
            setScannerSlotId(undefined);
            setScannerOpen(true);
          }}
        />

        <FoodScannerModal
          isOpen={scannerOpen}
          selectedDate={selectedDate}
          initialSlotId={scannerSlotId}
          slots={currentLog.slots}
          onNotify={showToast}
          onClose={() => setScannerOpen(false)}
        />

        <EditFoodModal
          entry={editingEntry}
          slots={currentLog.slots}
          onSave={(entryId, updates) => {
            updateFoodEntry(selectedDate, entryId, updates);
            showToast("Updated meal");
          }}
          onDelete={(entryId) => {
            const removed = deleteFoodEntry(selectedDate, entryId);
            if (removed) {
              showToast(`Removed ${removed.name}`, () =>
                restoreFoodEntry(selectedDate, removed)
              );
            }
          }}
          onClose={() => setEditingEntry(null)}
        />

        <CoachGoalModal
          isOpen={coachOpen}
          user={user}
          onSignOut={async () => {
            setGuestMode(false);
            setCoachOpen(false);
            await signOut();
          }}
          onRequestSignIn={() => {
            setGuestMode(false);
            setCoachOpen(false);
          }}
          onClose={() => setCoachOpen(false)}
        />

        <CustomScheduleSheet
          isOpen={customScheduleOpen}
          selectedDate={selectedDate}
          onClose={() => setCustomScheduleOpen(false)}
        />

        <SlotSuggestionModal
          slot={suggestionSlot}
          selectedDate={selectedDate}
          onClose={() => setSuggestionSlot(null)}
        />

        <QuickLogModal
          payload={quickLogPayload}
          slots={currentLog.slots}
          entries={currentLog.entries}
          onConfirm={(entry) => {
            const created = addFoodEntry(selectedDate, entry);
            const targetSlot = currentLog.slots.find(
              (s) => s.id === entry.slotId
            );
            showToast(
              `Logged ${entry.name}${targetSlot ? ` to ${targetSlot.label}` : ""}`,
              () => deleteFoodEntry(selectedDate, created.id)
            );
          }}
          onClose={() => setQuickLogPayload(null)}
        />
      </main>
    </div>
  );
}
