// Flyby's studio: a jet-age poster workspace with a compact route list.
import { cn } from "cn";
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  CalendarDays,
  Check,
  Clapperboard,
  Download,
  GripVertical,
  Home,
  Link2,
  MapPin,
  Moon,
  Pencil,
  Plus,
  RotateCcw,
  Route,
  Scan,
  Share2,
  Sparkles,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import { memo, useCallback, useRef, useState, type CSSProperties, type DragEvent } from "react";

import { useTripStore } from "@/store/useTripStore";
import { stopReturnsHome } from "@/trip/route";
import { buildShareUrl, tripSpecFromState } from "@/trip/spec";
import {
  clampSpeedScale,
  EXPORT_FPS_OPTIONS,
  EXPORT_RESOLUTIONS,
  formatStopTime,
  paceForSpeedScale,
  SPEED_SCALE_MAX,
  SPEED_SCALE_MIN,
  stopTransport,
  type ExportFps,
  type ExportResolution,
  type LocationOption,
  type PaceMode,
  type StopTransport,
  type ThemeMode,
  type TripStop,
} from "@/types";

import { AgentPromptButton } from "./AgentPrompt";
import { DestinationResultsPortal, useDestinationSearch } from "./DestinationSearch";
import { MonthPicker } from "./MonthPicker";
import { SiteFooter } from "./SiteFooter";
import {
  blurOnEnterOrEscape,
  formatClock,
  formatReelLength,
  PreviewSurface,
  SpeedTickLabels,
  useItineraryEditor,
  usePlayback,
  useScrubberSync,
  type StudioModel,
} from "./studio";
import { STOP_TRANSPORT_META, STOP_TRANSPORT_ORDER, TransportPicker } from "./TransportPicker";

const THEME_OPTIONS: readonly { value: ThemeMode; label: string }[] = [
  { value: "daylight", label: "Daylight" },
  { value: "night", label: "Night" },
];

const PACE_OPTIONS: readonly { value: PaceMode; label: string }[] = [
  { value: "snappy", label: "Snappy" },
  { value: "normal", label: "Normal" },
  { value: "cinematic", label: "Cinematic" },
];

const RESOLUTION_OPTIONS: readonly { value: ExportResolution; label: string }[] = [
  { value: "1080p", label: "1080p" },
  { value: "1440p", label: "1440p" },
];

const FPS_OPTIONS: readonly { value: ExportFps; label: string }[] = EXPORT_FPS_OPTIONS.map(
  (fps) => ({ value: fps, label: `${fps} fps` }),
);

const KIT_LABEL =
  "text-[9.5px] leading-none font-extrabold tracking-[0.11em] text-ink-muted uppercase";
const KIT_SEGMENT_GROUP = "inline-flex rounded-full border-2 border-ink bg-white p-0.5";

const CARD_ICON =
  "grid h-9 w-7 shrink-0 place-items-center rounded-full text-ink transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-coral enabled:hover:bg-sun disabled:cursor-not-allowed disabled:opacity-25";

const CHANGE_BUTTON =
  "inline-flex h-9 w-7 shrink-0 items-center justify-center rounded-full text-ink/68 transition-colors hover:bg-sun hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-coral";

const ROW_FRAME =
  "relative flex h-11 items-center gap-1 rounded-[13px] border-2 border-ink bg-cream pr-1 pl-2 text-ink shadow-stamp-xs transition-[background-color,box-shadow] duration-150";

function sharedStopTransport(stops: readonly TripStop[]): StopTransport | null {
  const first = stops[0];
  if (!first) return null;
  const mode = stopTransport(first);
  return stops.every((stop) => stopTransport(stop) === mode) ? mode : null;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to the legacy path when clipboard permission is denied.
    }
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.readOnly = true;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    textarea.style.pointerEvents = "none";
    document.body.append(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    textarea.remove();
    return copied;
  } catch {
    return false;
  }
}

type CopyState = "idle" | "copied" | "error";

function CopyLinkButton() {
  const [state, setState] = useState<CopyState>("idle");
  const timerRef = useRef<number | null>(null);

  const cleanupRef = useCallback((node: HTMLButtonElement | null) => {
    if (node !== null) return;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const handleCopy = async () => {
    const shareUrl = buildShareUrl(
      tripSpecFromState(useTripStore.getState()),
      window.location.href,
    );
    const copied = await copyTextToClipboard(shareUrl);
    setState(copied ? "copied" : "error");
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setState("idle");
    }, 2200);
  };

  const label = state === "copied" ? "Copied!" : state === "error" ? "Copy failed" : "Copy link";

  return (
    <button
      ref={cleanupRef}
      type="button"
      onClick={() => {
        void handleCopy();
      }}
      title={
        state === "error"
          ? "Couldn't copy — copy the URL from the address bar"
          : "Copy a shareable link to this trip"
      }
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-full border-2 border-ink px-3 text-[10.5px] leading-none font-extrabold whitespace-nowrap shadow-stamp-xs transition-all hover:-translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral active:translate-y-0 active:shadow-none",
        state === "copied"
          ? "bg-ink text-cream"
          : state === "error"
            ? "bg-coral text-white"
            : "bg-sun text-ink hover:bg-sun-soft",
      )}
    >
      {state === "copied" ? (
        <Check className="size-3.25" strokeWidth={2.6} aria-hidden />
      ) : (
        <Link2 className="size-3.25" strokeWidth={2.4} aria-hidden />
      )}
      <span aria-live="polite">{label}</span>
    </button>
  );
}

function EmptyPreview({ onLoadSample }: { onLoadSample: () => void }) {
  return (
    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-sun px-6 text-center text-ink">
      <span className="grid size-13 place-items-center rounded-full border-2 border-ink bg-cream shadow-stamp-sm">
        <Clapperboard className="size-5.5" strokeWidth={1.9} aria-hidden />
      </span>
      <div>
        <p className="text-[29px] leading-[0.95] font-extrabold tracking-[-0.045em]">
          Your reel is a blank postcard.
        </p>
        <p className="mx-auto mt-2.5 max-w-56 text-[13px] leading-relaxed font-semibold text-ink/70">
          Add a stop to your route, or start with the sample trip.
        </p>
      </div>
      <button
        type="button"
        onClick={onLoadSample}
        className="inline-flex h-10 items-center gap-2 rounded-full border-2 border-ink bg-coral px-4 text-[13px] font-extrabold text-white shadow-stamp-sm transition-transform hover:-translate-y-px active:translate-y-0 active:shadow-none"
      >
        Load sample trip
      </button>
    </div>
  );
}

