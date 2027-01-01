import { cn } from "cn";
import { Car, Check, Plane, TrainFront, X, type LucideIcon } from "lucide-react";
import { useCallback, useRef, useState, type CSSProperties, type RefObject } from "react";
import { createPortal } from "react-dom";

import { COMPACT_VIEWPORT_QUERY, useMediaQuery } from "@/hooks/useMediaQuery";
import type { StopTransport } from "@/types";

import { popoverStyle } from "./popover";
import { focusTrigger } from "./studio";

export const STOP_TRANSPORT_META: Readonly<
  Record<StopTransport, { label: string; Icon: LucideIcon }>
> = {
  plane: { label: "Plane", Icon: Plane },
  car: { label: "Car", Icon: Car },
  train: { label: "Train", Icon: TrainFront },
};

export const STOP_TRANSPORT_ORDER: readonly StopTransport[] = ["plane", "car", "train"];

const POPOVER_WIDTH = 196;
const COARSE_POPOVER_WIDTH = 328;
const COARSE_POINTER_QUERY = "(pointer: coarse)";
const TRIGGER_SELECTOR = "[data-transport-trigger]";
const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusableWithin(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (node) => node.getClientRects().length > 0,
  );
}

interface TransportPickerProps {
  stopName: string;
  transport: StopTransport;
  stopCount?: number;
  anchorRef: RefObject<HTMLDivElement | null>;
  onChange: (transport: StopTransport) => void;
  onChangeAll?: (transport: StopTransport) => void;
  onClose: () => void;
}

