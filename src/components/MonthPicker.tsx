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

const CHEVRON_INK =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M2.5 4.5 6 8l3.5-3.5' fill='none' stroke='%2311234A' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")";

const PANEL_CLASS =
  "rounded-[20px] border-2 border-[#11234A] bg-[#FFFDF7] p-3 text-[#11234A] shadow-[5px_5px_0_#11234A]";

const SELECT_CLASS =
  "h-9 w-full appearance-none rounded-xl border-2 border-[#11234A] bg-[#FFD43B] bg-size-[10px_10px] bg-position-[right_9px_center] bg-no-repeat px-2.5 pr-6 font-bricolage text-[12.5px] font-bold text-[#11234A] outline-none transition-colors focus-visible:bg-white";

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
        <span className="font-bricolage text-[13px] font-extrabold tracking-[-0.01em] text-[#11234A]">
          When are you going?
        </span>
        <button
          type="button"
          onClick={closeAndRestoreFocus}
          aria-label="Close month picker"
          className="grid size-6 place-items-center rounded-full text-[#4C5D82] transition-colors hover:bg-[#FFD43B] hover:text-[#11234A]"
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
        <select
          ref={monthRef}
          value={month ?? ""}
          onChange={(event) => handleMonthChange(event.target.value)}
          aria-label={`Month for ${stopName}`}
          className={SELECT_CLASS}
          style={{ backgroundImage: CHEVRON_INK }}
        >
          <option value="">Month</option>
          {MONTHS.map((label, index) => (
            <option key={label} value={index + 1}>
              {label}
            </option>
          ))}
        </select>

        <select
          value={year ?? ""}
          onChange={(event) => handleYearChange(event.target.value)}
          aria-label={`Year for ${stopName}`}
          className={SELECT_CLASS}
          style={{ backgroundImage: CHEVRON_INK }}
        >
          <option value="">Year</option>
          {years.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </div>

      <div className="mt-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleClear}
          disabled={!hasValue}
          className="h-8 rounded-full px-2.5 font-bricolage text-xs font-bold text-[#4C5D82] transition-colors hover:text-[#11234A] disabled:cursor-default disabled:opacity-35"
        >
          Clear
        </button>
        <button
          type="button"
          onClick={closeAndRestoreFocus}
          className="h-8 rounded-full border-2 border-[#11234A] bg-[#FF5238] px-4 font-bricolage text-xs font-extrabold text-white shadow-[2px_2px_0_#11234A] transition-transform hover:-translate-y-px active:translate-y-0 active:shadow-none"
        >
          Done
        </button>
      </div>
    </div>,
    document.body,
  );
}
