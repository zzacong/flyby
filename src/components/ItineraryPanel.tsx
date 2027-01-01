import { cn } from "cn";
import { ArrowLeftRight, CalendarDays, Download, GripVertical, Pencil, Trash2 } from "lucide-react";
import {
  memo,
  useCallback,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
} from "react";

import { useTripStore } from "@/store/useTripStore";
import {
  clampSpeedScale,
  formatStopTime,
  paceForSpeedScale,
  SPEED_SCALE_MAX,
  SPEED_SCALE_MIN,
  type ExportFps,
  type ExportResolution,
  type LocationOption,
  type PaceMode,
  type ThemeMode,
  type TripStop,
  type TripTimeline,
} from "@/types";

import { FlybyLogo } from "./FlybyLogo";
import { LocationSearch } from "./LocationSearch";
import { MonthYearPopover, type StopTimeValue } from "./MonthYearPopover";

interface ItineraryPanelProps {
  timeline: TripTimeline;
  activeStopIndex: number;
  onSelectStop: (index: number) => void;
  exporting: boolean;
  exportPercent: number;
  onExport: () => void;
  onCancelExport: () => void;
}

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

const FPS_OPTIONS: readonly { value: ExportFps; label: string }[] = [
  { value: 30, label: "30 fps" },
  { value: 60, label: "60 fps" },
];

const SEGMENT_BUTTON_CLASS =
  "h-7.5 rounded-full px-3.5 text-[12.5px] font-semibold tracking-[-0.005em] whitespace-nowrap transition-all disabled:cursor-not-allowed disabled:opacity-50";
const SEGMENT_ACTIVE_CLASS =
  "bg-white text-ink shadow-[0_1px_2px_rgba(15,23,42,0.08),0_2px_6px_rgba(15,23,42,0.07)]";
const SEGMENT_IDLE_CLASS = "text-[#566579] hover:text-ink";

function segmentClass(pressed: boolean): string {
  return cn(SEGMENT_BUTTON_CLASS, pressed ? SEGMENT_ACTIVE_CLASS : SEGMENT_IDLE_CLASS);
}

interface StopRowProps {
  stop: TripStop;
  index: number;
  isActive: boolean;
  isEditing: boolean;
  isReplacing: boolean;
  isDragging: boolean;
  dropEdge: "before" | "after" | null;
  isNew: boolean;
  onPreview: (index: number) => void;
  onToggleMonth: (id: string) => void;
  onCloseMonth: () => void;
  onChangeTime: (id: string, time: StopTimeValue) => void;
  onRemove: (id: string) => void;
  onStartReplace: (id: string) => void;
  onCancelReplace: () => void;
  onReplaceLocation: (id: string, location: LocationOption) => void;
  onDragStart: (id: string) => void;
  onDragOverRow: (id: string, after: boolean) => void;
  onDropRow: (id: string, after: boolean) => void;
  onDragEnd: () => void;
  onMoveKey: (index: number, delta: number) => void;
  onEnterEnd: (id: string) => void;
}

