"use client";

import { useEffect, useRef, useState } from "react";

interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;
  /** Additional classes for the sheet panel (e.g. padding, max-h, flex layout) */
  panelClassName?: string;
  /** Show the top drag-handle pill (defaults to true) */
  showHandle?: boolean;
}

const OPEN_MS = 260;
const CLOSE_MS = 220;

// Ref-counted body scroll lock so background app never scrolls or drags behind sheets
let activeSheetCount = 0;
function lockBodyScroll() {
  activeSheetCount += 1;
  if (activeSheetCount === 1 && typeof document !== "undefined") {
    document.body.style.overflow = "hidden";
  }
}
function unlockBodyScroll() {
  activeSheetCount = Math.max(0, activeSheetCount - 1);
  if (activeSheetCount === 0 && typeof document !== "undefined") {
    document.body.style.overflow = "";
  }
}

/**
 * Native-feeling pop-up / pop-down bottom sheet with 60fps non-passive drag-down-to-close.
 * - Guaranteed slide-up via explicit reflow before transition (never skips on mobile).
 * - Direct DOM transform updates during drag (0 React re-renders per touchmove frame).
 * - Non-passive touchmove + body scroll lock so the background page never drags.
 */
export function BottomSheet({
  isOpen,
  onClose,
  children,
  panelClassName = "p-5 space-y-4 max-h-[90dvh] overflow-y-auto",
  showHandle = true,
}: BottomSheetProps) {
  const [mounted, setMounted] = useState(isOpen);

  const panelRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const isClosingRef = useRef(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Lock background page scroll while sheet is mounted
  useEffect(() => {
    if (!mounted) return;
    lockBodyScroll();
    return () => unlockBodyScroll();
  }, [mounted]);

  const getHiddenTransform = () =>
    typeof window !== "undefined" && window.innerWidth >= 640
      ? "translate3d(0, 20px, 0) scale(0.97)"
      : "translate3d(0, 100%, 0)";

  // Mount when isOpen flips true; slide/pop down then unmount when isOpen flips false
  useEffect(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }

    if (isOpen) {
      isClosingRef.current = false;
      setMounted(true);
    } else if (mounted) {
      isClosingRef.current = true;
      const panel = panelRef.current;
      const backdrop = backdropRef.current;
      const isWide = typeof window !== "undefined" && window.innerWidth >= 640;
      if (panel) {
        panel.style.transition = isWide
          ? `transform ${CLOSE_MS}ms cubic-bezier(0.32, 0.72, 0, 1), opacity ${CLOSE_MS}ms ease-out`
          : `transform ${CLOSE_MS}ms cubic-bezier(0.32, 0.72, 0, 1)`;
        panel.style.transform = getHiddenTransform();
        if (isWide) panel.style.opacity = "0";
      }
      if (backdrop) {
        backdrop.style.transition = `opacity ${CLOSE_MS}ms ease-out`;
        backdrop.style.opacity = "0";
      }
      closeTimerRef.current = setTimeout(() => {
        setMounted(false);
        isClosingRef.current = false;
      }, CLOSE_MS);
    }
  }, [isOpen, mounted]);

  // Smooth pop-up animation using double-rAF (0 forced synchronous reflow on mobile)
  useEffect(() => {
    if (!mounted || !isOpen) return;
    const panel = panelRef.current;
    const backdrop = backdropRef.current;
    if (!panel || !backdrop) return;

    const isWide = typeof window !== "undefined" && window.innerWidth >= 640;

    // 1. Place in hidden starting position with no transition
    panel.style.transition = "none";
    panel.style.transform = getHiddenTransform();
    panel.style.opacity = isWide ? "0" : "1";
    backdrop.style.transition = "none";
    backdrop.style.opacity = "0";

    // 2. Let the browser paint the initial frame, then trigger GPU pop-up
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        if (isClosingRef.current) return;
        panel.style.transition = isWide
          ? `transform ${OPEN_MS}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${OPEN_MS}ms ease-out`
          : `transform ${OPEN_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
        panel.style.transform = "translate3d(0, 0, 0) scale(1)";
        panel.style.opacity = "1";
        backdrop.style.transition = `opacity ${OPEN_MS}ms ease-out`;
        backdrop.style.opacity = "1";
      });
    });

    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [mounted, isOpen]);

  // Escape key support
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen]);

  // Native non-passive touch listeners for silky 1:1 drag-down without scrolling the app behind it
  useEffect(() => {
    if (!mounted) return;
    const panel = panelRef.current;
    const backdrop = backdropRef.current;
    if (!panel) return;

    let startY = 0;
    let startTime = 0;
    let currentY = 0;
    let canDrag = false;
    let isDragging = false;

    const isAtScrollTop = (target: EventTarget | null): boolean => {
      let el = target as HTMLElement | null;
      while (el && el !== panel) {
        if (el.scrollTop > 0) return false;
        el = el.parentElement;
      }
      return panel.scrollTop <= 0;
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || isClosingRef.current) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
      ) {
        canDrag = false;
        return;
      }
      if (!isAtScrollTop(target)) {
        canDrag = false;
        return;
      }
      canDrag = true;
      isDragging = false;
      currentY = 0;
      startY = e.touches[0].clientY;
      startTime = Date.now();
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!canDrag || e.touches.length !== 1) return;
      const delta = e.touches[0].clientY - startY;

      if (delta > 6) {
        // Non-passive preventDefault stops mobile browser from dragging/scrolling the background page!
        e.preventDefault();
        if (!isDragging) {
          isDragging = true;
          panel.style.transition = "none";
          if (backdrop) backdrop.style.transition = "none";
        }
        currentY = delta;
        panel.style.transform = `translate3d(0, ${delta}px, 0)`;
        if (backdrop) {
          backdrop.style.opacity = String(Math.max(0, 1 - delta / 380));
        }
      } else if (delta < -4 && !isDragging) {
        // User is scrolling upward into sheet content; let normal scrolling happen
        canDrag = false;
      }
    };

    const onTouchEnd = () => {
      if (!isDragging) {
        canDrag = false;
        return;
      }
      const elapsed = Math.max(1, Date.now() - startTime);
      const velocity = currentY / elapsed;
      const shouldClose = currentY > 85 || (currentY > 36 && velocity > 0.42);

      canDrag = false;
      isDragging = false;

      if (shouldClose) {
        isClosingRef.current = true;
        panel.style.transition = `transform ${CLOSE_MS}ms cubic-bezier(0.32, 0.72, 0, 1)`;
        panel.style.transform = "translate3d(0, 100%, 0)";
        if (backdrop) {
          backdrop.style.transition = `opacity ${CLOSE_MS}ms ease-out`;
          backdrop.style.opacity = "0";
        }
        onCloseRef.current();
      } else {
        // Snap smoothly back up
        panel.style.transition = `transform 220ms cubic-bezier(0.22, 1, 0.36, 1)`;
        panel.style.transform = "translate3d(0, 0, 0)";
        if (backdrop) {
          backdrop.style.transition = `opacity 220ms ease-out`;
          backdrop.style.opacity = "1";
        }
      }
    };

    panel.addEventListener("touchstart", onTouchStart, { passive: true });
    panel.addEventListener("touchmove", onTouchMove, { passive: false });
    panel.addEventListener("touchend", onTouchEnd, { passive: true });
    panel.addEventListener("touchcancel", onTouchEnd, { passive: true });

    return () => {
      panel.removeEventListener("touchstart", onTouchStart);
      panel.removeEventListener("touchmove", onTouchMove);
      panel.removeEventListener("touchend", onTouchEnd);
      panel.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [mounted]);

  // Desktop mouse drag on the top grab handle
  const handleMouseDownHandle = (e: React.MouseEvent) => {
    e.preventDefault();
    const panel = panelRef.current;
    const backdrop = backdropRef.current;
    if (!panel) return;

    const startY = e.clientY;
    const startTime = Date.now();
    let latestDelta = 0;

    panel.style.transition = "none";
    if (backdrop) backdrop.style.transition = "none";

    const onMove = (ev: MouseEvent) => {
      const delta = Math.max(0, ev.clientY - startY);
      latestDelta = delta;
      panel.style.transform = `translate3d(0, ${delta}px, 0)`;
      if (backdrop) {
        backdrop.style.opacity = String(Math.max(0, 1 - delta / 380));
      }
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      const elapsed = Math.max(1, Date.now() - startTime);
      const velocity = latestDelta / elapsed;
      const shouldClose =
        latestDelta > 85 || (latestDelta > 36 && velocity > 0.42);
      if (shouldClose) {
        isClosingRef.current = true;
        panel.style.transition = `transform ${CLOSE_MS}ms cubic-bezier(0.32, 0.72, 0, 1)`;
        panel.style.transform = "translate3d(0, 100%, 0)";
        if (backdrop) {
          backdrop.style.transition = `opacity ${CLOSE_MS}ms ease-out`;
          backdrop.style.opacity = "0";
        }
        onCloseRef.current();
      } else {
        panel.style.transition = `transform 220ms cubic-bezier(0.22, 1, 0.36, 1)`;
        panel.style.transform = "translate3d(0, 0, 0)";
        if (backdrop) {
          backdrop.style.transition = `opacity 220ms ease-out`;
          backdrop.style.opacity = "1";
        }
      }
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  if (!mounted) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      {/* Dimmed Backdrop */}
      <div
        ref={backdropRef}
        onClick={() => onCloseRef.current()}
        style={{ opacity: 0 }}
        className="fixed inset-0 bg-black/80"
      />

      {/* Pop-Up / Pop-Down Draggable Sheet (Mobile Portrait) / Centered Dialog (Landscape & Desktop) */}
      <div
        ref={panelRef}
        style={{
          transform: "translate3d(0, 100%, 0)",
          willChange: "transform",
          overscrollBehavior: "contain",
          contain: "layout style",
        }}
        className={`relative z-10 w-full max-w-[440px] sm:max-w-[500px] rounded-t-[30px] sm:rounded-[28px] border-t border-x sm:border border-white/12 bg-[#111412] ${panelClassName}`}
      >
        {showHandle && (
          <div
            onMouseDown={handleMouseDownHandle}
            className="flex sm:hidden w-full shrink-0 cursor-grab active:cursor-grabbing items-center justify-center pt-2.5 pb-2"
            aria-label="Drag down to close"
          >
            <span className="h-1 w-10 rounded-full bg-white/20" />
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