function AddDestinationSearch({ onAdd }: { onAdd: (location: LocationOption) => void }) {
  const search = useDestinationSearch({ onSelect: onAdd });
  const picked = search.results[search.activeIndex] ?? search.results[0];

  return (
    <div ref={search.setAnchorRef} className="relative w-full xl:w-67.5 2xl:w-77.5">
      <div className="flex h-10 items-center gap-1.5 rounded-full border-2 border-ink bg-cream py-1 pr-1 pl-3.5 shadow-stamp-xs transition-colors focus-within:bg-white">
        <Plus className="size-4 shrink-0 text-coral" strokeWidth={2.5} aria-hidden />
        <input
          ref={search.inputRef}
          type="text"
          role="combobox"
          aria-label="Add a destination"
          aria-expanded={search.showPanel}
          aria-controls={search.listboxId}
          aria-autocomplete="list"
          aria-activedescendant={search.activeOptionId}
          autoComplete="off"
          spellCheck={false}
          maxLength={64}
          placeholder="Add a destination"
          value={search.query}
          onChange={(event) => search.handleChange(event.target.value)}
          onKeyDown={search.handleKeyDown}
          className="h-7 min-w-0 flex-1 border-0 bg-transparent p-0 text-[13.5px] font-bold text-ink outline-none placeholder:text-ink/45 max-sm:text-base pointer-coarse:text-base"
        />
        <button
          type="button"
          onClick={() => {
            if (picked) search.selectLocation(picked);
          }}
          disabled={!picked}
          aria-label="Add destination"
          className="grid size-7 shrink-0 place-items-center rounded-full border-2 border-ink bg-coral text-white transition-colors hover:bg-sun hover:text-ink disabled:cursor-default disabled:border-transparent disabled:bg-ink/10 disabled:text-ink/30 disabled:hover:bg-ink/10 disabled:hover:text-ink/30"
        >
          <Plus className="size-3.5" strokeWidth={2.6} aria-hidden />
        </button>
      </div>
      <DestinationResultsPortal search={search} width={320} placement="top" />
    </div>
  );
}

function HomeSearchField({
  autoFocus = false,
  onSelect,
  onCancel,
}: {
  autoFocus?: boolean;
  onSelect: (location: LocationOption) => void;
  onCancel?: () => void;
}) {
  const search = useDestinationSearch({ autoFocus, onSelect, onCancel });
  const picked = search.results[search.activeIndex] ?? search.results[0];

  return (
    <div ref={search.setAnchorRef} className="relative min-w-0 flex-1 sm:max-w-64">
      <div className="flex h-9 items-center gap-1.5 rounded-full border-2 border-ink bg-white py-1 pr-1 pl-3 shadow-stamp-xs transition-colors focus-within:bg-cream">
        <Home className="size-3.5 shrink-0 text-coral" strokeWidth={2.4} aria-hidden />
        <input
          ref={search.inputRef}
          type="text"
          role="combobox"
          aria-label="Set home city"
          aria-expanded={search.showPanel}
          aria-controls={search.listboxId}
          aria-autocomplete="list"
          aria-activedescendant={search.activeOptionId}
          autoComplete="off"
          spellCheck={false}
          maxLength={64}
          placeholder="Set home city — e.g. Penang"
          value={search.query}
          onChange={(event) => search.handleChange(event.target.value)}
          onKeyDown={search.handleKeyDown}
          className="h-7 min-w-0 flex-1 border-0 bg-transparent p-0 text-[13px] font-bold text-ink outline-none placeholder:text-ink/45 max-sm:text-base pointer-coarse:text-base"
        />
        {picked && (
          <button
            type="button"
            onClick={() => search.selectLocation(picked)}
            aria-label={`Set home city to ${picked.name}`}
            className="grid size-7 shrink-0 place-items-center rounded-full border-2 border-ink bg-sun text-ink transition-colors hover:bg-coral hover:text-white"
          >
            <Check className="size-3.5" strokeWidth={2.6} aria-hidden />
          </button>
        )}
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel changing home city"
            className="grid size-7 shrink-0 place-items-center rounded-full text-ink/55 transition-colors hover:bg-sun hover:text-ink"
          >
            <X className="size-3.5" strokeWidth={2.2} aria-hidden />
          </button>
        )}
      </div>
      <DestinationResultsPortal search={search} width={300} placement="top" />
    </div>
  );
}

interface HomeBaseControlsProps {
  home: TripStop | null;
  onSetHome: (location: LocationOption | null) => void;
}

function HomeBaseControls({ home, onSetHome }: HomeBaseControlsProps) {
  const [editing, setEditing] = useState(false);
  const showSearch = !home || editing;

  return (
    <div className="mt-3 rounded-[16px] border-2 border-ink bg-cream px-2.5 py-2 shadow-stamp-xs">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
        <span className="flex shrink-0 items-center gap-1.5 text-ink">
          <span
            aria-hidden
            className="grid size-6 place-items-center rounded-full border-2 border-ink bg-sun"
          >
            <Home className="size-3.25" strokeWidth={2.4} />
          </span>
          <span className="text-[9.5px] leading-none font-extrabold tracking-[0.11em] text-ink-muted uppercase">
            Home city
          </span>
        </span>

        {showSearch ? (
          <HomeSearchField
            autoFocus={Boolean(home) && editing}
            onSelect={(location) => {
              onSetHome(location);
              setEditing(false);
            }}
            onCancel={home ? () => setEditing(false) : undefined}
          />
        ) : (
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            <span className="inline-flex h-9 min-w-0 items-center gap-1.5 rounded-full border-2 border-ink bg-sun px-2.5 shadow-stamp-xs">
              <span aria-hidden className="shrink-0 text-[17px] leading-none">
                {home.flag}
              </span>
              <span className="max-w-36 min-w-0 truncate text-[13px] leading-none font-extrabold tracking-[-0.02em]">
                {home.name}
              </span>
              {home.country && home.country !== home.name && (
                <span className="hidden max-w-28 truncate text-[10.5px] leading-none font-semibold text-ink/55 sm:inline">
                  {home.country}
                </span>
              )}
            </span>
            <button
              type="button"
              onClick={() => setEditing(true)}
              title="Change home city"
              aria-label={`Change home city from ${home.name}`}
              className={CHANGE_BUTTON}
            >
              <ArrowLeftRight className="size-3.5" strokeWidth={2.2} aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => {
                onSetHome(null);
                setEditing(false);
              }}
              title="Remove home city"
              aria-label={`Remove home city ${home.name}`}
              className={cn(CARD_ICON, "enabled:hover:bg-coral enabled:hover:text-white")}
            >
              <X className="size-3.5" strokeWidth={2.4} aria-hidden />
            </button>
          </div>
        )}
      </div>

      <p className="mt-1.5 pl-0.5 text-[10.5px] leading-snug font-semibold text-ink/55">
        {home
          ? `Use the round-trip button on each stop to fly back to ${home.name} after it.`
          : "Optional — set where you live to fly home between stops."}
      </p>
    </div>
  );
}