function StopRow({
  stop,
  index,
  isActive,
  isEditing,
  isReplacing,
  isDragging,
  dropEdge,
  isNew,
  onPreview,
  onToggleMonth,
  onCloseMonth,
  onChangeTime,
  onRemove,
  onStartReplace,
  onCancelReplace,
  onReplaceLocation,
  onDragStart,
  onDragOverRow,
  onDropRow,
  onDragEnd,
  onMoveKey,
  onEnterEnd,
}: StopRowProps) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const timeLabel = formatStopTime(stop);
  const hasTime = timeLabel.length > 0;

  const edgeAfter = (event: DragEvent<HTMLLIElement>): boolean => {
    const rect = event.currentTarget.getBoundingClientRect();
    return event.clientY > rect.top + rect.height / 2;
  };

  const handleDragStart = (event: DragEvent<HTMLLIElement>) => {
    if (isEditing || isReplacing) {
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
    onDragOverRow(stop.id, edgeAfter(event));
  };

  const handleDrop = (event: DragEvent<HTMLLIElement>) => {
    event.preventDefault();
    onDropRow(stop.id, edgeAfter(event));
  };

  const handleGripKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    onMoveKey(index, event.key === "ArrowUp" ? -1 : 1);
  };

  if (isReplacing) {
    return (
      <li className="group relative border-b border-line bg-[#FAFBFD]">
        <div className="flex w-full min-w-0 items-center">
          <LocationSearch
            compact
            autoFocus
            placeholder={`Replace ${stop.name}...`}
            onSelect={(location) => onReplaceLocation(stop.id, location)}
            onCancel={onCancelReplace}
          />
        </div>
      </li>
    );
  }

  const rowClass = cn(
    "group relative flex min-h-15.5 items-center gap-0.5 border-b border-line transition-[background-color,opacity] duration-150",
    isDragging ? "bg-paper-2 opacity-35" : "hover:bg-[#FAFBFD]",
    isActive &&
      !isDragging &&
      "bg-[linear-gradient(90deg,rgba(37,99,235,0.065)_0%,rgba(37,99,235,0.018)_55%,rgba(37,99,235,0)_100%)]",
    isNew && "row-enter",
  );

  const actionsClass = cn(
    "flex shrink-0 items-center pr-1",
    isActive
      ? "opacity-100"
      : "opacity-0 transition-all duration-150 group-focus-within:translate-x-0 group-focus-within:opacity-100 group-hover:translate-x-0 group-hover:opacity-100 max-lg:translate-x-0 max-lg:opacity-100",
  );

  return (
    <li
      draggable={!isEditing}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      onDragEnd={onDragEnd}
      onAnimationEnd={() => {
        if (isNew) onEnterEnd(stop.id);
      }}
      className={rowClass}
    >
      {isActive && !isDragging && (
        <span
          aria-hidden
          className="absolute top-3.25 bottom-3.25 left-0 w-0.75 rounded-[3px] bg-cobalt"
        />
      )}

      {dropEdge === "before" && (
        <span
          aria-hidden
          className="absolute inset-x-0 -top-px z-3 h-0.5 rounded-xs bg-cobalt shadow-[0_0_0_3px_rgba(37,99,235,0.12)]"
        />
      )}
      {dropEdge === "after" && (
        <span
          aria-hidden
          className="absolute inset-x-0 -bottom-px z-3 h-0.5 rounded-xs bg-cobalt shadow-[0_0_0_3px_rgba(37,99,235,0.12)]"
        />
      )}

      <button
        type="button"
        onClick={() => onPreview(index)}
        aria-label={`Preview stop ${index + 1}: ${stop.name}${stop.country ? `, ${stop.country}` : ""}`}
        aria-current={isActive ? "true" : undefined}
        className="flex min-w-0 flex-1 items-center gap-3 self-stretch py-2.5 pr-2 pl-3 text-left"
      >
        <span
          className={cn(
            "w-4.25 shrink-0 text-[11px] font-bold tracking-[0.02em] tabular-nums transition-colors",
            isActive ? "text-cobalt" : "text-[#7B8CA2]",
          )}
        >
          {index + 1}
        </span>
        <span
          aria-hidden
          className="w-7 shrink-0 -translate-y-px text-center font-emoji text-[21px] leading-none"
        >
          {stop.flag}
        </span>
        <span className="flex min-w-0 flex-col gap-px">
          <span className="truncate text-[15px] leading-[1.3] font-bold tracking-[-0.015em] text-ink">
            {stop.name}
          </span>
          {stop.country && (
            <span className="truncate text-[12.5px] leading-[1.35] font-medium text-muted">
              {stop.country}
            </span>
          )}
        </span>
      </button>

      <div ref={anchorRef} className="relative flex min-w-21.5 shrink-0 items-center justify-end">
        <button
          type="button"
          data-month-trigger
          onClick={() => onToggleMonth(stop.id)}
          aria-haspopup="dialog"
          aria-expanded={isEditing}
          title={hasTime ? "Edit month" : "Add a month to this stop"}
          aria-label={
            hasTime
              ? `Month for ${stop.name}: ${timeLabel}. Edit month`
              : `Add month for ${stop.name}`
          }
          className={cn(
            "inline-flex h-7 items-center gap-1.5 rounded-full text-xs whitespace-nowrap transition-colors",
            hasTime
              ? cn(
                  "px-2.5 font-semibold tabular-nums",
                  isActive
                    ? "bg-white text-ink shadow-[0_0_0_1px_rgba(15,23,42,0.07),0_1px_2px_rgba(15,23,42,0.05)]"
                    : "bg-[#F1F4F8] text-[#475569] hover:bg-[#E6ECF3] hover:text-ink",
                )
              : "px-2 font-medium text-muted hover:bg-[#F1F6FF] hover:text-cobalt",
          )}
        >
          <CalendarDays className="size-3 shrink-0 opacity-80" strokeWidth={1.9} aria-hidden />
          {hasTime ? timeLabel : "Add month"}
        </button>

        {isEditing && (
          <MonthYearPopover
            stopName={stop.name}
            month={stop.month}
            year={stop.year}
            anchorRef={anchorRef}
            onChange={(time) => onChangeTime(stop.id, time)}
            onClose={onCloseMonth}
          />
        )}
      </div>

      <div className={actionsClass}>
        <button
          type="button"
          onClick={() => onStartReplace(stop.id)}
          title="Change location"
          aria-label="Change location"
          className="grid size-7 place-items-center rounded-lg text-[#8494A8] transition-colors hover:bg-[#F1F6FF] hover:text-cobalt"
        >
          <ArrowLeftRight className="size-3.5" strokeWidth={1.9} aria-hidden />
        </button>
        <button
          type="button"
          onKeyDown={handleGripKeyDown}
          title="Drag to reorder · ↑ ↓ keys"
          aria-label={`Reorder ${stop.name}. Drag, or press the up and down arrow keys.`}
          className="grid size-7 cursor-grab place-items-center rounded-lg text-[#8494A8] transition-colors hover:bg-stage hover:text-ink active:cursor-grabbing"
        >
          <GripVertical className="size-3.75" aria-hidden />
        </button>
        <button
          type="button"
          onClick={() => onRemove(stop.id)}
          title="Remove stop"
          aria-label={`Remove ${stop.name}`}
          className="grid size-7 place-items-center rounded-lg text-[#8494A8] transition-colors hover:bg-[#FEF2F2] hover:text-[#DC2626]"
        >
          <Trash2 className="size-3.75" strokeWidth={1.8} aria-hidden />
        </button>
      </div>
    </li>
  );
}

