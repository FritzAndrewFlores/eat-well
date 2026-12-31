"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { AppTab, FoodEntry, MealSlot } from "@/types/nutrition";
import { getTodayKey } from "@/lib/nutrition-engine";
import { buildAiHeaders } from "@/lib/api-client";
import { hapticSuccess } from "@/lib/haptics";
import { useEatWellStore } from "@/store/useEatWellStore";
import { useFirebaseSync } from "@/hooks/useFirebaseSync";
import { LoginScreen } from "@/components/LoginScreen";
import { BottomNav } from "@/components/BottomNav";
import { TodayView } from "@/components/TodayView";
import {
  clearPendingQuickLog,
  consumePendingQuickLog,
  QuickLogPayload,
  RawSharePayload,
} from "@/lib/quicklog-storage";
import { ToastBanner, ToastData } from "@/components/ToastBanner";

// Lazy-load non-initial views & modal sheets so initial mobile JS stays lean
const OnboardingWizard = dynamic(
  () => import("@/components/OnboardingWizard").then((m) => m.OnboardingWizard),
  { ssr: false }
);
const ProgressView = dynamic(
  () => import("@/components/ProgressView").then((m) => m.ProgressView),
  { ssr: false }
);
const ScheduleView = dynamic(
  () => import("@/components/ScheduleView").then((m) => m.ScheduleView),
  { ssr: false }
);
const MealsView = dynamic(
  () => import("@/components/MealsView").then((m) => m.MealsView),
  { ssr: false }
);
const FoodScannerModal = dynamic(
  () => import("@/components/FoodScannerModal").then((m) => m.FoodScannerModal),
  { ssr: false }
);
const EditFoodModal = dynamic(
  () => import("@/components/EditFoodModal").then((m) => m.EditFoodModal),
  { ssr: false }
);
const CoachGoalModal = dynamic(
  () => import("@/components/CoachGoalModal").then((m) => m.CoachGoalModal),
  { ssr: false }
);
const AccountSettingsModal = dynamic(
  () =>
    import("@/components/AccountSettingsModal").then(
      (m) => m.AccountSettingsModal
    ),
  { ssr: false }
);
const CustomScheduleSheet = dynamic(
  () =>
    import("@/components/CustomScheduleSheet").then(
      (m) => m.CustomScheduleSheet
    ),
  { ssr: false }
);
const SlotSuggestionModal = dynamic(
  () =>
    import("@/components/SlotSuggestionModal").then(
      (m) => m.SlotSuggestionModal
    ),
  { ssr: false }
);
const QuickLogModal = dynamic(
  () => import("@/components/QuickLogModal").then((m) => m.QuickLogModal),
  { ssr: false }
);

