"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;
  /** Additional classes for the sheet panel (e.g. padding, max-h, flex layout) */
  panelClassName?: string;
  /** Show the top drag-handle pill (defaults to true) */
  showHandle?: boolean;
}

const ANIM_DURATION_MS = 240;

/**
 * Native-feeling pop-up / pop-down bottom sheet with 1:1 drag-down-to-close.
 * Uses GPU-compositor `transform: translate3d(...)` only — smooth on mid-end phones.
 */
export function BottomSheet({
  isOpen,
  onClose,
  children,
  panelClassName = "p-5 space-y-4 max-h-[90dvh] overflow-y-auto",
  showHandle = true,
}: BottomSheetProps) {
  const [rendered, setRendered] = useState(isOpen);
  const [visible, setVisible] = useState(false);
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);

  const panelRef = useRef<HTMLDivElement>(null);
  const dragStartYRef = useRef<number | null>(null);
  const dragStartTimeRef = useRef<number>(0);
  const dragAllowedRef = useRef(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Mount & slide up when isOpen becomes true; slide down then unmount when false
  useEffect(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }

    if (isOpen) {
      setRendered(true);
      setDragY(0);
      setDragging(false);
      // Wait 2 animation frames so browser paints initial translate3d(0,100%,0) before sliding up
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          setVisible(true);
        });
      });
      return () => {
        cancelAnimationFrame(raf1);
        if (raf2) cancelAnimationFrame(raf2);
      };
    } else if (rendered) {
      setVisible(false);
      closeTimerRef.current = setTimeout(() => {
        setRendered(false);
        setDragY(0);
      }, ANIM_DURATION_MS);
    }
  }, [isOpen, rendered]);

  // Escape key support
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  const isScrollAtTop = useCallback((target: EventTarget | null): boolean => {
    let el = target as HTMLElement | null;
    const panel = panelRef.current;
    while (el && el !== panel) {
      if (el.scrollTop > 0) return false;
      el = el.parentElement;
    }
    if (panel && panel.scrollTop > 0) return false;
    return true;
  }, []);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    // Don't hijack drag on inputs/textareas/selects
    if (
      target &&
      ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
    ) {
      dragAllowedRef.current = false;
      return;
    }
    if (!isScrollAtTop(target)) {
      dragAllowedRef.current = false;
      return;
    }
    dragAllowedRef.current = true;
    dragStartYRef.current = e.touches[0].clientY;
    dragStartTimeRef.current = Date.now();
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!dragAllowedRef.current || dragStartYRef.current === null) return;
    const delta = e.touches[0].clientY - dragStartYRef.current;
    if (delta > 6) {
      if (!dragging) setDragging(true);
      setDragY(delta);
    } else if (delta < 0 && !dragging) {
      // User is scrolling down inside sheet content; release drag lock
      dragAllowedRef.current = false;
    }
  };

  const finishDrag = useCallback(() => {
    if (!dragging) {
      dragStartYRef.current = null;
      dragAllowedRef.current = false;
      return;
    }
    const elapsed = Math.max(1, Date.now() - dragStartTimeRef.current);
    const velocity = dragY / elapsed; // px per ms
    const shouldClose = dragY > 85 || (dragY > 36 && velocity > 0.45);

    setDragging(false);
    dragStartYRef.current = null;
    dragAllowedRef.current = false;

    if (shouldClose) {
      setVisible(false);
      setDragY(0);
      onClose();
    } else {
      setDragY(0);
    }
  }, [dragging, dragY, onClose]);

  // Desktop mouse drag on the top grab handle
  const handleMouseDownHandle = (e: React.MouseEvent) => {
    e.preventDefault();
    dragStartYRef.current = e.clientY;
    dragStartTimeRef.current = Date.now();
    setDragging(true);

    let latestDelta = 0;
    const onMove = (ev: MouseEvent) => {
      const delta = Math.max(0, ev.clientY - (dragStartYRef.current ?? ev.clientY));
      latestDelta = delta;
      setDragY(delta);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      const elapsed = Math.max(1, Date.now() - dragStartTimeRef.current);
      const velocity = latestDelta / elapsed;
      const shouldClose = latestDelta > 85 || (latestDelta > 36 && velocity > 0.45);
      setDragging(false);
      dragStartYRef.current = null;
      if (shouldClose) {
        setVisible(false);
        setDragY(0);
        onClose();
      } else {
        setDragY(0);
      }
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  if (!rendered) return null;

  const backdropOpacity = visible
    ? Math.max(0, 1 - dragY / 380)
    : 0;

  const sheetTransform = visible
    ? `translate3d(0, ${dragY}px, 0)`
    : "translate3d(0, 100%, 0)";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center"
      role="dialog"
      aria-modal="true"
    >
      {/* Dimmed Backdrop (tapping closes with slide-down) */}
      <div
        onClick={onClose}
        style={{
          opacity: backdropOpacity,
          transition: dragging ? "none" : `opacity ${ANIM_DURATION_MS}ms ease-out`,
        }}
        className="fixed inset-0 bg-black/80"
      />

      {/* Pop-Up / Pop-Down Draggable Sheet Panel (No Fade — Pure Slide) */}
      <div
        ref={panelRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={finishDrag}
        onTouchCancel={finishDrag}
        style={{
          transform: sheetTransform,
          transition: dragging
            ? "none"
            : `transform ${ANIM_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`,
          willChange: "transform",
          overscrollBehavior: "contain",
        }}
        className={`relative z-10 w-full max-w-[440px] rounded-t-[30px] border-t border-x border-white/10 bg-[#111412] shadow-2xl ${panelClassName}`}
      >
        {showHandle && (
          <div
            onMouseDown={handleMouseDownHandle}
            className="flex w-full cursor-grab active:cursor-grabbing items-center justify-center pt-2.5 pb-1.5"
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