function TitleField({ disabled = false }: { disabled?: boolean }) {
  const title = useTripStore((state) => state.title);
  const setTitle = useTripStore((state) => state.setTitle);

  return (
    <div
      inert={disabled}
      aria-disabled={disabled || undefined}
      className={cn("transition-opacity", disabled && "opacity-60")}
    >
      <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <label
          htmlFor="trip-video-title"
          className="inline-flex cursor-text items-center gap-1.5 rounded-full border-2 border-ink bg-sun py-1 pr-2.5 pl-1 text-[11px] leading-none font-extrabold text-ink shadow-stamp-xs transition-colors hover:bg-sun-soft"
        >
          <span
            aria-hidden
            className="grid size-4.5 place-items-center rounded-full bg-coral text-white"
          >
            <Pencil className="size-2.5" strokeWidth={2.6} />
          </span>
          Ending title
        </label>
        <p
          id="trip-video-title-hint"
          className="text-[12px] leading-tight font-semibold text-ink/72"
        >
          Click to edit — this is the title on your reel&rsquo;s ending card.
        </p>
      </div>

      <div className="studio-compact-title-wrap relative mt-3.5">
        <span className="studio-compact-title relative inline-block max-w-full align-top text-[clamp(60px,7vw,112px)] leading-none">
          <textarea
            id="trip-video-title"
            rows={1}
            maxLength={80}
            spellCheck={false}
            aria-label="Video title"
            aria-describedby="trip-video-title-hint"
            placeholder="Untitled trip"
            title="Click to edit the ending title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={blurOnEnterOrEscape}
            className="studio-compact-title peer block field-sizing-content w-fit max-w-[min(11.8ch,100%)] cursor-text resize-none rounded-[20px] border-2 border-ink bg-cream px-[0.1em] pt-[0.04em] pb-[0.08em] text-[clamp(60px,7vw,112px)] leading-[1.1] font-extrabold tracking-[-0.062em] text-ink caret-coral shadow-stamp-md transition-[background-color,box-shadow,transform] duration-150 placeholder:text-ink/25 hover:-translate-y-0.5 hover:bg-white hover:shadow-stamp-xl focus-visible:-translate-y-0.5 focus-visible:bg-white focus-visible:shadow-stamp-xl focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-coral"
          />
          <svg
            aria-hidden
            viewBox="0 0 420 14"
            preserveAspectRatio="none"
            className="pointer-events-none absolute bottom-[0.07em] left-[0.13em] h-[0.1em] w-[min(62%,420px)] text-coral"
          >
            <path
              d="M3 9.5C68 3.5 150 3 234 6.5c58 2.4 116 2.2 183-1.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="5"
              strokeLinecap="round"
            />
          </svg>
          <label
            htmlFor="trip-video-title"
            aria-hidden
            className="absolute -top-2.5 -right-2.5 grid size-7 -rotate-6 cursor-text place-items-center rounded-full border-2 border-ink bg-coral text-white shadow-stamp-xs transition-[transform,background-color,color] duration-150 peer-focus-visible:rotate-3 peer-focus-visible:bg-sun peer-focus-visible:text-ink hover:rotate-3"
          >
            <Pencil className="size-3.5" strokeWidth={2.4} aria-hidden />
          </label>
        </span>
      </div>
    </div>
  );
}

interface ReplaceStopRowProps {
  stop: TripStop;
  onCancelReplace: () => void;
  onReplaceLocation: (id: string, location: LocationOption) => void;
}

function ReplaceStopRow({ stop, onCancelReplace, onReplaceLocation }: ReplaceStopRowProps) {
  const replaceSearch = useDestinationSearch({
    autoFocus: true,
    onSelect: (location) => onReplaceLocation(stop.id, location),
    onCancel: onCancelReplace,
  });

  return (
    <li className="min-w-0">
      <div ref={replaceSearch.setAnchorRef} className={`${ROW_FRAME} gap-1.5 pr-1 pl-2.5`}>
        <ArrowLeftRight className="size-3.5 shrink-0 text-ink/55" strokeWidth={2.2} aria-hidden />
        <input
          ref={replaceSearch.inputRef}
          type="text"
          role="combobox"
          aria-label="Change destination"
          aria-expanded={replaceSearch.showPanel}
          aria-controls={replaceSearch.listboxId}
          aria-autocomplete="list"
          aria-activedescendant={replaceSearch.activeOptionId}
          autoComplete="off"
          spellCheck={false}
          maxLength={64}
          placeholder={`Replace ${stop.name}…`}
          value={replaceSearch.query}
          onChange={(event) => replaceSearch.handleChange(event.target.value)}
          onKeyDown={replaceSearch.handleKeyDown}
          className="h-7 min-w-0 flex-1 rounded-full border-2 border-ink bg-sun px-2.5 text-[12.5px] font-bold text-ink outline-none placeholder:text-ink/50 focus:bg-white max-sm:text-base pointer-coarse:text-base"
        />
        <button
          type="button"
          onClick={onCancelReplace}
          aria-label="Cancel replacing destination"
          className="grid size-7 shrink-0 place-items-center rounded-full text-ink/55 transition-colors hover:bg-sun hover:text-ink"
        >
          <X className="size-3.5" strokeWidth={2.2} aria-hidden />
        </button>
      </div>
      <DestinationResultsPortal search={replaceSearch} width={320} placement="top" />
    </li>
  );
}

interface StopRowProps {
  stop: TripStop;
  index: number;
  totalStops: number;
  homeName: string | null;
  isActive: boolean;
  isEditingTime: boolean;
  isEditingTransport: boolean;
  isReplacing: boolean;
  isDragging: boolean;
  dropEdge: "before" | "after" | null;
  isNew: boolean;
  onPreview: (index: number) => void;
  onToggleMonth: (id: string) => void;
  onCloseMonth: () => void;
  onChangeTime: (id: string, time: { month?: number; year?: number }) => void;
  onToggleRoundTrip: (id: string) => void;
  onToggleTransport: (id: string) => void;
  onCloseTransport: () => void;
  onChangeTransport: (id: string, transport: StopTransport) => void;
  onChangeAllTransport: (transport: StopTransport) => void;
  onRemove: (id: string) => void;
  onStartReplace: (id: string) => void;
  onCancelReplace: () => void;
  onReplaceLocation: (id: string, location: LocationOption) => void;
  onMove: (index: number, delta: -1 | 1) => void;
  onDragStart: (id: string) => void;
  onDragOverRow: (id: string, after: boolean) => void;
  onDropRow: (id: string, after: boolean) => void;
  onDragEnd: () => void;
  onEnterEnd: (id: string) => void;
}

