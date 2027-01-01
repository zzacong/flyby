import { cn } from "cn";
import { ChevronDown } from "lucide-react";
import { useCallback, useRef, useState, type CSSProperties, type RefObject } from "react";
import { createPortal } from "react-dom";

import { COMPACT_VIEWPORT_QUERY, useMediaQuery } from "@/hooks/useMediaQuery";

import { focusTrigger } from "./studio";

export interface StopTimeValue {
  month?: number;
  year?: number;
}

interface MonthPickerProps {
  stopName: string;
  month?: number;
  year?: number;
  anchorRef: RefObject<HTMLDivElement | null>;
  onChange: (time: StopTimeValue) => void;
  onClose: () => void;
  placement?: "bottom" | "top";
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const CURRENT_YEAR = new Date().getFullYear();

function yearOptions(selected?: number): number[] {
  const years = new Set<number>();
  for (let year = CURRENT_YEAR - 3; year <= CURRENT_YEAR + 2; year++) years.add(year);
  if (selected !== undefined && Number.isFinite(selected)) years.add(selected);
  return [...years].sort((a, b) => a - b);
}

const PANEL_CLASS = "rounded-[20px] border-2 border-ink bg-cream p-3 text-ink shadow-stamp-lg";

const SELECT_CLASS =
  "h-9 w-full appearance-none rounded-xl border-2 border-ink bg-sun px-2.5 pr-6 font-bricolage text-[12.5px] font-bold text-ink outline-none transition-colors focus-visible:bg-white pointer-coarse:h-11 pointer-coarse:text-base";

const COMPACT_SELECT_CLASS =
  "h-12 w-full appearance-none rounded-2xl border-2 border-ink bg-sun px-3 pr-9 font-bricolage text-base font-bold text-ink outline-none transition-colors focus-visible:bg-white";

const POPOVER_WIDTH = 248;
const COARSE_POPOVER_WIDTH = 328;
const COARSE_POINTER_QUERY = "(pointer: coarse)";

function popoverStyle(
  rect: { left: number; right: number; top: number; bottom: number },
  placement: "bottom" | "top",
  width: number,
): CSSProperties {
  const left = Math.min(
    Math.max(8, rect.right - width),
    Math.max(8, window.innerWidth - width - 8),
  );
  return placement === "top"
    ? {
        position: "fixed",
        left,
        bottom: window.innerHeight - rect.top + 10,
        width,
        zIndex: 97,
      }
    : { position: "fixed", left, top: rect.bottom + 10, width, zIndex: 97 };
}

export function MonthPicker({
  stopName,
  month,
  year,
  anchorRef,
  onChange,
  onClose,
  placement = "bottom",
}: MonthPickerProps) {
  const monthRef = useRef<HTMLSelectElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const isCompact = useMediaQuery(COMPACT_VIEWPORT_QUERY);
  const isCoarsePointer = useMediaQuery(COARSE_POINTER_QUERY);
  const popoverWidth = isCoarsePointer ? COARSE_POPOVER_WIDTH : POPOVER_WIDTH;

  const handlePopoverRef = useCallback(
    (element: HTMLDivElement | null) => {
      popoverRef.current = element;
      if (!element) return;
      if (isCompact) {
        element.focus({ preventScroll: true });
      } else {
        const rect = anchorRef.current?.getBoundingClientRect();
        if (rect) setPosition(popoverStyle(rect, placement, popoverWidth));
        (monthRef.current ?? element.querySelector<HTMLSelectElement>("select"))?.focus();
      }

      const handlePointerDown = (event: PointerEvent) => {
        const target = event.target;
        if (!(target instanceof Node)) return;
        if (anchorRef.current?.contains(target) || element.contains(target)) return;
        onClose();
      };

      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
        focusTrigger(anchorRef);
      };

      document.addEventListener("pointerdown", handlePointerDown, true);
      document.addEventListener("keydown", handleKeyDown);
      return () => {
        document.removeEventListener("pointerdown", handlePointerDown, true);
        document.removeEventListener("keydown", handleKeyDown);
      };
    },
    [anchorRef, isCompact, onClose, placement, popoverWidth],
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

  const years = yearOptions(year);
  const hasValue = month !== undefined || year !== undefined;

  const handleMonthChange = (raw: string) => {
    if (raw === "") {
      onChange({ month: undefined, year });
      return;
    }
    onChange({ month: Number(raw), year: year ?? CURRENT_YEAR });
  };

  const handleYearChange = (raw: string) => {
    onChange({ month, year: raw === "" ? undefined : Number(raw) });
  };

  const closeAndRestoreFocus = () => {
    onClose();
    focusTrigger(anchorRef);
  };

  const handleClear = () => {
    onChange({ month: undefined, year: undefined });
    closeAndRestoreFocus();
  };

  const content = (
    <>
      <div className={cn("flex items-center justify-between gap-2", isCompact ? "pb-3" : "pb-2.5")}>
        <span
          className={cn(
            "font-bricolage font-extrabold tracking-[-0.01em] text-ink",
            isCompact ? "text-[15px]" : "text-[13px]",
          )}
        >
          When are you going?
        </span>
        <button
          type="button"
          onClick={closeAndRestoreFocus}
          aria-label="Close month picker"
          className={cn(
            "grid place-items-center rounded-full text-ink-muted transition-colors hover:bg-sun hover:text-ink",
            isCompact ? "size-8" : "size-6",
          )}
        >
          <svg
            viewBox="0 0 16 16"
            className={isCompact ? "size-4" : "size-3.5"}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden
          >
            <path d="m4 4 8 8M12 4l-8 8" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      <div
        className={cn("grid", isCompact ? "grid-cols-[1.35fr_1fr] gap-2.5" : "grid-cols-2 gap-2")}
      >
        <div className="relative">
          <select
            ref={monthRef}
            value={month ?? ""}
            onChange={(event) => handleMonthChange(event.target.value)}
            aria-label={`Month for ${stopName}`}
            className={isCompact ? COMPACT_SELECT_CLASS : SELECT_CLASS}
          >
            <option value="">Month</option>
            {MONTHS.map((label, index) => (
              <option key={label} value={index + 1}>
                {label}
              </option>
            ))}
          </select>
          <ChevronDown
            aria-hidden
            strokeWidth={1.8}
            className={cn(
              "pointer-events-none absolute top-1/2 -translate-y-1/2 text-ink",
              isCompact ? "right-3 size-4" : "right-2.5 size-3.5",
            )}
          />
        </div>

        <div className="relative">
          <select
            value={year ?? ""}
            onChange={(event) => handleYearChange(event.target.value)}
            aria-label={`Year for ${stopName}`}
            className={isCompact ? COMPACT_SELECT_CLASS : SELECT_CLASS}
          >
            <option value="">Year</option>
            {years.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          <ChevronDown
            aria-hidden
            strokeWidth={1.8}
            className={cn(
              "pointer-events-none absolute top-1/2 -translate-y-1/2 text-ink",
              isCompact ? "right-3 size-4" : "right-2.5 size-3.5",
            )}
          />
        </div>
      </div>

      <div className={cn("flex items-center justify-between gap-2", isCompact ? "mt-4" : "mt-3")}>
        <button
          type="button"
          onClick={handleClear}
          disabled={!hasValue}
          className={cn(
            "rounded-full font-bricolage font-bold text-ink-muted transition-colors hover:text-ink disabled:cursor-default disabled:opacity-35",
            isCompact ? "h-10 px-3.5 text-sm" : "h-8 px-2.5 text-xs",
          )}
        >
          Clear
        </button>
        <button
          type="button"
          onClick={closeAndRestoreFocus}
          className={cn(
            "rounded-full border-2 border-ink bg-coral font-bricolage font-extrabold text-white shadow-stamp-xs transition-transform hover:-translate-y-px active:translate-y-0 active:shadow-none",
            isCompact ? "h-10 px-5 text-sm" : "h-8 px-4 text-xs",
          )}
        >
          Done
        </button>
      </div>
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
          aria-label={`Month and year for ${stopName}`}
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
      aria-label={`Month and year for ${stopName}`}
      style={style}
      className={`popover-enter fixed ${PANEL_CLASS}`}
    >
      {content}
    </div>,
    document.body,
  );
}
