"use client";

import { AppTab } from "@/types/nutrition";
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
}

export function BottomNav({
  activeTab,
  onSelectTab,
  onOpenScanner,
}: BottomNavProps) {
  const navBtn = (
    tab: AppTab,
    label: string,
    Icon: React.ComponentType<{ className?: string }>
  ) => {
    const active = activeTab === tab;
    return (
      <button
        type="button"
        onClick={() => onSelectTab(tab)}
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
    <nav className="fixed bottom-0 left-1/2 z-40 w-full max-w-[440px] -translate-x-1/2 px-2 pb-2 pt-1">
      <div className="relative grid grid-cols-5 items-center rounded-[28px] border border-white/10 bg-[#141715]/95 px-2 py-1 backdrop-blur-xl shadow-[0_-8px_32px_rgba(0,0,0,0.65)]">
        {navBtn("today", "Today", Sun)}
        {navBtn("progress", "Progress", BarChart3)}

        {/* Center Solid White + Button */}
        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={onOpenScanner}
            aria-label="Scan or log food"
            className="flex h-14 w-14 -translate-y-1.5 items-center justify-center rounded-full bg-white text-[#0A0C0B] shadow-[0_6px_24px_rgba(255,255,255,0.22)] transition-transform hover:scale-105 active:scale-95"
          >
            <Plus className="h-7 w-7 stroke-[2.2]" />
          </button>
        </div>

        {navBtn("schedule", "Schedule", CalendarClock)}
        {navBtn("meals", "Meals", UtensilsCrossed)}
      </div>
    </nav>
  );
}