const StopRow = memo(function StopRow({
  stop,
  index,
  totalStops,
  homeName,
  isActive,
  isEditingTime,
  isEditingTransport,
  isReplacing,
  isDragging,
  dropEdge,
  isNew,
  onPreview,
  onToggleMonth,
  onCloseMonth,
  onChangeTime,
  onToggleRoundTrip,
  onToggleTransport,
  onCloseTransport,
  onChangeTransport,
  onChangeAllTransport,
  onRemove,
  onStartReplace,
  onCancelReplace,
  onReplaceLocation,
  onMove,
  onDragStart,
  onDragOverRow,
  onDropRow,
  onDragEnd,
  onEnterEnd,
}: StopRowProps) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const transportAnchorRef = useRef<HTMLDivElement>(null);
  const timeLabel = formatStopTime(stop);
  const hasTime = timeLabel.length > 0;
  const returnsHome = stopReturnsHome(stop);
  const transport = stopTransport(stop);
  const transportMeta = STOP_TRANSPORT_META[transport];
  const TransportIcon = transportMeta.Icon;

  // The rack is a single column below md (vertical edges) and a grid above md (side edges).
  const isAfter = (element: HTMLElement, clientX: number, clientY: number): boolean => {
    const rect = element.getBoundingClientRect();
    const stacked = window.matchMedia("(width < 768px)").matches;
    return stacked ? clientY > rect.top + rect.height / 2 : clientX > rect.left + rect.width / 2;
  };

  const handleDragStart = (event: DragEvent<HTMLLIElement>) => {
    if (isEditingTime || isEditingTransport || isReplacing) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", stop.id);
    onDragStart(stop.id);
  };

  const handleDragOver = (event: DragEvent<HTMLLIElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    onDragOverRow(stop.id, isAfter(event.currentTarget, event.clientX, event.clientY));
  };

  const handleDrop = (event: DragEvent<HTMLLIElement>) => {
    event.preventDefault();
    onDropRow(stop.id, isAfter(event.currentTarget, event.clientX, event.clientY));
  };

  if (isReplacing) {
    return (
      <ReplaceStopRow
        stop={stop}
        onCancelReplace={onCancelReplace}
        onReplaceLocation={onReplaceLocation}
      />
    );
  }

  return (
    <li
      draggable={!isEditingTime && !isEditingTransport}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      onDragEnd={onDragEnd}
      onAnimationEnd={() => {
        if (isNew) onEnterEnd(stop.id);
      }}
      className={cn("group relative min-w-0", isDragging && "opacity-35")}
    >
      {dropEdge === "before" && (
        <span
          aria-hidden
          className="absolute -top-1.5 right-2 left-2 z-20 h-1 rounded-full bg-ink shadow-cream-ring md:top-1.5 md:right-auto md:bottom-1.5 md:-left-1.75 md:h-auto md:w-1"
        />
      )}
      {dropEdge === "after" && (
        <span
          aria-hidden
          className="absolute right-2 -bottom-2 left-2 z-20 h-1 rounded-full bg-ink shadow-cream-ring md:top-1.5 md:-right-1.75 md:bottom-1.5 md:left-auto md:h-auto md:w-1"
        />
      )}

      <div
        className={cn(
          ROW_FRAME,
          "max-[359px]:gap-0.5",
          isActive ? "bg-sun shadow-stamp-sm" : "hover:bg-white",
          isNew && "row-enter",
        )}
      >
        <span aria-hidden className="hidden shrink-0 cursor-grab text-ink/25 2xl:block">
          <GripVertical className="size-3.5" strokeWidth={2.2} />
        </span>

        <span
          aria-hidden
          className="w-5 shrink-0 text-center text-[17px] leading-none max-[359px]:hidden"
        >
          {stop.flag}
        </span>
        <span className="shrink-0 font-dm-mono text-[9px] leading-none text-ink/45 tabular-nums max-[359px]:hidden">
          {String(index + 1).padStart(2, "0")}
        </span>

        <button
          type="button"
          onClick={() => onPreview(index)}
          aria-label={`Preview stop ${index + 1}: ${stop.name}${stop.country ? `, ${stop.country}` : ""}`}
          aria-current={isActive ? "true" : undefined}
          title={stop.country ? `${stop.name}, ${stop.country}` : stop.name}
          className="flex min-w-0 flex-1 cursor-pointer flex-col items-start justify-center rounded-md px-1 text-left leading-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-coral md:flex-row md:items-baseline md:justify-start md:gap-1.5"
        >
          <span className="block max-w-full truncate text-[15px] leading-[1.05] font-extrabold tracking-[-0.03em]">
            {stop.name}
          </span>
          {stop.country && (
            <span className="block max-w-full truncate text-[9.5px] leading-[1.15] font-bold text-ink/50 md:hidden 2xl:inline 2xl:text-[11px] 2xl:leading-none 2xl:font-semibold 2xl:text-ink/55">
              {stop.country}
            </span>
          )}
        </button>

        {homeName && (
          <button
            type="button"
            role="switch"
            aria-checked={returnsHome}
            aria-label={`Round trip back to ${homeName} after ${stop.name}`}
            title={
              returnsHome
                ? `Round trip: flies back to ${homeName} after ${stop.name}`
                : `One-way: continues from ${stop.name} without flying back to ${homeName}`
            }
            onClick={() => onToggleRoundTrip(stop.id)}
            className={cn(
              "inline-flex h-6 w-6 shrink-0 items-center justify-center gap-1 rounded-full border-2 p-0 text-[9px] leading-none font-extrabold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral 2xl:w-24 2xl:px-2",
              returnsHome
                ? "border-ink bg-sun text-ink hover:bg-sun-soft"
                : "border-ink/30 bg-white/70 text-ink/45 hover:border-ink hover:bg-white hover:text-ink/70",
            )}
          >
            <RotateCcw className="size-3 shrink-0" strokeWidth={2.3} aria-hidden />
            <span className="hidden 2xl:inline">{returnsHome ? "Round trip" : "One-way"}</span>
          </button>
        )}

        <div ref={transportAnchorRef} className="relative shrink-0">
          <button
            type="button"
            data-transport-trigger
            onClick={() => onToggleTransport(stop.id)}
            aria-haspopup="dialog"
            aria-expanded={isEditingTransport}
            title={`Travel mode: ${transportMeta.label}`}
            aria-label={`Travel mode for ${stop.name}: ${transportMeta.label}. Change travel mode`}
            className={cn(
              "inline-flex size-8 shrink-0 items-center justify-center rounded-full border-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-coral",
              transport === "plane"
                ? "border-transparent bg-ink/8 text-ink/55 hover:border-ink hover:bg-ink hover:text-white"
                : "border-ink bg-coral text-white hover:bg-ink",
            )}
          >
            <TransportIcon className="size-3.5" strokeWidth={2.2} aria-hidden />
          </button>
          {isEditingTransport && (
            <TransportPicker
              stopName={stop.name}
              transport={transport}
              stopCount={totalStops}
              anchorRef={transportAnchorRef}
              onChange={(next) => onChangeTransport(stop.id, next)}
              onChangeAll={onChangeAllTransport}
              onClose={onCloseTransport}
            />
          )}
        </div>

        <div ref={anchorRef} className="relative shrink-0">
          <button
            type="button"
            data-month-trigger
            onClick={() => onToggleMonth(stop.id)}
            aria-haspopup="dialog"
            aria-expanded={isEditingTime}
            title={hasTime ? "Edit month" : "Add a month to this stop"}
            aria-label={
              hasTime
                ? `Month for ${stop.name}: ${timeLabel}. Edit month`
                : `Add month for ${stop.name}`
            }
            className={cn(
              "inline-flex h-6 w-16 items-center justify-center gap-1 rounded-full px-1.5 text-[10px] leading-none font-bold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
              hasTime
                ? "bg-ink text-white hover:bg-ink-soft"
                : "bg-ink/8 text-ink/55 hover:bg-ink hover:text-white",
            )}
          >
            {hasTime ? (
              <>
                <CalendarDays
                  className="hidden size-3 max-[359px]:block"
                  strokeWidth={2}
                  aria-hidden
                />
                <span className="tabular-nums max-[359px]:hidden">{timeLabel}</span>
              </>
            ) : (
              <>
                <CalendarDays className="size-3" strokeWidth={2} aria-hidden />
                <span className="max-[359px]:hidden">Date</span>
              </>
            )}
          </button>
          {isEditingTime && (
            <MonthPicker
              stopName={stop.name}
              month={stop.month}
              year={stop.year}
              anchorRef={anchorRef}
              onChange={(time) => onChangeTime(stop.id, time)}
              onClose={onCloseMonth}
              placement="top"
            />
          )}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => onStartReplace(stop.id)}
            title="Change location"
            aria-label={`Change location for ${stop.name}`}
            className={CHANGE_BUTTON}
          >
            <ArrowLeftRight className="size-3.5" strokeWidth={2.2} aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => onMove(index, -1)}
            disabled={index === 0}
            title="Move earlier"
            aria-label={`Move ${stop.name} earlier`}
            className={CARD_ICON}
          >
            <ArrowUp className="size-3.5" strokeWidth={2.3} aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => onMove(index, 1)}
            disabled={index === totalStops - 1}
            title="Move later"
            aria-label={`Move ${stop.name} later`}
            className={CARD_ICON}
          >
            <ArrowDown className="size-3.5" strokeWidth={2.3} aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => onRemove(stop.id)}
            title="Remove stop"
            aria-label={`Remove ${stop.name}`}
            className={cn(CARD_ICON, "enabled:hover:bg-coral enabled:hover:text-white")}
          >
            <Trash2 className="size-3.25" strokeWidth={2} aria-hidden />
          </button>
        </div>
      </div>
    </li>
  );
});

