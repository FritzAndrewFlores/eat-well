"use client";

import React from "react";
import { hapticLight } from "@/lib/haptics";

export interface SegmentedOption<T extends string> {
  id: T;
  label: React.ReactNode;
  dotColor?: string;
  icon?: React.ReactNode;
}

interface SegmentedControlProps<T extends string> {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  size?: "xs" | "md";
  className?: string;
  pillClassName?: string;
}

/**
 * Reusable iOS-style segmented control with a bouncy GPU-composited sliding pill.
 * Zero layout thrash (`transform: translate3d` only) — silky 60fps on mid-end phones.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  size = "md",
  className = "",
  pillClassName = "",
}: SegmentedControlProps<T>) {
  const count = Math.max(1, options.length);
  const activeIdx = Math.max(
    0,
    options.findIndex((o) => o.id === value)
  );

  const isXs = size === "xs";
  const padPx = isXs ? 2 : 4;

  return (
    <div
      className={`relative grid border border-white/8 ${
        isXs ? "rounded-lg bg-[#141715] p-0.5" : "rounded-2xl bg-[#141715] p-1"
      } ${className}`}
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
      role="tablist"
    >
      {/* Bouncy Sliding Active Pill */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute bg-white shadow-sm ${
          isXs ? "rounded-md" : "rounded-xl"
        } ${pillClassName}`}
        style={{
          top: padPx,
          bottom: padPx,
          left: padPx,
          width: `calc((100% - ${padPx * 2}px) / ${count})`,
          transform: `translate3d(${activeIdx * 100}%, 0, 0)`,
          transition: "transform 280ms cubic-bezier(0.32, 1.12, 0.45, 1)",
          willChange: "transform",
        }}
      />

      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => {
              if (opt.id !== value) hapticLight();
              onChange(opt.id);
            }}
            className={`relative z-10 flex items-center justify-center gap-1.5 font-bold transition-colors duration-200 ${
              isXs ? "px-2 py-0.5 text-[10px]" : "py-2 text-xs"
            } ${active ? "text-[#0A0C0B]" : "text-[#8F9993] hover:text-white"}`}
          >
            {opt.dotColor && (
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: opt.dotColor }}
              />
            )}
            {opt.icon}
            <span className="truncate">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
