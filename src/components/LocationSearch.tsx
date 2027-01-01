import { cn } from "cn";
import { Plus } from "lucide-react";
import { useCallback, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { searchLocations } from "@/data/locations";
import type { LocationOption } from "@/types";

interface LocationSearchProps {
  onSelect: (location: LocationOption) => void;
  autoFocus?: boolean;
  placeholder?: string;
  onCancel?: () => void;
  compact?: boolean;
}

const MAX_RESULTS = 7;

export function LocationSearch({
  onSelect,
  autoFocus = false,
  placeholder = "Add a destination — e.g. Rome, Australia, 北京",
  onCancel,
  compact = false,
}: LocationSearchProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();

  const handleInputRef = useCallback(
    (element: HTMLInputElement | null) => {
      inputRef.current = element;
      if (element && autoFocus) element.focus();
    },
    [autoFocus],
  );

  const results = useMemo(() => searchLocations(query, MAX_RESULTS), [query]);
  const hasQuery = query.trim().length > 0;
  const showPanel = open && hasQuery;
  const activeIndex = results.length > 0 ? Math.min(highlighted, results.length - 1) : -1;

  const handleWrapperRef = useCallback(
    (element: HTMLDivElement | null) => {
      if (!element || !showPanel) return;
      const handlePointerDown = (event: PointerEvent) => {
        if (event.target instanceof Node && element.contains(event.target)) return;
        setOpen(false);
      };
      document.addEventListener("pointerdown", handlePointerDown, true);
      return () => document.removeEventListener("pointerdown", handlePointerDown, true);
    },
    [showPanel],
  );

  const handleListRef = useCallback(
    (list: HTMLUListElement | null) => {
      if (!list || !showPanel || activeIndex < 0) return;
      document
        .getElementById(`${listboxId}-opt-${activeIndex}`)
        ?.scrollIntoView({ block: "nearest" });
    },
    [showPanel, activeIndex, listboxId],
  );

  const selectLocation = (location: LocationOption) => {
    onSelect(location);
    setQuery("");
    setOpen(false);
    setHighlighted(0);
    inputRef.current?.focus();
  };

  const handleChange = (value: string) => {
    setQuery(value);
    setHighlighted(0);
    setOpen(value.trim().length > 0);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (results.length === 0) return;
      if (!showPanel) {
        setOpen(true);
        setHighlighted(0);
        return;
      }
      setHighlighted(activeIndex < 0 ? 0 : (activeIndex + 1) % results.length);
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!showPanel || results.length === 0) return;
      setHighlighted(activeIndex <= 0 ? results.length - 1 : activeIndex - 1);
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      if (!showPanel) {
        if (results.length > 0) {
          setOpen(true);
          setHighlighted(0);
        }
        return;
      }
      const picked = results[activeIndex] ?? results[0];
      if (picked) selectLocation(picked);
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      if (showPanel) {
        setOpen(false);
      } else if (query.length > 0) {
        setQuery("");
        setHighlighted(0);
      } else {
        onCancel?.();
      }
      return;
    }

    if (event.key === "Tab") {
      setOpen(false);
    }
  };

  const highlightedLocation = results[activeIndex] ?? results[0];

  return (
    <div ref={handleWrapperRef} className="relative">
      <div
        className={cn(
          "group/add flex items-center pr-1.5 transition-colors focus-within:bg-[#FAFBFD]",
          compact ? "min-h-[46px] gap-2 pl-2.5" : "min-h-[60px] gap-3 border-b border-line pl-3",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "grid shrink-0 place-items-center rounded-full text-muted shadow-[inset_0_0_0_1.2px_#C7D1DE] transition-colors group-focus-within/add:bg-cobalt group-focus-within/add:text-white group-focus-within/add:shadow-[inset_0_0_0_1.2px_#2563EB]",
            compact ? "size-[22px]" : "size-[26px]",
          )}
        >
          <Plus className={compact ? "size-[11px]" : "size-[13px]"} strokeWidth={2.2} />
        </span>

        <input
          ref={handleInputRef}
          type="text"
          role="combobox"
          aria-label={onCancel ? "Change destination" : "Add a destination"}
          aria-expanded={showPanel}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={
            showPanel && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined
          }
          autoComplete="off"
          spellCheck={false}
          maxLength={64}
          placeholder={placeholder}
          value={query}
          onChange={(event) => handleChange(event.target.value)}
          onKeyDown={handleKeyDown}
          className={cn(
            "min-w-0 flex-1 border-0 bg-transparent p-0 font-medium text-ink outline-none placeholder:font-medium placeholder:text-[#7B8CA2] focus-visible:outline-none",
            compact ? "h-[44px] text-[13.5px]" : "h-[58px] text-sm",
          )}
        />

        <button
          type="button"
          onClick={() => {
            if (highlightedLocation) selectLocation(highlightedLocation);
          }}
          disabled={!highlightedLocation}
          className={cn(
            "shrink-0 rounded-lg bg-cobalt font-bold tracking-[0.005em] text-white transition-all hover:bg-cobalt-dark active:scale-[0.97] disabled:cursor-default disabled:bg-[#EFF2F7] disabled:text-[#A9B5C5] disabled:active:scale-100",
            compact ? "h-[28px] px-2.5 text-xs" : "h-[30px] px-3 text-[12.5px]",
          )}
        >
          {onCancel ? "Replace" : "Add"}
        </button>

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="h-[28px] shrink-0 rounded-lg px-2.5 text-xs font-semibold text-muted transition-colors hover:bg-[#F1F4F8] hover:text-ink"
          >
            Cancel
          </button>
        )}
      </div>

      {showPanel && (
        <div className="popover-enter absolute inset-x-0 top-full z-30 mt-1.5 overflow-hidden rounded-2xl bg-white p-1.5 shadow-[0_0_0_1px_rgba(15,23,42,0.07),0_20px_42px_-14px_rgba(15,23,42,0.3)]">
          {results.length > 0 ? (
            <ul
              ref={handleListRef}
              id={listboxId}
              role="listbox"
              aria-label="Destination suggestions"
              className="editor-scroll max-h-[308px] overflow-y-auto"
            >
              {results.map((location, index) => {
                const optionId = `${listboxId}-opt-${index}`;
                const isActive = index === activeIndex;
                return (
                  <li
                    key={location.id}
                    id={optionId}
                    role="option"
                    aria-selected={isActive}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setHighlighted(index)}
                    onClick={() => selectLocation(location)}
                    className={cn(
                      "flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 transition-colors",
                      isActive ? "bg-[#F1F6FF]" : "bg-transparent",
                    )}
                  >
                    <span
                      aria-hidden
                      className="w-7 shrink-0 text-center font-emoji text-[20px] leading-none"
                    >
                      {location.flag}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold tracking-[-0.01em] text-ink">
                        {location.name}
                      </span>
                      <span className="block truncate text-xs font-medium text-muted">
                        {location.isCity ? location.country : location.countryCode}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold tracking-[0.08em] uppercase",
                        isActive ? "bg-white text-cobalt-dark" : "bg-[#F1F4F8] text-[#7B8CA2]",
                      )}
                    >
                      {location.isCity ? "City" : "Country"}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-3 py-3 text-xs font-medium text-muted" role="status">
              No matches for “{query.trim()}”. Try a city or country name.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