export function TripStudio({ model }: { model: StudioModel }) {
  const editor = useItineraryEditor(model.timeline, model.onSelectStop, model.onExport);
  const { total, togglePlay } = usePlayback(model);
  const scrubber = useScrubberSync();
  const { stops, home, theme, speedScale, showSafeZones, exportResolution, exportFps, timeline } =
    editor;
  const activeStopIndex = model.activeStopIndex;
  const stopCount = stops.length;
  const commonTransport = sharedStopTransport(stops);
  const safeTime = total > 0 ? Math.min(Math.max(model.timeSec, 0), total) : 0;
  const distanceKm = Math.round(timeline.totalDistanceKm).toLocaleString("en-US");
  const speedProgress =
    ((clampSpeedScale(speedScale) - SPEED_SCALE_MIN) / (SPEED_SCALE_MAX - SPEED_SCALE_MIN)) * 100;
  const clampedPercent = Math.max(0, Math.min(100, Math.round(model.exportPercent)));
  const activePace = paceForSpeedScale(speedScale);
  const resolution = EXPORT_RESOLUTIONS[exportResolution];
  const rangeStyle = {
    "--range-progress": `${speedProgress}%`,
  } as CSSProperties;
  const progressPct = total > 0 ? (safeTime / total) * 100 : 0;

  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-hidden bg-linear-to-b from-sky-top via-sky-mid to-sky-bottom font-bricolage text-ink selection:bg-sun selection:text-ink">
      <div
        aria-hidden
        className="studio-dot-grid pointer-events-none absolute top-24 left-0 h-107.5 w-145 mask-[linear-gradient(90deg,#000_0%,transparent_86%)] opacity-45"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -top-47.5 -right-42.5 hidden size-165 rounded-full bg-sun-soft/45 md:block xl:-top-37.5 xl:-right-25 xl:size-152.5"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -top-31.25 -right-26.25 hidden size-130 rounded-full bg-sun shadow-sun-ring md:block xl:-top-23.75 xl:-right-9 xl:size-122.5"
      />

      <header className="relative z-30 flex shrink-0 items-center justify-between gap-4 px-5 pt-5 sm:px-8 xl:h-17.5 xl:px-10 xl:py-0">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-9 shrink-0 -rotate-6 place-items-center rounded-full border-2 border-ink bg-sun shadow-stamp-xs">
            <svg viewBox="0 0 24 24" className="size-4.5" aria-hidden>
              <path d="M21 3 3 10.2l6.6 2.7L16 5.5l-4.4 8.3 6.5 2.8L21 3Z" className="fill-ink" />
            </svg>
          </span>
          <span className="text-[25px] leading-none font-extrabold tracking-[-0.06em] whitespace-nowrap">
            flyby<span className="text-coral">.</span>
          </span>
          <span className="ml-1 hidden rounded-full bg-ink px-3 py-1.5 text-[10.5px] leading-none font-bold tracking-[-0.01em] whitespace-nowrap text-cream sm:inline">
            Trips → Reels, in your browser
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2.5 text-[11.5px] font-bold">
          <button
            type="button"
            onClick={model.onOpenTransfer}
            inert={model.exporting}
            title="Share a link, copy trip JSON, or import a trip"
            aria-label="Share or import trip"
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border-2 border-ink bg-sun px-3 py-1.5 text-[10.5px] leading-none font-extrabold whitespace-nowrap shadow-stamp-xs transition-all hover:-translate-y-px hover:bg-sun-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral active:translate-y-0 active:shadow-none",
              model.exporting && "opacity-45 saturate-50",
            )}
          >
            <Share2 className="size-3.25" strokeWidth={2.4} aria-hidden />
            <span className="sm:hidden">Share</span>
            <span className="hidden sm:inline">Share / import</span>
          </button>
          <span
            role="status"
            aria-live="polite"
            title="Your trip is saved in this browser"
            className="hidden items-center gap-1.5 rounded-full bg-white/55 px-3 py-1.5 text-ink/75 lg:inline-flex"
          >
            <span aria-hidden className="size-1.5 rounded-full bg-success" />
            Saved locally
          </span>
          <span
            className={cn("hidden sm:inline-flex", model.exporting && "opacity-45 saturate-50")}
            inert={model.exporting}
          >
            <CopyLinkButton />
          </span>
          <span className="hidden rounded-full border-2 border-ink bg-cream px-3 py-1.5 text-[10.5px] leading-none font-extrabold whitespace-nowrap shadow-stamp-xs sm:inline-flex">
            9:16 / {exportFps} FPS
          </span>
        </div>
      </header>

      <main className="relative z-10 flex flex-1 flex-col pb-6">
        <svg
          aria-hidden
          viewBox="0 0 1440 900"
          preserveAspectRatio="xMidYMid slice"
          className="pointer-events-none absolute inset-0 hidden h-full w-full xl:block"
        >
          <path
            d="M-40 310 C 210 145, 460 315, 730 220 S 1110 55, 1490 195"
            fill="none"
            className="stroke-coral"
            strokeWidth="2.5"
            strokeDasharray="3 13"
            strokeLinecap="round"
            opacity="0.75"
          />
          <path
            d="M1218 124c18-16 38-15 51 4-16 3-33 1-51-4Zm-12 21c21 1 37 11 43 33-19-1-34-12-43-33Z"
            className="fill-coral"
            opacity="0.75"
          />
        </svg>

        <div className="relative max-xl:contents xl:grid xl:flex-1 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] xl:px-10 xl:pt-1">
          <div className="flex min-w-0 flex-col max-xl:contents xl:pr-6">
            <div className="order-1 px-5 pt-6 sm:px-8 xl:px-0 xl:pt-0">
              <p className="flex flex-wrap items-start gap-x-2 gap-y-1 text-[13px] leading-tight font-bold text-ink/72">
                <span
                  aria-hidden
                  className="mt-[6.5px] inline-block h-0.75 w-7 shrink-0 rounded-full bg-coral"
                />
                Been somewhere good? Make it an Instagram Reel.
              </p>

              <TitleField disabled={model.exporting} />

              <div
                aria-live="polite"
                className="studio-compact-stats relative z-2 mt-7 flex flex-wrap items-center gap-2.5 lg:mt-8"
              >
                <span className="inline-flex -rotate-2 items-center gap-1.5 rounded-full border-2 border-ink bg-cream px-3.5 py-1.5 text-[12.5px] leading-none font-bold shadow-stamp-sm">
                  <MapPin className="size-3.5" strokeWidth={2.2} aria-hidden />
                  <span className="tabular-nums">{stopCount}</span>{" "}
                  {stopCount === 1 ? "stop" : "stops"}
                </span>
                <span className="inline-flex rotate-1 items-center gap-1.5 rounded-full border-2 border-ink bg-sun px-3.5 py-1.5 text-[12.5px] leading-none font-bold shadow-stamp-sm">
                  <Route className="size-3.5" strokeWidth={2.2} aria-hidden />
                  <span className="tabular-nums">{distanceKm}</span> km
                </span>
                <span className="inline-flex -rotate-1 items-center gap-1.5 rounded-full border-2 border-ink bg-coral px-3.5 py-1.5 text-[12.5px] leading-none font-bold text-white shadow-stamp-sm">
                  <Clapperboard className="size-3.5" strokeWidth={2.2} aria-hidden />
                  <span className="tabular-nums">{formatReelLength(total)}</span> reel
                </span>
              </div>
            </div>

            <section
              aria-label="Route stops"
              inert={model.exporting}
              className={cn(
                "studio-compact-route relative z-20 order-2 mt-7 border-t-[3px] border-ink bg-coral px-4 pt-5 pb-14 transition-opacity sm:px-8 xl:mt-4 xl:rounded-[22px] xl:border-2 xl:px-4 xl:pt-4 xl:pb-4 xl:shadow-stamp-lg",
                model.exporting && "opacity-60",
              )}
            >
              <div
                aria-hidden
                className="airmail-band absolute inset-x-0 -top-2.75 h-2.75 border-t-2 border-ink xl:hidden"
              />

              <div ref={editor.addInputFocusRef} className="relative">
                <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-cream">
                    <h2 className="text-[21px] leading-none font-extrabold tracking-[-0.04em]">
                      Your route
                    </h2>
                    <span className="rounded-full border-2 border-ink bg-sun px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-ink">
                      {stopCount} {stopCount === 1 ? "stop" : "stops"}
                    </span>
                    <span className="text-[11.5px] leading-tight font-semibold text-cream/88">
                      Drag a row, or use ↑ ↓ to reorder.
                    </span>
                    <span className="flex items-center gap-2.5 text-[11.5px] leading-tight font-bold">
                      <button
                        type="button"
                        onClick={editor.handleLoadSample}
                        className="underline decoration-cream/40 underline-offset-4 transition-colors hover:text-white hover:decoration-sun"
                      >
                        Load sample
                      </button>
                      <span aria-hidden className="h-3 w-px bg-cream/35" />
                      <button
                        type="button"
                        onClick={editor.handleClear}
                        disabled={stopCount === 0}
                        className="underline decoration-cream/40 underline-offset-4 transition-colors hover:text-white hover:decoration-sun disabled:cursor-default disabled:opacity-45 disabled:hover:text-cream disabled:hover:decoration-cream/40"
                      >
                        Clear
                      </button>
                    </span>
                  </div>
                  <AddDestinationSearch onAdd={editor.handleAdd} />
                </div>

                <HomeBaseControls home={home} onSetHome={editor.setHome} />

                {stopCount > 0 && (
                  <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-2">
                    <div
                      role="group"
                      aria-label="Travel mode for every stop"
                      className="inline-flex flex-wrap items-center gap-0.5 rounded-[18px] border-2 border-ink bg-cream p-1 shadow-stamp-xs"
                    >
                      <span className="px-2 text-[9.5px] leading-none font-extrabold tracking-[0.11em] text-ink/55 uppercase">
                        All stops
                      </span>
                      {STOP_TRANSPORT_ORDER.map((value) => {
                        const { label, Icon } = STOP_TRANSPORT_META[value];
                        const active = commonTransport === value;
                        return (
                          <button
                            key={value}
                            type="button"
                            data-route-transport={value}
                            onClick={() => editor.handleSetAllTransports(value)}
                            aria-pressed={active}
                            aria-label={`Set every stop to ${label}`}
                            title={`Set every stop to ${label}`}
                            className={cn(
                              "inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] leading-none font-extrabold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-coral pointer-coarse:h-10 pointer-coarse:px-3 pointer-coarse:text-[13px]",
                              active
                                ? "bg-ink text-white"
                                : "text-ink/58 hover:bg-sun hover:text-ink",
                            )}
                          >
                            <Icon
                              className="size-3.5 pointer-coarse:size-4"
                              strokeWidth={2.3}
                              aria-hidden
                            />
                            {label}
                          </button>
                        );
                      })}
                    </div>
                    {commonTransport === null && (
                      <span className="rounded-full bg-ink/20 px-2.5 py-1 text-[9.5px] leading-none font-extrabold tracking-[0.08em] text-cream uppercase">
                        Mixed
                      </span>
                    )}
                    <span className="text-[10.5px] leading-tight font-semibold text-cream/85">
                      One click sets every stop. Override any row below.
                    </span>
                  </div>
                )}

                {stopCount > 0 ? (
                  <ul
                    aria-label="Destination list"
                    className="mt-3 grid grid-cols-1 gap-x-3 gap-y-2 pt-0.5 pb-0.5 md:grid-cols-2"
                  >
                    {stops.map((stop, index) => (
                      <StopRow
                        key={stop.id}
                        stop={stop}
                        index={index}
                        totalStops={stopCount}
                        homeName={home?.name ?? null}
                        isActive={index === activeStopIndex}
                        isEditingTime={editor.editingId === stop.id}
                        isEditingTransport={editor.transportEditingId === stop.id}
                        isReplacing={editor.replacingId === stop.id}
                        isDragging={editor.draggingId === stop.id}
                        dropEdge={
                          editor.dropTarget && editor.dropTarget.id === stop.id
                            ? editor.dropTarget.after
                              ? "after"
                              : "before"
                            : null
                        }
                        isNew={editor.newStopId === stop.id}
                        onPreview={model.onSelectStop}
                        onToggleMonth={editor.handleToggleMonth}
                        onCloseMonth={editor.handleCloseMonth}
                        onChangeTime={editor.handleChangeTime}
                        onToggleRoundTrip={editor.handleToggleRoundTrip}
                        onToggleTransport={editor.handleToggleTransport}
                        onCloseTransport={editor.handleCloseTransport}
                        onChangeTransport={editor.handleChangeTransport}
                        onChangeAllTransport={editor.handleSetAllTransports}
                        onRemove={editor.handleRemove}
                        onStartReplace={editor.handleStartReplace}
                        onCancelReplace={editor.handleCancelReplace}
                        onReplaceLocation={editor.handleReplaceLocation}
                        onMove={editor.handleMoveKey}
                        onDragStart={editor.handleDragStart}
                        onDragOverRow={editor.handleDragOverRow}
                        onDropRow={editor.handleDropRow}
                        onDragEnd={editor.handleDragEnd}
                        onEnterEnd={editor.handleEnterEnd}
                      />
                    ))}
                  </ul>
                ) : (
                  <div className="mt-3 rounded-[20px] border-2 border-dashed border-cream/75 bg-coral-deep px-4 py-5 text-[13px] leading-relaxed font-bold text-cream/95">
                    No stops yet. Add a destination above, or load the sample trip to see the whole
                    route.
                  </div>
                )}
              </div>
            </section>

            <div className="studio-compact-kit relative z-2 order-4 mx-5 mt-7 mb-2 rounded-3xl border-2 border-ink bg-cream p-4 shadow-stamp-lg sm:mx-8 xl:mx-0 xl:mt-4 xl:mb-0">
              <div
                inert={model.exporting}
                className={cn(
                  "flex flex-wrap items-center gap-x-5 gap-y-3.5 transition-opacity",
                  model.exporting && "opacity-60",
                )}
              >
                <div>
                  <span className={cn("mb-1.5 block", KIT_LABEL)}>Look</span>
                  <div
                    role="group"
                    aria-label="Look"
                    className="inline-flex rounded-full border-2 border-ink bg-sun p-0.5"
                  >
                    {THEME_OPTIONS.map((option) => {
                      const pressed = theme === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          aria-pressed={pressed}
                          onClick={() => editor.setTheme(option.value)}
                          className={cn(
                            "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] leading-none font-bold whitespace-nowrap transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral",
                            pressed
                              ? "bg-ink text-white shadow-sheen"
                              : "text-ink hover:bg-white/35",
                          )}
                        >
                          {option.value === "daylight" ? (
                            <Sun className="size-3.5" strokeWidth={2.3} aria-hidden />
                          ) : (
                            <Moon className="size-3.5" strokeWidth={2.3} aria-hidden />
                          )}
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <span className={cn("mb-1.5 block", KIT_LABEL)}>Pace</span>
                  <div
                    role="group"
                    aria-label="Pace"
                    className="inline-flex rounded-full border-2 border-ink bg-white p-0.5"
                  >
                    {PACE_OPTIONS.map((option) => {
                      const isSelected = activePace === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => editor.setPace(option.value)}
                          className={cn(
                            "h-8 rounded-full px-2.5 text-[12px] leading-none font-bold whitespace-nowrap transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral",
                            isSelected
                              ? "bg-coral text-white"
                              : "text-ink/70 hover:bg-sun/55 hover:text-ink",
                          )}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="min-w-42 flex-1">
                  <div className="mb-0.5 flex items-center justify-between gap-2">
                    <span className={KIT_LABEL}>Speed</span>
                    <button
                      type="button"
                      onClick={() => editor.setSpeedScale(1)}
                      disabled={speedScale === 1}
                      title={speedScale === 1 ? "Playback speed" : "Reset speed to 1.0×"}
                      aria-label={
                        speedScale === 1
                          ? `Playback speed ${speedScale.toFixed(1)} times`
                          : `Playback speed ${speedScale.toFixed(1)} times. Reset to 1.0 times`
                      }
                      className={cn(
                        "rounded-full px-1.5 py-0.5 font-dm-mono text-[10px] leading-none font-medium tabular-nums transition-colors",
                        speedScale === 1
                          ? "cursor-default text-ink"
                          : "bg-sun text-ink hover:bg-sun-soft",
                      )}
                    >
                      {speedScale.toFixed(1)}×
                    </button>
                  </div>
                  <input
                    type="range"
                    min={SPEED_SCALE_MIN}
                    max={SPEED_SCALE_MAX}
                    step={0.1}
                    value={speedScale}
                    onChange={(event) => editor.setSpeedScale(Number(event.target.value))}
                    aria-label="Speed scale"
                    aria-valuetext={`${speedScale.toFixed(1)}×`}
                    className="speed-range"
                    style={rangeStyle}
                  />
                  <SpeedTickLabels className="mt-0.5 font-dm-mono text-ink/50" />
                </div>
              </div>

              <div
                inert={model.exporting}
                className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t-2 border-dashed border-ink/14 pt-2.5"
              >
                <div className="flex items-center gap-2">
                  <span className={KIT_LABEL}>Quality</span>
                  <div role="group" aria-label="Export resolution" className={KIT_SEGMENT_GROUP}>
                    {RESOLUTION_OPTIONS.map((option) => {
                      const pressed = exportResolution === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          aria-pressed={pressed}
                          disabled={model.exporting}
                          onClick={() => editor.setExportResolution(option.value)}
                          className={cn(
                            "h-7 rounded-full px-2.5 text-[11.5px] leading-none font-bold whitespace-nowrap transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral disabled:cursor-not-allowed disabled:opacity-45",
                            pressed
                              ? "bg-ink text-white"
                              : "text-ink/65 hover:bg-sun/55 hover:text-ink",
                          )}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className={KIT_LABEL}>FPS</span>
                  <div role="group" aria-label="Export frame rate" className={KIT_SEGMENT_GROUP}>
                    {FPS_OPTIONS.map((option) => {
                      const pressed = exportFps === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          aria-pressed={pressed}
                          disabled={model.exporting}
                          onClick={() => editor.setExportFps(option.value)}
                          className={cn(
                            "h-7 rounded-full px-2.5 text-[11.5px] leading-none font-bold whitespace-nowrap transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral disabled:cursor-not-allowed disabled:opacity-45",
                            pressed
                              ? "bg-ink text-white"
                              : "text-ink/65 hover:bg-sun/55 hover:text-ink",
                          )}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <span className="ml-auto hidden font-dm-mono text-[9.5px] leading-none text-ink/45 sm:inline">
                  {resolution.width}×{resolution.height}
                </span>
              </div>

              <div className="mt-3 border-t-2 border-dashed border-ink/14 pt-3">
                {model.exporting ? (
                  <div role="group" aria-label="Exporting video">
                    <div className="flex items-center justify-between gap-3 text-[12px] font-extrabold">
                      <span>Rolling your reel… {clampedPercent}%</span>
                      <button
                        type="button"
                        onClick={model.onCancelExport}
                        className="text-[11.5px] font-bold text-ink/60 underline underline-offset-4 hover:text-ink"
                      >
                        Cancel
                      </button>
                    </div>
                    <div
                      role="progressbar"
                      aria-label="Export progress"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={clampedPercent}
                      className="mt-2 h-2.5 overflow-hidden rounded-full border-2 border-ink bg-white"
                    >
                      <div
                        className="h-full rounded-full bg-coral transition-[width] duration-200 ease-out"
                        style={{ width: `${clampedPercent}%` }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={editor.handleExportClick}
                      disabled={stopCount === 0}
                      title={stopCount === 0 ? "Add a stop before exporting" : undefined}
                      className="inline-flex h-11 min-w-47 flex-1 items-center justify-center gap-2 rounded-full border-2 border-ink bg-coral px-5 text-[14px] leading-none font-extrabold text-white shadow-stamp-sm transition-all hover:-translate-y-px hover:bg-coral-bright active:translate-y-0 active:shadow-none disabled:cursor-not-allowed disabled:border-ink/20 disabled:bg-ink/10 disabled:text-ink/35 disabled:shadow-none disabled:hover:translate-y-0"
                    >
                      <Download className="size-4 shrink-0" strokeWidth={2.4} aria-hidden />
                      Export 9:16 MP4
                    </button>
                    <button
                      type="button"
                      aria-pressed={showSafeZones}
                      title="Preview Instagram Reels safe zones (never baked into export)"
                      onClick={() => editor.setShowSafeZones(!showSafeZones)}
                      className={cn(
                        "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border-2 border-ink px-3.5 text-[12.5px] leading-none font-bold whitespace-nowrap transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral",
                        showSafeZones
                          ? "bg-sun text-ink shadow-stamp-xs"
                          : "bg-white text-ink/65 hover:bg-sun/45 hover:text-ink",
                      )}
                    >
                      <Scan className="size-3.75" strokeWidth={2} aria-hidden />
                      Safe zones
                    </button>
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] font-bold text-ink/55">
                  <span>
                    {stopCount} {stopCount === 1 ? "stop" : "stops"} / {formatClock(total)} /{" "}
                    {resolution.width}×{resolution.height} / {exportFps} fps
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="relative order-3 flex min-w-0 flex-col items-center justify-center px-5 pt-9 pb-2 sm:px-8 xl:order-0 xl:h-full xl:px-0 xl:pt-0 xl:pb-0 xl:pl-4">
            <div
              aria-hidden
              className="absolute top-1/2 left-1/2 hidden size-[min(74vh,620px)] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-dashed border-ink/18 xl:block"
            />

            <div className="relative z-2 flex flex-col items-center">
              <div className="relative rotate-[2.2deg] rounded-[30px] border-[3px] border-ink bg-ink p-1.5 shadow-reel transition-transform duration-300 hover:rotate-1">
                <span
                  aria-hidden
                  className="absolute -top-5 -left-5 z-20 grid size-16 rotate-[-14deg] place-items-center rounded-full border-2 border-ink bg-sun text-center shadow-stamp-sm"
                >
                  <span className="text-[13px] leading-[0.9] font-extrabold tracking-[-0.02em]">
                    REEL
                    <span className="mt-0.5 block font-dm-mono text-[8px] font-medium tracking-[0.06em]">
                      9:16
                    </span>
                  </span>
                </span>

                <PreviewSurface
                  timeline={timeline}
                  timeSec={safeTime}
                  onTimeChange={model.setTimeSec}
                  playing={model.playing}
                  theme={theme}
                  showSafeZones={showSafeZones}
                  exporting={model.exporting}
                  exportPercent={model.exportPercent}
                  controlRef={model.previewControlRef}
                  onScrubberFrame={scrubber.onScrubberFrame}
                  className="w-[min(68vw,300px)] rounded-[21px] xl:h-[min(calc(100dvh-380px),545px)] xl:w-auto"
                >
                  {stopCount === 0 && <EmptyPreview onLoadSample={editor.handleLoadSample} />}
                </PreviewSurface>
              </div>

              <div
                role="group"
                aria-label="Reel playback controls"
                inert={model.exporting}
                className={cn(
                  "relative z-20 -mt-5 flex w-[min(86vw,336px)] items-center gap-2 rounded-full border-2 border-ink bg-cream py-1.5 pr-1.5 pl-1.5 shadow-stamp-md transition-opacity",
                  model.exporting && "opacity-60",
                )}
              >
                <button
                  type="button"
                  onClick={togglePlay}
                  disabled={total <= 0}
                  aria-label={model.playing ? "Pause reel preview" : "Play reel preview"}
                  aria-pressed={model.playing}
                  className="grid size-9.5 shrink-0 place-items-center rounded-full border-2 border-ink bg-coral text-white transition-all hover:scale-[1.04] hover:bg-coral-bright active:scale-95 disabled:cursor-default disabled:border-ink/15 disabled:bg-ink/10 disabled:text-ink/30 disabled:hover:scale-100"
                >
                  {model.playing ? (
                    <svg
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      aria-hidden
                      className="block size-4"
                    >
                      <rect x="6.5" y="5" width="3.8" height="14" rx="1.2" />
                      <rect x="13.7" y="5" width="3.8" height="14" rx="1.2" />
                    </svg>
                  ) : (
                    <svg
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      aria-hidden
                      className="block size-4 translate-x-px"
                    >
                      <path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l11-6.8a.8.8 0 0 0 0-1.4l-11-6.8A.8.8 0 0 0 8 5.2Z" />
                    </svg>
                  )}
                </button>

                <span className="shrink-0 font-dm-mono text-[10px] leading-none font-medium whitespace-nowrap text-ink/60 tabular-nums">
                  <span className="text-ink">{formatClock(safeTime)}</span>/{formatClock(total)}
                </span>

                <div className="relative flex h-5 min-w-0 flex-1 items-center has-focus-visible:ring-2 has-focus-visible:ring-coral/55 has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-cream">
                  <div
                    aria-hidden
                    className="pointer-events-none relative h-0.75 w-full rounded-full bg-ink/15"
                  >
                    <div
                      ref={scrubber.barRef}
                      className="absolute inset-y-0 left-0 rounded-full bg-coral"
                      style={{ width: `${progressPct}%` }}
                    />
                    <span
                      ref={scrubber.knobRef}
                      className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink bg-cream"
                      style={{ left: `${progressPct}%` }}
                    />
                  </div>
                  <input
                    ref={scrubber.inputRef}
                    type="range"
                    min={0}
                    max={total > 0 ? total : 1}
                    step={0.01}
                    value={safeTime}
                    disabled={total <= 0}
                    onChange={(event) => model.setTimeSec(Number(event.target.value))}
                    aria-label="Scrub reel timeline"
                    aria-valuetext={`${formatClock(safeTime)} of ${formatClock(total)}`}
                    className="absolute inset-0 z-10 h-full w-full cursor-pointer appearance-none bg-transparent opacity-0 disabled:cursor-default"
                  />
                </div>

                <button
                  type="button"
                  aria-pressed={showSafeZones}
                  aria-label="Safe zone guides"
                  title="Preview Instagram Reels safe zones (never baked into export)"
                  onClick={() => editor.setShowSafeZones(!showSafeZones)}
                  className={cn(
                    "grid size-8 shrink-0 place-items-center rounded-full border-2 border-ink transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral",
                    showSafeZones
                      ? "bg-sun text-ink"
                      : "bg-white text-ink/55 hover:bg-sun/50 hover:text-ink",
                  )}
                >
                  <Scan className="size-3.5" strokeWidth={2.1} aria-hidden />
                </button>
              </div>
            </div>
          </div>

          <section
            aria-label="Build a trip with an AI agent"
            className="relative z-20 order-0 mt-5 px-5 sm:px-8 xl:order-none xl:col-span-2 xl:mt-6 xl:self-start xl:px-0 xl:pt-0"
          >
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-[18px] border-2 border-ink bg-sun px-3.5 py-2 shadow-stamp-sm sm:px-4">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="grid size-7 shrink-0 -rotate-6 place-items-center rounded-full border-2 border-ink bg-cream shadow-stamp-xs">
                  <Sparkles className="size-3.5" strokeWidth={2.3} aria-hidden />
                </span>
                <p className="text-[12.5px] leading-tight font-extrabold tracking-[-0.015em] text-ink sm:text-[13.5px]">
                  Tired of adding stops one by one?{" "}
                  <span className="font-semibold text-ink/75">
                    Ask ChatGPT or Claude to build your route.
                  </span>
                </p>
              </div>
              <AgentPromptButton label="Copy the prompt" />
            </div>
          </section>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