export default function HomePage() {
  const [hydrated, setHydrated] = useState(false);
  const [activeTab, setActiveTab] = useState<AppTab>("today");
  const [selectedDate, setSelectedDate] = useState<string>(getTodayKey());
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerSlotId, setScannerSlotId] = useState<string | undefined>(
    undefined
  );
  const [editingEntry, setEditingEntry] = useState<FoodEntry | null>(null);
  const [coachOpen, setCoachOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [customScheduleOpen, setCustomScheduleOpen] = useState(false);
  const [suggestionSlot, setSuggestionSlot] = useState<MealSlot | null>(null);
  const [quickLogOpen, setQuickLogOpen] = useState(false);
  const [quickLogLoading, setQuickLogLoading] = useState(false);
  const [quickLogError, setQuickLogError] = useState<string | null>(null);
  const [quickLogPayload, setQuickLogPayload] =
    useState<QuickLogPayload | null>(null);
  const [pendingRawShare, setPendingRawShare] =
    useState<RawSharePayload | null>(null);
  const resolvingShareRef = useRef(false);
  const [toast, setToast] = useState<ToastData | null>(null);

  const onboarded = useEatWellStore((s) => s.profile.onboarded);
  const currentDayLog = useEatWellStore((s) => s.dailyLogs[selectedDate]);
  const geminiApiKey = useEatWellStore((s) => s.geminiApiKey);
  const getOrCreateDailyLog = useEatWellStore((s) => s.getOrCreateDailyLog);
  const addFoodEntry = useEatWellStore((s) => s.addFoodEntry);
  const updateFoodEntry = useEatWellStore((s) => s.updateFoodEntry);
  const deleteFoodEntry = useEatWellStore((s) => s.deleteFoodEntry);
  const restoreFoodEntry = useEatWellStore((s) => s.restoreFoodEntry);
  const { user, authReady, syncing, syncStatus, signOut } = useFirebaseSync();

  // Track which modals have been opened so unused modal shells never mount or reconcile
  const openedRef = useRef({
    scanner: false,
    edit: false,
    coach: false,
    account: false,
    customSchedule: false,
    suggestion: false,
    quickLog: false,
  });
  if (scannerOpen) openedRef.current.scanner = true;
  if (editingEntry) openedRef.current.edit = true;
  if (coachOpen) openedRef.current.coach = true;
  if (accountOpen) openedRef.current.account = true;
  if (customScheduleOpen) openedRef.current.customSchedule = true;
  if (suggestionSlot) openedRef.current.suggestion = true;
  if (quickLogOpen) openedRef.current.quickLog = true;

  useEffect(() => {
    setHydrated(true);
    const { payload, rawShare } = consumePendingQuickLog();
    if (payload) {
      setQuickLogPayload(payload);
      setQuickLogError(null);
      setQuickLogLoading(false);
      setQuickLogOpen(true);
      setSelectedDate(getTodayKey());
      setActiveTab("today");
    } else if (rawShare) {
      // Open the macro window immediately while resolving the shared Gemini link
      setPendingRawShare(rawShare);
      setQuickLogPayload(null);
      setQuickLogError(null);
      setQuickLogLoading(true);
      setQuickLogOpen(true);
      setSelectedDate(getTodayKey());
      setActiveTab("today");
    }
  }, []);

  // Resolve any unparsed Android share (e.g. https://share.gemini.google/...) without self-cancelling
  useEffect(() => {
    if (!hydrated || !authReady || syncing || !pendingRawShare) return;
    if (!user) return;
    if (resolvingShareRef.current) return;

    resolvingShareRef.current = true;
    const raw = pendingRawShare;
    clearPendingQuickLog();
    setQuickLogOpen(true);
    setQuickLogLoading(true);
    setQuickLogError(null);

    (async () => {
      try {
        const res = await fetch("/api/ai/resolve-share", {
          method: "POST",
          headers: await buildAiHeaders(geminiApiKey),
          body: JSON.stringify(raw),
        });
        const data = await res.json();
        if (res.ok && data.meal) {
          setQuickLogPayload(data.meal as QuickLogPayload);
          setQuickLogError(null);
        } else {
          setQuickLogError(
            data.error ||
              "Could not read macros from that link. Tap Copy in Gemini, then Paste from Clipboard."
          );
        }
      } catch {
        setQuickLogError(
          "Network error reading shared link. Tap Copy in Gemini, then Paste from Clipboard."
        );
      } finally {
        setQuickLogLoading(false);
        setPendingRawShare(null);
        resolvingShareRef.current = false;
      }
    })();
  }, [hydrated, authReady, syncing, user, pendingRawShare, geminiApiKey]);

  const showToast = useCallback((message: string, onUndo?: () => void) => {
    hapticSuccess();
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

  if (!user) {
    return <LoginScreen />;
  }

  if (!onboarded) {
    return <OnboardingWizard displayName={user?.displayName || undefined} />;
  }

  const currentLog = currentDayLog || getOrCreateDailyLog(selectedDate);

  return (
    <div className="min-h-dvh bg-[#050606] sm:bg-[#0A0C0B] sm:pl-[72px] lg:pl-[228px]">
      {/* Responsive Bitalyze App Shell (Portrait Mobile / Landscape Rail / Desktop Bento) */}
      <main className="relative mx-auto w-full max-w-[440px] sm:max-w-[1080px] min-h-dvh bg-[#0A0C0B] px-4 sm:px-6 lg:px-8">
        <div key={activeTab} className="anim-view">
          {activeTab === "today" && (
            <TodayView
              selectedDate={selectedDate}
              user={user}
              onChangeDate={setSelectedDate}
              onOpenScannerForSlot={(slotId) => {
                setScannerSlotId(slotId);
                setScannerOpen(true);
              }}
              onOpenScheduleSheet={() => setCustomScheduleOpen(true)}
              onOpenCoach={() => setCoachOpen(true)}
              onOpenAccount={() => setAccountOpen(true)}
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
          user={user}
          onOpenAccount={() => setAccountOpen(true)}
          onOpenScanner={() => {
            setScannerSlotId(undefined);
            setScannerOpen(true);
          }}
        />

        {openedRef.current.scanner && (
          <FoodScannerModal
            isOpen={scannerOpen}
            selectedDate={selectedDate}
            initialSlotId={scannerSlotId}
            slots={currentLog.slots}
            onNotify={showToast}
            onClose={() => setScannerOpen(false)}
          />
        )}

        {openedRef.current.edit && (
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
        )}

        {openedRef.current.coach && (
          <CoachGoalModal
            isOpen={coachOpen}
            onClose={() => setCoachOpen(false)}
          />
        )}

        {openedRef.current.account && (
          <AccountSettingsModal
            isOpen={accountOpen}
            user={user}
            syncStatus={syncStatus}
            onOpenCoach={() => setCoachOpen(true)}
            onSignOut={async () => {
              setAccountOpen(false);
              await signOut();
            }}
            onClose={() => setAccountOpen(false)}
          />
        )}

        {openedRef.current.customSchedule && (
          <CustomScheduleSheet
            isOpen={customScheduleOpen}
            selectedDate={selectedDate}
            onClose={() => setCustomScheduleOpen(false)}
          />
        )}

        {openedRef.current.suggestion && (
          <SlotSuggestionModal
            slot={suggestionSlot}
            selectedDate={selectedDate}
            onClose={() => setSuggestionSlot(null)}
          />
        )}

        {openedRef.current.quickLog && (
          <QuickLogModal
            isOpen={quickLogOpen}
            loading={quickLogLoading}
            error={quickLogError}
            payload={quickLogPayload}
            slots={currentLog.slots}
            entries={currentLog.entries}
            onPayloadLoaded={(loaded) => {
              setQuickLogPayload(loaded);
              setQuickLogError(null);
            }}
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
            onClose={() => {
              setQuickLogOpen(false);
              setQuickLogLoading(false);
              setQuickLogError(null);
              setQuickLogPayload(null);
              setPendingRawShare(null);
            }}
          />
        )}
      </main>
    </div>
  );
}