function ItineraryPanelComponent({
  timeline,
  activeStopIndex,
  onSelectStop,
  exporting,
  exportPercent,
  onExport,
  onCancelExport,
}: ItineraryPanelProps) {
  const title = useTripStore((state) => state.title);
  const stops = useTripStore((state) => state.stops);
  const theme = useTripStore((state) => state.theme);
  const speedScale = useTripStore((state) => state.speedScale);
  const exportResolution = useTripStore((state) => state.exportResolution);
  const exportFps = useTripStore((state) => state.exportFps);
  const setTitle = useTripStore((state) => state.setTitle);
  const addStop = useTripStore((state) => state.addStop);
  const removeStop = useTripStore((state) => state.removeStop);
  const reorderStops = useTripStore((state) => state.reorderStops);
  const updateStopTime = useTripStore((state) => state.updateStopTime);
  const replaceStopLocation = useTripStore((state) => state.replaceStopLocation);
  const setTheme = useTripStore((state) => state.setTheme);
  const setPace = useTripStore((state) => state.setPace);
  const setSpeedScale = useTripStore((state) => state.setSpeedScale);
  const setExportResolution = useTripStore((state) => state.setExportResolution);
  const setExportFps = useTripStore((state) => state.setExportFps);
  const loadSample = useTripStore((state) => state.loadSample);
  const clearStops = useTripStore((state) => state.clearStops);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; after: boolean } | null>(null);
  const [newStopId, setNewStopId] = useState<string | null>(null);
  const addInputFocusRef = useRef<HTMLDivElement>(null);

  const stopCount = stops.length;
  const distanceKm = Math.round(timeline.totalDistanceKm).toLocaleString("en-US");
  const reelSeconds = Math.round(timeline.totalDurationSec);
  const clampedPercent = Math.max(0, Math.min(100, Math.round(exportPercent)));
  const speedProgress =
    ((clampSpeedScale(speedScale) - SPEED_SCALE_MIN) / (SPEED_SCALE_MAX - SPEED_SCALE_MIN)) * 100;

  const handleTitleChange = (value: string) => {
    setTitle(value);
  };

  const handleAdd = useCallback(
    (location: LocationOption) => {
      const stop = addStop(location);
      setNewStopId(stop.id);
      setEditingId(null);
      setReplacingId(null);
    },
    [addStop],
  );

  const handleToggleMonth = useCallback((id: string) => {
    setEditingId((current) => (current === id ? null : id));
    setReplacingId(null);
  }, []);

  const handleCloseMonth = useCallback(() => {
    setEditingId(null);
  }, []);

  const handleChangeTime = useCallback(
    (id: string, time: StopTimeValue) => {
      updateStopTime(id, time);
    },
    [updateStopTime],
  );

  const handleStartReplace = useCallback((id: string) => {
    setReplacingId(id);
    setEditingId((current) => (current === id ? null : current));
  }, []);

  const handleCancelReplace = useCallback(() => {
    setReplacingId(null);
  }, []);

  const handleReplaceLocation = useCallback(
    (id: string, location: LocationOption) => {
      replaceStopLocation(id, location);
      const index = stops.findIndex((stop) => stop.id === id);
      if (index >= 0) onSelectStop(index);
      setReplacingId(null);
    },
    [onSelectStop, replaceStopLocation, stops],
  );

  const handleRemove = useCallback(
    (id: string) => {
      removeStop(id);
      setEditingId((current) => (current === id ? null : current));
      setReplacingId((current) => (current === id ? null : current));
      setNewStopId((current) => (current === id ? null : current));
    },
    [removeStop],
  );

  const handleDragStart = useCallback((id: string) => {
    setDraggingId(id);
    setDropTarget(null);
  }, []);

  const handleDragOverRow = useCallback(
    (id: string, after: boolean) => {
      if (!draggingId || draggingId === id) {
        setDropTarget(null);
        return;
      }
      setDropTarget((current) =>
        current && current.id === id && current.after === after ? current : { id, after },
      );
    },
    [draggingId],
  );

  const handleDropRow = useCallback(
    (targetId: string, after: boolean) => {
      const sourceId = draggingId;
      setDraggingId(null);
      setDropTarget(null);
      if (!sourceId || sourceId === targetId) return;

      const from = stops.findIndex((stop) => stop.id === sourceId);
      if (from < 0) return;

      const remaining = stops.filter((stop) => stop.id !== sourceId);
      let to = remaining.findIndex((stop) => stop.id === targetId);
      if (to < 0) return;
      if (after) to += 1;
      if (to === from) return;

      reorderStops(from, to);
    },
    [draggingId, reorderStops, stops],
  );

  const handleDragEnd = useCallback(() => {
    setDraggingId(null);
    setDropTarget(null);
  }, []);

  const handleMoveKey = useCallback(
    (index: number, delta: number) => {
      const target = index + delta;
      if (target < 0 || target >= stops.length) return;
      reorderStops(index, target);
    },
    [reorderStops, stops.length],
  );

  const handleEnterEnd = useCallback((id: string) => {
    setNewStopId((current) => (current === id ? null : current));
  }, []);

  const handleLoadSample = () => {
    loadSample();
    setEditingId(null);
    setReplacingId(null);
    setNewStopId(null);
  };

  const handleClear = () => {
    clearStops();
    setEditingId(null);
    setReplacingId(null);
    setNewStopId(null);
    addInputFocusRef.current?.querySelector<HTMLInputElement>("input")?.focus();
  };

  const handleExportClick = () => {
    if (exporting || stopCount === 0) return;
    setEditingId(null);
    setReplacingId(null);
    onExport();
  };

  const handleTitleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" || event.key === "Escape") {
      event.preventDefault();
      event.currentTarget.blur();
    }
  };

  return (
    <section
      aria-label="Trip editor"
      className="editor-scroll bg-paper lg:h-dvh lg:overflow-x-hidden lg:overflow-y-auto"
    >
      <div className="mx-auto w-full max-w-160 px-6 pt-8 pb-10 sm:px-10 lg:px-12">
        <header className="flex items-center justify-between gap-4">
          <FlybyLogo />
          <div
            role="status"
            aria-live="polite"
            title="Your trip is saved in this browser"
            className="inline-flex cursor-default items-center gap-1.75 text-xs font-medium tracking-[0.005em] whitespace-nowrap text-muted"
          >
            <span
              aria-hidden
              className="size-1.5 rounded-full bg-[#22C55E] shadow-[0_0_0_3px_rgba(34,197,94,0.14)]"
            />
            Saved locally
          </div>
        </header>

        <div className="mt-8">
          <div className="mb-2 flex items-center justify-between gap-3">
            <label
              htmlFor="trip-video-title"
              className="flex items-center gap-1.5 pl-0.5 text-[10.5px] font-bold tracking-[0.13em] text-muted uppercase"
            >
              <Pencil className="size-3" strokeWidth={2} aria-hidden />
              Video title
            </label>
            <span className="text-[11px] font-medium text-faint">Shown in the video</span>
          </div>

          <div className="group/title relative -mx-2 rounded-xl border-b border-[#DDE4ED] px-2 py-1.5 transition-[background-color,border-color,box-shadow] duration-150 focus-within:border-cobalt/55 focus-within:bg-slate-50 focus-within:ring-2 focus-within:ring-cobalt/15 hover:bg-slate-50">
            <textarea
              id="trip-video-title"
              rows={1}
              maxLength={80}
              spellCheck={false}
              aria-label="Video title"
              placeholder="Untitled trip"
              title="Click to edit the video title"
              value={title}
              onChange={(event) => handleTitleChange(event.target.value)}
              onKeyDown={handleTitleKeyDown}
              className="block field-sizing-content w-full resize-none border-0 bg-transparent p-0 pr-8 font-serif text-[clamp(38px,4.4vw,56px)] leading-[1.02] font-medium tracking-[-0.024em] text-ink caret-cobalt placeholder:text-faint focus:outline-none"
            />
            <Pencil
              aria-hidden
              className="pointer-events-none absolute top-3.25 right-2.5 size-4 text-[#A9B5C5] transition-colors group-focus-within/title:text-cobalt group-hover/title:text-muted"
              strokeWidth={1.8}
            />
          </div>

          <p
            aria-live="polite"
            className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13.5px] font-medium tracking-[0.002em] text-muted"
          >
            <span>
              <b className="font-bold text-ink tabular-nums">{stopCount}</b>{" "}
              {stopCount === 1 ? "stop" : "stops"}
            </span>
            <span aria-hidden className="text-[#C3CDDA]">
              ·
            </span>
            <span>
              <b className="font-bold text-ink tabular-nums">{distanceKm}</b> km
            </span>
            <span aria-hidden className="text-[#C3CDDA]">
              ·
            </span>
            <span>
              ~<b className="font-bold text-ink tabular-nums">{reelSeconds}s</b> reel
            </span>
          </p>
        </div>

        <div className="mt-6">
          {stopCount > 0 ? (
            <ul className="border-t border-line">
              {stops.map((stop, index) => (
                <StopRow
                  key={stop.id}
                  stop={stop}
                  index={index}
                  isActive={index === activeStopIndex}
                  isEditing={editingId === stop.id}
                  isReplacing={replacingId === stop.id}
                  isDragging={draggingId === stop.id}
                  dropEdge={
                    dropTarget && dropTarget.id === stop.id
                      ? dropTarget.after
                        ? "after"
                        : "before"
                      : null
                  }
                  isNew={newStopId === stop.id}
                  onPreview={onSelectStop}
                  onToggleMonth={handleToggleMonth}
                  onCloseMonth={handleCloseMonth}
                  onChangeTime={handleChangeTime}
                  onRemove={handleRemove}
                  onStartReplace={handleStartReplace}
                  onCancelReplace={handleCancelReplace}
                  onReplaceLocation={handleReplaceLocation}
                  onDragStart={handleDragStart}
                  onDragOverRow={handleDragOverRow}
                  onDropRow={handleDropRow}
                  onDragEnd={handleDragEnd}
                  onMoveKey={handleMoveKey}
                  onEnterEnd={handleEnterEnd}
                />
              ))}
            </ul>
          ) : (
            <p className="border-t border-line px-3 py-5 text-[13px] font-medium text-muted">
              No stops yet. Search below to add your first destination.
            </p>
          )}

          <div ref={addInputFocusRef}>
            <LocationSearch onSelect={handleAdd} />
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-start gap-x-7 gap-y-3.5">
          <div className="flex flex-col gap-1.75">
            <span
              aria-hidden
              className="pl-1 text-[10.5px] font-bold tracking-[0.13em] text-muted uppercase"
            >
              Look
            </span>
            <div
              role="group"
              aria-label="Look"
              className="inline-flex items-center gap-0.5 rounded-full bg-[#F1F4F8] p-0.75"
            >
              {THEME_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={theme === option.value}
                  onClick={() => setTheme(option.value)}
                  className={segmentClass(theme === option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-1.75">
            <span
              aria-hidden
              className="pl-1 text-[10.5px] font-bold tracking-[0.13em] text-muted uppercase"
            >
              Pace
            </span>
            <div
              role="group"
              aria-label="Pace"
              className="inline-flex items-center gap-0.5 rounded-full bg-[#F1F4F8] p-0.75"
            >
              {PACE_OPTIONS.map((option) => {
                const isSelected = paceForSpeedScale(speedScale) === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setPace(option.value)}
                    className={segmentClass(isSelected)}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex max-w-67 min-w-53 flex-1 flex-col gap-1.75">
            <div className="flex items-center justify-between gap-2 pr-0.5 pl-1">
              <span
                aria-hidden
                className="text-[10.5px] font-bold tracking-[0.13em] text-muted uppercase"
              >
                Speed
              </span>
              <button
                type="button"
                onClick={() => setSpeedScale(1)}
                disabled={speedScale === 1}
                title={speedScale === 1 ? "Playback speed" : "Reset speed to 1.0×"}
                aria-label={
                  speedScale === 1
                    ? `Playback speed ${speedScale.toFixed(1)} times`
                    : `Playback speed ${speedScale.toFixed(1)} times. Reset to 1.0 times`
                }
                className={cn(
                  "rounded-full px-1.5 py-0.5 font-mono text-[11px] leading-none font-semibold tabular-nums transition-colors",
                  speedScale === 1
                    ? "cursor-default text-muted"
                    : "bg-[#F1F6FF] text-cobalt hover:bg-[#E4EEFF]",
                )}
              >
                {speedScale.toFixed(1)}×
              </button>
            </div>
            <div className="flex flex-col gap-0.5">
              <input
                type="range"
                min={SPEED_SCALE_MIN}
                max={SPEED_SCALE_MAX}
                step={0.1}
                value={speedScale}
                onChange={(event) => setSpeedScale(Number(event.target.value))}
                aria-label="Speed scale"
                aria-valuetext={`${speedScale.toFixed(1)}×`}
                className="speed-range"
                style={{ "--speed-progress": `${speedProgress}%` } as CSSProperties}
              />
              <div
                aria-hidden
                className="relative mx-1.75 h-3.5 font-mono text-[9px] leading-none font-medium tracking-[-0.01em] text-faint tabular-nums select-none"
              >
                <span className="absolute left-0">{SPEED_SCALE_MIN}×</span>
                <span
                  className="absolute -translate-x-1/2"
                  style={{
                    left: `${((1 - SPEED_SCALE_MIN) / (SPEED_SCALE_MAX - SPEED_SCALE_MIN)) * 100}%`,
                  }}
                >
                  1×
                </span>
                <span
                  className="absolute -translate-x-1/2"
                  style={{
                    left: `${((2 - SPEED_SCALE_MIN) / (SPEED_SCALE_MAX - SPEED_SCALE_MIN)) * 100}%`,
                  }}
                >
                  2×
                </span>
                <span className="absolute right-0">{SPEED_SCALE_MAX}×</span>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-6 border-t border-line pt-5">
          <div className="flex flex-wrap items-start gap-x-7 gap-y-3.5">
            <div className="flex flex-col gap-1.75">
              <span
                aria-hidden
                className="pl-1 text-[10.5px] font-bold tracking-[0.13em] text-muted uppercase"
              >
                Quality
              </span>
              <div
                role="group"
                aria-label="Export resolution"
                className="inline-flex items-center gap-0.5 rounded-full bg-[#F1F4F8] p-0.75"
              >
                {RESOLUTION_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={exportResolution === option.value}
                    disabled={exporting}
                    onClick={() => setExportResolution(option.value)}
                    className={segmentClass(exportResolution === option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.75">
              <span
                aria-hidden
                className="pl-1 text-[10.5px] font-bold tracking-[0.13em] text-muted uppercase"
              >
                FPS
              </span>
              <div
                role="group"
                aria-label="Export frame rate"
                className="inline-flex items-center gap-0.5 rounded-full bg-[#F1F4F8] p-0.75"
              >
                {FPS_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={exportFps === option.value}
                    disabled={exporting}
                    onClick={() => setExportFps(option.value)}
                    className={segmentClass(exportFps === option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-2.5">
            {exporting ? (
              <div
                className="flex min-w-0 flex-1 flex-col gap-2"
                role="group"
                aria-label="Exporting video"
              >
                <div className="flex items-center gap-3">
                  <div
                    role="progressbar"
                    aria-label="Export progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={clampedPercent}
                    className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-line"
                  >
                    <div
                      className="h-full rounded-full bg-cobalt transition-[width] duration-200 ease-out"
                      style={{ width: `${clampedPercent}%` }}
                    />
                  </div>
                  <span className="w-10 shrink-0 text-right text-[12.5px] font-bold text-ink tabular-nums">
                    {clampedPercent}%
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-medium text-muted">Rendering 9:16 MP4…</span>
                  <button
                    type="button"
                    onClick={onCancelExport}
                    className="rounded-lg px-2 py-1 text-xs font-semibold text-muted transition-colors hover:bg-[#F1F4F8] hover:text-ink"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleExportClick}
                  disabled={stopCount === 0}
                  title={stopCount === 0 ? "Add a stop before exporting" : undefined}
                  className="inline-flex h-11.5 items-center justify-center gap-2.5 rounded-xl bg-cobalt px-5 text-sm font-semibold tracking-[-0.005em] whitespace-nowrap text-white shadow-[0_1px_2px_rgba(15,23,42,0.1),0_10px_22px_-10px_rgba(37,99,235,0.65)] transition-all hover:bg-cobalt-dark hover:shadow-[0_1px_2px_rgba(15,23,42,0.1),0_12px_26px_-10px_rgba(37,99,235,0.72)] active:translate-y-px disabled:cursor-not-allowed disabled:bg-line disabled:text-faint disabled:shadow-none disabled:active:translate-y-0"
                >
                  <Download className="size-4 shrink-0" strokeWidth={2} aria-hidden />
                  Export 9:16 MP4
                </button>
                <button
                  type="button"
                  onClick={handleLoadSample}
                  className="inline-flex h-9.5 items-center rounded-lg px-3 text-[13px] font-semibold text-muted transition-colors hover:bg-[#F1F4F8] hover:text-ink"
                >
                  Sample
                </button>
                <button
                  type="button"
                  onClick={handleClear}
                  disabled={stopCount === 0}
                  className="inline-flex h-9.5 items-center rounded-lg px-3 text-[13px] font-semibold text-muted transition-colors hover:bg-[#F1F4F8] hover:text-ink disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted"
                >
                  Clear
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

export const ItineraryPanel = memo(ItineraryPanelComponent);
