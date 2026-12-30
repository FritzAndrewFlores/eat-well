"use client";

import { useState } from "react";
import {
  ChevronRight,
  Cloud,
  CloudOff,
  Loader2,
  LogOut,
  RefreshCw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { User } from "firebase/auth";
import type { SyncStatus } from "@/hooks/useFirebaseSync";
import { BottomSheet } from "@/components/BottomSheet";
import { forceRefreshPwa } from "@/components/PwaUpdatePrompt";

interface AccountSettingsModalProps {
  isOpen: boolean;
  user: User;
  syncStatus?: SyncStatus;
  onOpenCoach: () => void;
  onSignOut: () => Promise<void>;
  onClose: () => void;
}

const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID || "dev";

export function AccountSettingsModal({
  isOpen,
  user,
  syncStatus = "synced",
  onOpenCoach,
  onSignOut,
  onClose,
}: AccountSettingsModalProps) {
  const [signingOut, setSigningOut] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const initial = (user.displayName || user.email || "U")[0].toUpperCase();

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      panelClassName="px-5 pb-5 pt-1 space-y-4 max-h-[88dvh] overflow-y-auto"
    >
        {/* Header */}
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">Account &amp; Settings</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Account Settings"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/8 text-[#B0BAB4] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Profile Card */}
        <div className="flex items-center gap-3.5 rounded-2xl border border-white/8 bg-[#0A0C0B] p-4">
          {user.photoURL ? (
            <img
              src={user.photoURL}
              alt={user.displayName || "Profile"}
              referrerPolicy="no-referrer"
              className="h-12 w-12 shrink-0 rounded-full border border-white/15 object-cover"
            />
          ) : (
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white/10 text-base font-bold text-white">
              {initial}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-white">
              {user.displayName || "Google Account"}
            </p>
            <p className="truncate text-xs text-[#8F9993]">{user.email}</p>
            <span className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-white/10 bg-[#141715] px-2 py-0.5 text-[10px] font-semibold text-[#B0BAB4]">
              {syncStatus === "offline" ? (
                <>
                  <CloudOff className="h-2.5 w-2.5 text-[#E5B43B]" />
                  Offline · Saved locally
                </>
              ) : syncStatus === "syncing" ? (
                <>
                  <Loader2 className="h-2.5 w-2.5 animate-spin text-white" />
                  Syncing...
                </>
              ) : (
                <>
                  <Cloud className="h-2.5 w-2.5 text-[#34C77B]" />
                  Cloud synced
                </>
              )}
            </span>
          </div>
        </div>

        {/* App Settings Rows */}
        <div className="overflow-hidden rounded-2xl border border-white/8 bg-[#0A0C0B] divide-y divide-white/[0.06]">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenCoach();
            }}
            className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-white/[0.03]"
          >
            <div className="flex items-center gap-3">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/[0.06] text-[#D7DFDA]">
                <SlidersHorizontal className="h-4 w-4" />
              </span>
              <div>
                <p className="text-xs font-bold text-white">Routine Coach</p>
                <p className="text-[11px] text-[#8F9993]">
                  Goal, body stats &amp; daily schedule
                </p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-[#6D7771]" />
          </button>

          <button
            type="button"
            disabled={refreshing}
            onClick={() => {
              setRefreshing(true);
              void forceRefreshPwa();
            }}
            className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-white/[0.03] disabled:opacity-60"
          >
            <div className="flex items-center gap-3">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/[0.06] text-[#D7DFDA]">
                <RefreshCw
                  className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
                />
              </span>
              <div>
                <p className="text-xs font-bold text-white">
                  {refreshing ? "Updating Eat Well..." : "Refresh App"}
                </p>
                <p className="text-[11px] text-[#8F9993]">
                  Pull latest PWA update · Build {BUILD_ID.slice(0, 7)}
                </p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-[#6D7771]" />
          </button>
        </div>

        {/* Sign Out */}
        <button
          type="button"
          disabled={signingOut}
          onClick={async () => {
            setSigningOut(true);
            try {
              await onSignOut();
            } finally {
              setSigningOut(false);
            }
          }}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#E05D5D]/25 bg-[#E05D5D]/10 py-3.5 text-xs font-bold text-[#FCA5A5] transition hover:bg-[#E05D5D]/15 active:scale-[0.98] disabled:opacity-60"
        >
          <LogOut className="h-4 w-4" />
          {signingOut ? "Signing out..." : "Sign Out"}
        </button>
    </BottomSheet>
  );
}
