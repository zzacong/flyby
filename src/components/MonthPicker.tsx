import { ChevronDown } from "lucide-react";
import { useCallback, useRef, useState, type CSSProperties, type RefObject } from "react";
import { createPortal } from "react-dom";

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
  "h-9 w-full appearance-none rounded-xl border-2 border-ink bg-sun px-2.5 pr-6 font-bricolage text-[12.5px] font-bold text-ink outline-none transition-colors focus-visible:bg-white";

const POPOVER_WIDTH = 248;

function popoverStyle(
  rect: { left: number; right: number; top: number; bottom: number },
  placement: "bottom" | "top",
): CSSProperties {
  const left = Math.min(
    Math.max(8, rect.right - POPOVER_WIDTH),
    Math.max(8, window.innerWidth - POPOVER_WIDTH - 8),
  );
  return placement === "top"
    ? {
        position: "fixed",
        left,
        bottom: window.innerHeight - rect.top + 10,
        width: POPOVER_WIDTH,
        zIndex: 97,
      }
    : { position: "fixed", left, top: rect.bottom + 10, width: POPOVER_WIDTH, zIndex: 97 };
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

  const handlePopoverRef = useCallback(
    (element: HTMLDivElement | null) => {
      popoverRef.current = element;
      if (!element) return;
      const rect = anchorRef.current?.getBoundingClientRect();
      if (rect) setPosition(popoverStyle(rect, placement));
      (monthRef.current ?? element.querySelector<HTMLSelectElement>("select"))?.focus();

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
    [anchorRef, onClose, placement],
  );

  if (typeof document === "undefined") return null;

  // Position is measured in the ref callback; the hidden fallback covers that first paint.
  const style: CSSProperties = position ?? {
    position: "fixed",
    left: 0,
    top: 0,
    width: POPOVER_WIDTH,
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

  return createPortal(
    <div
      ref={handlePopoverRef}
      role="dialog"
      aria-label={`Month and year for ${stopName}`}
      style={style}
      className={`popover-enter fixed ${PANEL_CLASS}`}
    >
      <div className="flex items-center justify-between gap-2 pb-2.5">
        <span className="font-bricolage text-[13px] font-extrabold tracking-[-0.01em] text-ink">
          When are you going?
        </span>
        <button
          type="button"
          onClick={closeAndRestoreFocus}
          aria-label="Close month picker"
          className="grid size-6 place-items-center rounded-full text-ink-muted transition-colors hover:bg-sun hover:text-ink"
        >
          <svg
            viewBox="0 0 16 16"
            className="size-3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden
          >
            <path d="m4 4 8 8M12 4l-8 8" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="relative">
          <select
            ref={monthRef}
            value={month ?? ""}
            onChange={(event) => handleMonthChange(event.target.value)}
            aria-label={`Month for ${stopName}`}
            className={SELECT_CLASS}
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
            className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-ink"
          />
        </div>

        <div className="relative">
          <select
            value={year ?? ""}
            onChange={(event) => handleYearChange(event.target.value)}
            aria-label={`Year for ${stopName}`}
            className={SELECT_CLASS}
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
            className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-ink"
          />
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleClear}
          disabled={!hasValue}
          className="h-8 rounded-full px-2.5 font-bricolage text-xs font-bold text-ink-muted transition-colors hover:text-ink disabled:cursor-default disabled:opacity-35"
        >
          Clear
        </button>
        <button
          type="button"
          onClick={closeAndRestoreFocus}
          className="h-8 rounded-full border-2 border-ink bg-coral px-4 font-bricolage text-xs font-extrabold text-white shadow-stamp-xs transition-transform hover:-translate-y-px active:translate-y-0 active:shadow-none"
        >
          Done
        </button>
      </div>
    </div>,
    document.body,
  );
}
