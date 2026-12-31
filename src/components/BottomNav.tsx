"use client";

import type { User } from "firebase/auth";
import { AppTab } from "@/types/nutrition";
import { hapticLight, hapticTap } from "@/lib/haptics";
import {
  BarChart3,
  CalendarClock,
  Plus,
  Sun,
  UtensilsCrossed,
} from "lucide-react";

interface BottomNavProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onOpenScanner: () => void;
  user?: User | null;
  onOpenAccount?: () => void;
}

const NAV_ITEMS: ReadonlyArray<{
  tab: AppTab;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { tab: "today", label: "Today", Icon: Sun },
  { tab: "progress", label: "Progress", Icon: BarChart3 },
  { tab: "schedule", label: "Schedule", Icon: CalendarClock },
  { tab: "meals", label: "Meals", Icon: UtensilsCrossed },
];

export function BottomNav({
  activeTab,
  onSelectTab,
  onOpenScanner,
  user,
  onOpenAccount,
}: BottomNavProps) {
  const mobileNavBtn = (
    tab: AppTab,
    label: string,
    Icon: React.ComponentType<{ className?: string }>
  ) => {
    const active = activeTab === tab;
    return (
      <button
        type="button"
        onClick={() => {
          if (tab !== activeTab) hapticLight();
          onSelectTab(tab);
        }}
        className={`flex flex-col items-center justify-center gap-1 py-2 px-2 transition-colors ${
          active ? "text-white" : "text-[#6D7771] hover:text-[#B0BAB4]"
        }`}
      >
        <Icon className="h-5 w-5" />
        <span className="text-[11px] font-medium tracking-tight">{label}</span>
        <span
          className={`h-[2px] w-4 rounded-full transition-opacity ${
            active ? "bg-white opacity-100" : "opacity-0"
          }`}
        />
      </button>
    );
  };

  return (
    <>
      {/* Mobile Portrait Floating Bottom Bar (< 640px) */}
      <nav className="fixed bottom-0 left-1/2 z-40 w-full max-w-[440px] -translate-x-1/2 px-2 pb-2 pt-1 sm:hidden">
        <div className="relative grid grid-cols-5 items-center rounded-[28px] border border-white/10 bg-[#141715]/[0.98] px-2 py-1 shadow-[0_-6px_20px_rgba(0,0,0,0.55)]">
          {mobileNavBtn("today", "Today", Sun)}
          {mobileNavBtn("progress", "Progress", BarChart3)}

          {/* Center Solid White + Button */}
          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={() => {
                hapticTap();
                onOpenScanner();
              }}
              aria-label="Scan or log food"
              className="flex h-14 w-14 -translate-y-1.5 items-center justify-center rounded-full bg-white text-[#0A0C0B] shadow-[0_6px_24px_rgba(255,255,255,0.22)] transition-transform hover:scale-105 active:scale-95"
            >
              <Plus className="h-7 w-7 stroke-[2.2]" />
            </button>
          </div>

          {mobileNavBtn("schedule", "Schedule", CalendarClock)}
          {mobileNavBtn("meals", "Meals", UtensilsCrossed)}
        </div>
      </nav>

      {/* Phone Landscape Icon Rail (sm: 640px+) & Desktop Sidebar (lg: 1024px+) */}
      <aside
        aria-label="Primary navigation"
        className="hidden sm:flex fixed inset-y-0 left-0 z-40 w-[72px] lg:w-[228px] flex-col justify-between border-r border-white/[0.07] bg-[#0C0F0D] px-2.5 lg:px-4 py-4"
      >
        <div className="space-y-4">
          {/* Brand Header */}
          <div className="flex items-center justify-center lg:justify-start gap-3 px-1">
            <img
              src="/icon-192.png"
              alt="Eat Well"
              className="h-9 w-9 shrink-0 rounded-xl border border-white/10 object-cover"
            />
            <div className="hidden lg:block min-w-0">
              <p className="truncate text-sm font-extrabold tracking-tight text-white leading-none">
                Eat Well
              </p>
              <p className="mt-1 text-[10px] font-medium text-[#7F8B84]">
                Macro &amp; Gym Coach
              </p>
            </div>
          </div>

          {/* Primary Log Meal CTA */}
          <button
            type="button"
            onClick={() => {
              hapticTap();
              onOpenScanner();
            }}
            aria-label="Scan or log food"
            title="Log Meal"
            className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-white text-xs font-bold text-[#0A0C0B] transition-transform hover:opacity-95 active:scale-[0.97]"
          >
            <Plus className="h-5 w-5 stroke-[2.4] shrink-0" />
            <span className="hidden lg:inline">Log Meal</span>
          </button>

          {/* Navigation Links */}
          <nav className="space-y-1">
            {NAV_ITEMS.map(({ tab, label, Icon }) => {
              const active = activeTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    if (tab !== activeTab) hapticLight();
                    onSelectTab(tab);
                  }}
                  title={label}
                  className={`flex w-full items-center justify-center lg:justify-start gap-3 rounded-xl px-2.5 lg:px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                    active
                      ? "bg-white/12 text-white"
                      : "text-[#8F9993] hover:bg-white/[0.05] hover:text-white"
                  }`}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" />
                  <span className="hidden lg:inline truncate">{label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Account Button */}
        {user && onOpenAccount && (
          <button
            type="button"
            onClick={onOpenAccount}
            title="Account & Settings"
            className="flex w-full items-center justify-center lg:justify-start gap-2.5 rounded-2xl border border-white/[0.08] bg-[#141715] p-1.5 lg:px-2.5 lg:py-2 text-left transition-colors hover:border-white/20"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/15 bg-[#1B1F1D] text-xs font-bold text-white">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || "Account"}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                (user.displayName || user.email || "U")[0].toUpperCase()
              )}
            </span>
            <div className="hidden lg:block min-w-0">
              <p className="truncate text-xs font-bold text-white leading-tight">
                {user.displayName || "Account"}
              </p>
              <p className="truncate text-[10px] text-[#7F8B84]">
                Settings &amp; Sync
              </p>
            </div>
          </button>
        )}
      </aside>
    </>
  );
}
