import { useCallback, useRef, type RefObject } from "react";
import { X } from "lucide-react";

export interface StopTimeValue {
  month?: number;
  year?: number;
}

interface MonthYearPopoverProps {
  stopName: string;
  month?: number;
  year?: number;
  /** Wraps both the trigger button and this popover so trigger clicks are not treated as outside. */
  anchorRef: RefObject<HTMLDivElement | null>;
  onChange: (time: StopTimeValue) => void;
  onClose: () => void;
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const CURRENT_YEAR = new Date().getFullYear();

function yearOptions(selected?: number): number[] {
  const years = new Set<number>();
  for (let year = CURRENT_YEAR - 3; year <= CURRENT_YEAR + 2; year++) years.add(year);
  if (selected !== undefined && Number.isFinite(selected)) years.add(selected);
  return [...years].sort((a, b) => a - b);
}

const SELECT_CLASS =
  "h-8 w-full appearance-none rounded-lg border-0 bg-[#F3F6FA] bg-[length:9px_9px] bg-[position:right_8px_center] bg-no-repeat px-2.5 pr-6 text-xs font-semibold text-ink transition-colors hover:bg-[#E9EEF5] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-cobalt";

const CHEVRON_BG =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M2.5 4.5 6 8l3.5-3.5' fill='none' stroke='%2364748B' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")";

export function MonthYearPopover({
  stopName,
  month,
  year,
  anchorRef,
  onChange,
  onClose,
}: MonthYearPopoverProps) {
  const monthRef = useRef<HTMLSelectElement>(null);

  const handlePopoverRef = useCallback(
    (element: HTMLDivElement | null) => {
      if (!element) return;
      (monthRef.current ?? element.querySelector<HTMLSelectElement>("select"))?.focus();

      const handlePointerDown = (event: PointerEvent) => {
        const anchor = anchorRef.current;
        if (anchor && event.target instanceof Node && anchor.contains(event.target)) return;
        onClose();
      };

      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
        anchorRef.current?.querySelector<HTMLButtonElement>("[data-month-trigger]")?.focus();
      };

      document.addEventListener("pointerdown", handlePointerDown, true);
      document.addEventListener("keydown", handleKeyDown);
      return () => {
        document.removeEventListener("pointerdown", handlePointerDown, true);
        document.removeEventListener("keydown", handleKeyDown);
      };
    },
    [anchorRef, onClose],
  );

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
    anchorRef.current?.querySelector<HTMLButtonElement>("[data-month-trigger]")?.focus();
  };

  const handleClear = () => {
    onChange({ month: undefined, year: undefined });
    closeAndRestoreFocus();
  };

  return (
    <div
      ref={handlePopoverRef}
      role="dialog"
      aria-label={`Month and year for ${stopName}`}
      className="popover-enter absolute top-full right-0 z-30 mt-2 w-[228px] origin-top-right rounded-2xl bg-white p-3 shadow-[0_0_0_1px_rgba(15,23,42,0.07),0_18px_38px_-12px_rgba(15,23,42,0.28)]"
    >
      <div className="flex items-center justify-between pb-2">
        <span className="pl-0.5 text-[10.5px] font-bold tracking-[0.13em] text-muted uppercase">
          When
        </span>
        <button
          type="button"
          onClick={closeAndRestoreFocus}
          aria-label="Close month picker"
          className="grid size-6 place-items-center rounded-md text-muted transition-colors hover:bg-[#F1F4F8] hover:text-ink"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <select
          ref={monthRef}
          value={month ?? ""}
          onChange={(event) => handleMonthChange(event.target.value)}
          aria-label={`Month for ${stopName}`}
          className={SELECT_CLASS}
          style={{ backgroundImage: CHEVRON_BG }}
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
          style={{ backgroundImage: CHEVRON_BG }}
        >
          <option value="">Year</option>
          {years.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleClear}
          disabled={!hasValue}
          className="h-7 rounded-lg px-2 text-xs font-semibold text-muted transition-colors hover:bg-[#F1F4F8] hover:text-ink disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent"
        >
          Clear
        </button>
        <button
          type="button"
          onClick={closeAndRestoreFocus}
          className="h-7 rounded-lg bg-ink px-3 text-xs font-semibold text-white transition-colors hover:bg-cobalt"
        >
          Done
        </button>
      </div>
    </div>
  );
}