export function TransportPicker({
  stopName,
  transport,
  stopCount,
  anchorRef,
  onChange,
  onChangeAll,
  onClose,
}: TransportPickerProps) {
  const hasFocusedOnOpenRef = useRef(false);
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const [applyAll, setApplyAll] = useState(false);
  const isCompact = useMediaQuery(COMPACT_VIEWPORT_QUERY);
  const isCoarsePointer = useMediaQuery(COARSE_POINTER_QUERY);
  const popoverWidth = isCoarsePointer ? COARSE_POPOVER_WIDTH : POPOVER_WIDTH;

  const handlePopoverRef = useCallback(
    (element: HTMLDivElement | null) => {
      if (!element) return;
      if (isCompact) {
        element.focus({ preventScroll: true });
      } else if (!position) {
        const rect = anchorRef.current?.getBoundingClientRect();
        if (rect) {
          setPosition(popoverStyle(rect, "top", popoverWidth, element.offsetHeight || undefined));
        }
      } else if (!hasFocusedOnOpenRef.current) {
        hasFocusedOnOpenRef.current = true;
        const selected = element.querySelector<HTMLButtonElement>(
          `[data-transport-option="${transport}"]`,
        );
        (selected ?? element.querySelector<HTMLButtonElement>("[data-transport-option]"))?.focus();
      }

      const handlePointerDown = (event: PointerEvent) => {
        const target = event.target;
        if (!(target instanceof Node)) return;
        if (anchorRef.current?.contains(target) || element.contains(target)) return;
        onClose();
        if (isCompact) {
          event.preventDefault();
          focusTrigger(anchorRef, TRIGGER_SELECTOR);
        }
      };

      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onClose();
          focusTrigger(anchorRef, TRIGGER_SELECTOR);
          return;
        }
        if (!isCompact || event.key !== "Tab") return;
        const focusables = focusableWithin(element);
        if (focusables.length === 0) {
          event.preventDefault();
          element.focus({ preventScroll: true });
          return;
        }
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        const active = document.activeElement;
        const inside = active instanceof Node && element.contains(active);
        if (event.shiftKey) {
          if (!inside || active === element || active === first) {
            event.preventDefault();
            last.focus();
          }
        } else if (!inside || active === element || active === last) {
          event.preventDefault();
          first.focus();
        }
      };

      document.addEventListener("pointerdown", handlePointerDown, true);
      document.addEventListener("keydown", handleKeyDown);
      return () => {
        document.removeEventListener("pointerdown", handlePointerDown, true);
        document.removeEventListener("keydown", handleKeyDown);
      };
    },
    [anchorRef, isCompact, onClose, popoverWidth, position, transport],
  );

  if (typeof document === "undefined") return null;

  // Position is measured in the ref callback; the hidden fallback covers that first paint.
  const style: CSSProperties = position ?? {
    position: "fixed",
    left: 0,
    top: 0,
    width: popoverWidth,
    zIndex: 97,
    visibility: "hidden",
  };

  const closeAndRestoreFocus = () => {
    onClose();
    focusTrigger(anchorRef, TRIGGER_SELECTOR);
  };

  const selectTransport = (value: StopTransport) => {
    if (applyAll && onChangeAll) onChangeAll(value);
    else onChange(value);
    closeAndRestoreFocus();
  };

  const content = (
    <>
      <div className={cn("flex items-center justify-between gap-2", isCompact ? "pb-3" : "pb-2.5")}>
        <span
          className={cn(
            "font-bricolage font-extrabold tracking-[-0.01em] text-ink",
            isCompact ? "text-[15px]" : "text-[13px] pointer-coarse:text-[15px]",
          )}
        >
          Travel mode
        </span>
        <button
          type="button"
          onClick={closeAndRestoreFocus}
          aria-label="Close travel mode picker"
          className={cn(
            "grid place-items-center rounded-full text-ink-muted transition-colors hover:bg-sun hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-coral",
            isCompact ? "size-8" : "size-6 pointer-coarse:size-8",
          )}
        >
          <X
            className={isCompact ? "size-4" : "size-3.5 pointer-coarse:size-4"}
            strokeWidth={2.2}
            aria-hidden
          />
        </button>
      </div>

      <div className="flex flex-col gap-1.5">
        {STOP_TRANSPORT_ORDER.map((value) => {
          const { label, Icon } = STOP_TRANSPORT_META[value];
          const selected = transport === value;
          return (
            <button
              key={value}
              type="button"
              data-transport-option={value}
              aria-pressed={selected}
              aria-label={
                applyAll
                  ? `Apply ${label} to all ${stopCount && stopCount > 0 ? `${stopCount} stops` : "stops"}`
                  : undefined
              }
              onClick={() => selectTransport(value)}
              className={cn(
                "flex w-full items-center gap-2 rounded-xl border-2 border-ink font-bricolage font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-coral",
                isCompact
                  ? "h-12 px-3 text-base"
                  : "h-9 px-2.5 text-[12.5px] pointer-coarse:h-11 pointer-coarse:px-3 pointer-coarse:text-base",
                selected ? "bg-ink text-white" : "bg-sun text-ink hover:bg-white",
              )}
            >
              <Icon
                className={isCompact ? "size-4.5" : "size-3.5 pointer-coarse:size-4.5"}
                strokeWidth={2.2}
                aria-hidden
              />
              <span className="flex-1 text-left">{label}</span>
              {selected && (
                <Check
                  className={isCompact ? "size-4.5" : "size-3.5 pointer-coarse:size-4.5"}
                  strokeWidth={2.6}
                  aria-hidden
                />
              )}
            </button>
          );
        })}
      </div>

      {onChangeAll && (
        <>
          <div aria-hidden className="my-2 h-0.5 rounded-full bg-ink/10" />
          <button
            type="button"
            role="switch"
            aria-checked={applyAll}
            onClick={() => setApplyAll((current) => !current)}
            className={cn(
              "flex w-full items-center justify-between gap-3 rounded-xl px-1.5 py-1 text-left font-bold text-ink/70 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-coral",
              isCompact ? "text-[13px]" : "text-[11px] pointer-coarse:text-[13px]",
            )}
          >
            <span>Apply to all {stopCount && stopCount > 0 ? `${stopCount} stops` : "stops"}</span>
            <span
              aria-hidden
              className={cn(
                "relative h-5 w-8 shrink-0 rounded-full border-2 border-ink transition-colors",
                applyAll ? "bg-sun" : "bg-white",
              )}
            >
              <span
                className={cn(
                  "absolute top-0.5 left-0.5 size-2.5 rounded-full border border-ink bg-ink transition-transform",
                  applyAll && "translate-x-3",
                )}
              />
            </span>
          </button>
        </>
      )}
    </>
  );

  if (isCompact) {
    return createPortal(
      <div
        className="fixed inset-0 z-97 flex items-end justify-center px-3"
        style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}
      >
        <div aria-hidden className="absolute inset-0 bg-ink/45" />
        <div
          ref={handlePopoverRef}
          role="dialog"
          aria-modal="true"
          aria-label={`Travel mode for ${stopName}`}
          tabIndex={-1}
          className="popover-enter relative w-full max-w-sm rounded-3xl border-2 border-ink bg-cream p-4 text-ink shadow-stamp-lg outline-none"
        >
          {content}
        </div>
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div
      ref={handlePopoverRef}
      role="dialog"
      aria-label={`Travel mode for ${stopName}`}
      style={style}
      className="popover-enter fixed rounded-[20px] border-2 border-ink bg-cream p-3 text-ink shadow-stamp-lg"
    >
      {content}
    </div>,
    document.body,
  );
}
