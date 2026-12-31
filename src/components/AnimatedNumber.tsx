"use client";

import { useEffect, useRef } from "react";

interface AnimatedNumberProps {
  value: number;
  durationMs?: number;
  format?: (n: number) => string;
  className?: string;
}

const defaultFormat = (n: number) => Math.round(n).toLocaleString();

/**
 * Zero-re-render rolling number counter.
 * Updates DOM `textContent` directly inside `requestAnimationFrame` so parent
 * components never re-render at 60Hz while numbers smoothly tick up/down.
 */
export function AnimatedNumber({
  value,
  durationMs = 340,
  format = defaultFormat,
  className,
}: AnimatedNumberProps) {
  const spanRef = useRef<HTMLSpanElement>(null);
  const currentRef = useRef<number>(value);
  const formatRef = useRef(format);
  formatRef.current = format;

  useEffect(() => {
    const el = spanRef.current;
    if (!el) return;

    const from = currentRef.current;
    const to = value;
    if (from === to) {
      el.textContent = formatRef.current(to);
      return;
    }

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (reducedMotion || durationMs <= 0) {
      currentRef.current = to;
      el.textContent = formatRef.current(to);
      return;
    }

    let raf = 0;
    const start = performance.now();

    const step = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - t, 3);
      const next = from + (to - from) * eased;
      currentRef.current = next;
      el.textContent = formatRef.current(next);

      if (t < 1) {
        raf = requestAnimationFrame(step);
      } else {
        currentRef.current = to;
        el.textContent = formatRef.current(to);
      }
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, durationMs]);

  return (
    <span ref={spanRef} className={className}>
      {format(value)}
    </span>
  );
}
