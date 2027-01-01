import { cn } from "cn";
import {
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";

import { searchLocations } from "@/data/locations";
import { COMPACT_VIEWPORT_QUERY, useMediaQuery } from "@/hooks/useMediaQuery";
import type { LocationOption } from "@/types";

const MAX_RESULTS = 7;

interface AnchorBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export function useDestinationSearch({
  onSelect,
  onCancel,
  autoFocus = false,
}: {
  onSelect: (location: LocationOption) => void;
  onCancel?: () => void;
  autoFocus?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const [anchorBox, setAnchorBox] = useState<AnchorBox | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  // Captured from the event handler so the portal never reads a ref during render.
  const captureAnchor = useCallback(() => {
    const element = anchorRef.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    setAnchorBox({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom });
  }, []);

  const results = useMemo(() => searchLocations(query, MAX_RESULTS), [query]);
  const hasQuery = query.trim().length > 0;
  const showPanel = open && hasQuery;
  const activeIndex = results.length > 0 ? Math.min(highlighted, results.length - 1) : -1;

  const setInputRef = useCallback(
    (element: HTMLInputElement | null) => {
      inputRef.current = element;
      if (element && autoFocus) element.focus();
    },
    [autoFocus],
  );

  const setAnchorRef = useCallback(
    (element: HTMLDivElement | null) => {
      anchorRef.current = element;
      if (!element || !showPanel) return;
      const handlePointerDown = (event: PointerEvent) => {
        const target = event.target;
        if (!(target instanceof Node)) return;
        if (element.contains(target)) return;
        if (
          target instanceof Element &&
          target.closest(`[data-destination-panel="${listboxId}"]`)
        ) {
          return;
        }
        setOpen(false);
      };
      document.addEventListener("pointerdown", handlePointerDown, true);
      return () => document.removeEventListener("pointerdown", handlePointerDown, true);
    },
    [listboxId, showPanel],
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
    captureAnchor();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (results.length === 0) return;
      if (!showPanel) {
        captureAnchor();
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
          captureAnchor();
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

    if (event.key === "Tab") setOpen(false);
  };

  const setListRef = useCallback(
    (list: HTMLUListElement | null) => {
      if (!list || !showPanel || activeIndex < 0) return;
      document.getElementById(`${listboxId}-opt-${activeIndex}`)?.scrollIntoView({
        block: "nearest",
      });
    },
    [activeIndex, listboxId, showPanel],
  );

  return {
    query,
    results,
    hasQuery,
    showPanel,
    activeIndex,
    listboxId,
    inputRef: setInputRef,
    anchorBox,
    setAnchorRef,
    setHighlighted,
    handleChange,
    handleKeyDown,
    selectLocation,
    activeOptionId: showPanel && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined,
    setListRef,
  };
}

export type DestinationSearch = ReturnType<typeof useDestinationSearch>;

const PANEL_CLASS = "rounded-[20px] border-2 border-ink bg-cream p-2 text-ink shadow-stamp-lg";

const OPTION_ACTIVE_CLASS = "bg-sun";
const OPTION_IDLE_CLASS = "hover:bg-sun/45";

interface DestinationResultsPortalProps {
  search: DestinationSearch;
  width: number;
  placement?: "top" | "bottom";
}

function DestinationResultsBody({ search }: { search: DestinationSearch }) {
  if (search.results.length === 0) {
    return (
      <p className="px-3 py-3 font-bricolage text-xs font-medium text-ink-muted" role="status">
        No matches for “{search.query.trim()}”. Try a city or country name.
      </p>
    );
  }

  return (
    <ul
      ref={search.setListRef}
      id={search.listboxId}
      role="listbox"
      aria-label="Destination suggestions"
      className="editor-scroll max-h-72 overflow-y-auto"
    >
      {search.results.map((location, index) => {
        const optionId = `${search.listboxId}-opt-${index}`;
        const isActive = index === search.activeIndex;
        return (
          <li
            key={location.id}
            id={optionId}
            role="option"
            aria-selected={isActive}
            onMouseDown={(event) => event.preventDefault()}
            onMouseEnter={() => search.setHighlighted(index)}
            onClick={() => search.selectLocation(location)}
            className={cn(
              "flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 transition-colors sm:px-2.5 sm:py-2",
              isActive ? OPTION_ACTIVE_CLASS : OPTION_IDLE_CLASS,
            )}
          >
            <span
              aria-hidden
              className="w-7 shrink-0 text-center font-emoji text-[20px] leading-none"
            >
              {location.flag}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-bricolage text-[15px] font-bold tracking-tight">
                {location.name}
              </span>
              <span
                className={cn(
                  "mt-0.5 block truncate font-bricolage text-[11.5px] font-medium",
                  isActive ? "text-ink/70" : "text-ink-muted",
                )}
              >
                {location.isCity ? location.country : location.countryCode}
              </span>
            </span>
            <span
              className={cn(
                "shrink-0 rounded-full px-1.5 py-0.5 font-bricolage text-[9.5px] font-extrabold tracking-[0.08em] uppercase",
                isActive ? "bg-cream text-ink" : "bg-ink text-white",
              )}
            >
              {location.isCity ? "City" : "Country"}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function DestinationResultsPortal({
  search,
  width,
  placement = "bottom",
}: DestinationResultsPortalProps) {
  const isCompact = useMediaQuery(COMPACT_VIEWPORT_QUERY);

  if (typeof document === "undefined" || !search.showPanel) return null;

  // On phones, keep suggestions in flow under the input so they stay attached
  // through scroll and the iOS keyboard instead of floating at a stale anchor.
  if (isCompact) {
    return (
      <div
        data-destination-panel={search.listboxId}
        className={cn("popover-enter relative z-50 mt-2 w-full overflow-hidden", PANEL_CLASS)}
      >
        <DestinationResultsBody search={search} />
      </div>
    );
  }

  const rect = search.anchorBox;
  if (!rect) return null;

  const panelWidth = Math.min(width, window.innerWidth - 16);
  const left = Math.min(Math.max(8, rect.left), window.innerWidth - panelWidth - 8);
  const style: CSSProperties =
    placement === "top"
      ? { left, width: panelWidth, bottom: window.innerHeight - rect.top + 10 }
      : { left, width: panelWidth, top: rect.bottom + 10 };

  return createPortal(
    <div
      data-destination-panel={search.listboxId}
      style={style}
      className={cn("fixed z-96 overflow-hidden", PANEL_CLASS)}
    >
      <DestinationResultsBody search={search} />
    </div>,
    document.body,
  );
}
