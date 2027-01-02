// Shared studio infrastructure for Flyby's preview surface and itinerary editor.
import { cn } from "cn";
import { LoaderCircle } from "lucide-react";
import {
  memo,
  useCallback,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react";

import { GlobeRenderer } from "@/engine/globeRenderer";
import { PreviewController, pixelRatio, type PreviewSize } from "@/engine/previewController";
import { useTripStore } from "@/store/useTripStore";
import { stopReturnsHome } from "@/trip/route";
import { SPEED_SCALE_MAX, SPEED_SCALE_MIN, type ThemeMode, type TripTimeline } from "@/types";

export interface StudioModel {
  timeline: TripTimeline;
  timeSec: number;
  setTimeSec: Dispatch<SetStateAction<number>>;
  playing: boolean;
  setPlaying: Dispatch<SetStateAction<boolean>>;
  activeStopIndex: number;
  exporting: boolean;
  exportPercent: number;
  previewEnabled: boolean;
  onExport: () => void;
  onCancelExport: () => void;
  previewControlRef: RefObject<PreviewControl | null>;
  onSelectStop: (index: number) => void;
  onOpenTransfer: () => void;
}

export function formatClock(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const minutes = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${minutes}:${secs.toString().padStart(2, "0")}`;
}

export function formatReelLength(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.round(seconds)) : 0;
  const minutes = Math.floor(safe / 60);
  const secs = safe % 60;
  return minutes > 0 ? `${minutes}:${secs.toString().padStart(2, "0")}` : `${secs}s`;
}

export function blurOnEnterOrEscape(
  event: KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>,
): void {
  if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
  if (event.key !== "Enter" && event.key !== "Escape") return;
  event.preventDefault();
  event.currentTarget.blur();
}

export function SpeedTickLabels({ className }: { className?: string }) {
  const position = (value: number) =>
    ((value - SPEED_SCALE_MIN) / (SPEED_SCALE_MAX - SPEED_SCALE_MIN)) * 100;

  return (
    <div
      aria-hidden
      className={cn("relative h-3 text-[8.5px] leading-none tabular-nums select-none", className)}
    >
      <span className="absolute left-0">{SPEED_SCALE_MIN}×</span>
      <span className="absolute -translate-x-1/2" style={{ left: `${position(1)}%` }}>
        1×
      </span>
      <span className="absolute -translate-x-1/2" style={{ left: `${position(2)}%` }}>
        2×
      </span>
      <span className="absolute right-0">{SPEED_SCALE_MAX}×</span>
    </div>
  );
}

export function usePlayback(
  model: Pick<StudioModel, "timeline" | "timeSec" | "playing" | "setPlaying" | "setTimeSec">,
) {
  const { playing, timeSec, setPlaying, setTimeSec } = model;
  const total = model.timeline.totalDurationSec;
  const togglePlay = useCallback(() => {
    if (total <= 0) return;
    if (playing) {
      setPlaying(false);
      return;
    }
    if (timeSec >= total - 0.02) setTimeSec(0);
    setPlaying(true);
  }, [playing, setPlaying, setTimeSec, timeSec, total]);
  return { total, togglePlay };
}

const FALLBACK_SIZE: PreviewSize = { width: 360, height: 640 };

export interface PreviewControl {
  release: () => void;
  restore: () => void;
  retry: () => void;
}

interface PreviewSurfaceProps {
  timeline: TripTimeline;
  timeSec: number;
  onTimeChange: Dispatch<SetStateAction<number>>;
  playing: boolean;
  theme: ThemeMode;
  showSafeZones: boolean;
  exporting: boolean;
  exportPercent: number;
  controlRef: RefObject<PreviewControl | null>;
  onScrubberFrame: (timeSec: number, duration: number) => void;
  previewEnabled?: boolean;
  className?: string;
  children?: ReactNode;
}

function PreviewSurfaceComponent({
  timeline,
  timeSec,
  onTimeChange,
  playing,
  theme,
  showSafeZones,
  exporting,
  exportPercent,
  controlRef,
  onScrubberFrame,
  previewEnabled = true,
  className,
  children,
}: PreviewSurfaceProps) {
  const storeTitle = useTripStore((state) => state.title);
  const hudCanvasRef = useRef<HTMLCanvasElement>(null);
  const globeRef = useRef<GlobeRenderer | null>(null);
  const sizeRef = useRef<PreviewSize>(FALLBACK_SIZE);
  const [controller] = useState(() => new PreviewController(globeRef, hudCanvasRef));
  const [size, setSize] = useState<PreviewSize>(FALLBACK_SIZE);
  const [ready, setReady] = useState(false);
  const [sharpening, setSharpening] = useState(false);
  const [released, setReleased] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const themeRef = useRef(theme);
  themeRef.current = theme;

  const stops = timeline.stops;
  const total = timeline.totalDurationSec;
  const safeTime = total > 0 ? Math.min(Math.max(timeSec, 0), total) : 0;
  const title = storeTitle.trim() || "Untitled trip";
  const activeStopIndex = useMemo(() => {
    if (stops.length === 0) return -1;
    for (const segment of timeline.segments) {
      if (safeTime >= segment.startSec + segment.durationSec) continue;
      if (segment.kind === "stop") return segment.stopIndex;
      if (segment.kind === "flight") return segment.toStopIndex;
      return stops.length - 1;
    }
    return stops.length - 1;
  }, [safeTime, stops.length, timeline.segments]);
  const activeStop = activeStopIndex >= 0 ? stops[activeStopIndex] : undefined;
  const canvasLabel = activeStop
    ? `3D globe preview. ${theme === "daylight" ? "Daylight" : "Night"} look. Stop ${activeStopIndex + 1} of ${stops.length}: ${activeStop.name}.`
    : "Empty 9:16 globe preview";

  // Measure the laid-out frame so the WebGL and HUD canvases follow its exact size.
  const handleFrameRef = useCallback(
    (element: HTMLDivElement | null) => {
      if (!element) return;
      controller.resume();
      const measure = () => {
        const rect = element.getBoundingClientRect();
        const width = Math.max(1, Math.round(rect.width));
        const height = Math.max(1, Math.round(rect.height));
        if (sizeRef.current.width === width && sizeRef.current.height === height) return;
        const next = { width, height };
        sizeRef.current = next;
        setSize(next);
      };
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(element);
      return () => {
        observer.disconnect();
        controller.suspend();
      };
    },
    [controller],
  );

  // Own the WebGL canvas imperatively so StrictMode remounts always get a fresh context.
  const handleGlobeHostRef = useCallback(
    (host: HTMLDivElement | null) => {
      if (!host) return;
      if (!previewEnabled) {
        const previous = globeRef.current;
        globeRef.current = null;
        if (previous) {
          previous.dispose();
          previous.canvas.remove();
        }
        return;
      }
      let cancelled = false;
      let mountSeq = 0;
      let renderer: GlobeRenderer | null = null;

      const teardown = (notify: boolean) => {
        mountSeq += 1;
        const previous = renderer;
        renderer = null;
        if (previous) {
          if (globeRef.current === previous) globeRef.current = null;
          previous.dispose();
          previous.canvas.remove();
        }
        host.replaceChildren();
        if (notify) {
          setReady(false);
          setSharpening(false);
          setLoadError(false);
        }
      };

      const mount = () => {
        const seq = mountSeq + 1;
        mountSeq = seq;
        const canvas = document.createElement("canvas");
        canvas.setAttribute("aria-hidden", "true");
        canvas.className = "block h-full w-full";
        host.replaceChildren(canvas);

        let next: GlobeRenderer;
        try {
          const initial = sizeRef.current;
          next = new GlobeRenderer({
            canvas,
            width: initial.width,
            height: initial.height,
            pixelRatio: pixelRatio(),
            onEarthStatus: (status) => {
              if (!cancelled && seq === mountSeq) setSharpening(status.pendingSharp);
            },
          });
        } catch (error) {
          console.error("Flyby: could not create the WebGL globe.", error);
          return;
        }
        renderer = next;
        globeRef.current = next;

        next
          .whenReady(themeRef.current)
          .then(() => {
            if (cancelled || seq !== mountSeq || renderer !== next) return;
            setLoadError(false);
            setReady(true);
          })
          .catch((error: unknown) => {
            if (cancelled || seq !== mountSeq || renderer !== next) return;
            console.error("Flyby: globe renderer failed to initialise.", error);
            setLoadError(true);
          });
      };

      const control: PreviewControl = {
        release: () => {
          if (cancelled) return;
          setReleased(true);
          teardown(true);
        },
        restore: () => {
          if (cancelled || renderer) return;
          setReleased(false);
          mount();
        },
        retry: () => {
          if (cancelled) return;
          teardown(false);
          setReady(false);
          setSharpening(false);
          setLoadError(false);
          mount();
        },
      };
      controlRef.current = control;
      mount();

      return () => {
        cancelled = true;
        if (controlRef.current === control) controlRef.current = null;
        teardown(false);
      };
    },
    [controlRef, previewEnabled],
  );

  const handleHudCanvasRef = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      hudCanvasRef.current = canvas;
      if (!canvas) return;
      controller.update(
        { ready, size, safeTime, timeline, displayTitle: title, theme, showSafeZones },
        { playing, total, onTimeChange, onScrubberFrame },
      );
    },
    [
      controller,
      onScrubberFrame,
      onTimeChange,
      playing,
      ready,
      safeTime,
      showSafeZones,
      size,
      theme,
      timeline,
      title,
      total,
    ],
  );

  return (
    <div
      ref={handleFrameRef}
      data-theme={theme}
      className={cn("relative isolate aspect-9/16 overflow-hidden bg-night", className)}
    >
      <div
        ref={handleGlobeHostRef}
        role="img"
        aria-label={canvasLabel}
        className="absolute inset-0"
      />
      <canvas
        ref={handleHudCanvasRef}
        aria-hidden
        className="pointer-events-none absolute inset-0 z-2 block h-full w-full"
      />
      {!ready && !exporting && !released && stops.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="absolute inset-0 z-3 grid place-items-center overflow-hidden bg-night"
        >
          <div
            aria-hidden
            className="absolute size-[72%] rounded-full bg-[radial-gradient(circle_at_35%_30%,#3a7ca5_0%,#14324b_42%,#07131f_74%)] opacity-75"
          />
          <div
            aria-hidden
            className="absolute size-[72%] rounded-full shadow-[inset_-18px_-12px_38px_rgba(0,0,0,0.62),0_0_44px_rgba(90,142,200,0.28)]"
          />
          {loadError ? (
            <div className="relative flex flex-col items-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-full border-2 border-ink bg-cream px-3.5 py-2 text-[11.5px] leading-none font-extrabold whitespace-nowrap text-ink shadow-stamp-sm">
                Couldn’t load Earth
              </span>
              <button
                type="button"
                onClick={() => controlRef.current?.retry()}
                className="rounded-full border-2 border-ink bg-coral px-3.5 py-1.5 text-[11.5px] leading-none font-extrabold whitespace-nowrap text-white shadow-stamp-xs transition-colors hover:bg-coral-bright focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
              >
                Try again
              </button>
            </div>
          ) : (
            <span className="relative inline-flex items-center gap-2 rounded-full border-2 border-ink bg-cream px-3.5 py-2 text-[11.5px] leading-none font-extrabold whitespace-nowrap text-ink shadow-stamp-sm">
              <LoaderCircle
                className="size-3.5 animate-spin text-coral"
                strokeWidth={2.4}
                aria-hidden
              />
              Loading Earth…
            </span>
          )}
        </div>
      )}
      {ready && sharpening && !exporting && !released && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute top-2.5 left-1/2 z-3 flex -translate-x-1/2 items-center gap-1.5 rounded-full border-2 border-ink bg-cream/95 px-2.5 py-1 text-[10px] leading-none font-extrabold whitespace-nowrap text-ink shadow-stamp-xs"
        >
          <LoaderCircle className="size-3 animate-spin text-coral" strokeWidth={2.4} aria-hidden />
          Sharpening map…
        </div>
      )}
      {exporting && stops.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="absolute inset-0 z-4 grid place-items-center bg-night"
        >
          <span className="inline-flex items-center gap-2 rounded-full border-2 border-ink bg-cream px-3.5 py-2 text-[11.5px] leading-none font-extrabold whitespace-nowrap text-ink shadow-stamp-sm">
            <LoaderCircle
              className="size-3.5 animate-spin text-coral"
              strokeWidth={2.4}
              aria-hidden
            />
            Rolling your reel… {Math.round(exportPercent)}%
          </span>
        </div>
      )}
      {children}
    </div>
  );
}

export const PreviewSurface = memo(PreviewSurfaceComponent);

export function useScrubberSync() {
  const barRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLSpanElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const onScrubberFrame = useCallback((timeSec: number, duration: number) => {
    const ratio = duration > 0 ? Math.min(Math.max(timeSec / duration, 0), 1) : 0;
    const pct = ratio * 100;
    if (barRef.current) barRef.current.style.width = `${pct}%`;
    if (knobRef.current) knobRef.current.style.left = `${pct}%`;
    if (inputRef.current) inputRef.current.value = String(timeSec);
  }, []);

  return { barRef, knobRef, inputRef, onScrubberFrame };
}

export function useItineraryEditor(
  timeline: TripTimeline,
  onSelectStop: (index: number) => void,
  onExport: () => void,
) {
  const stops = useTripStore((state) => state.stops);
  const home = useTripStore((state) => state.home);
  const theme = useTripStore((state) => state.theme);
  const speedScale = useTripStore((state) => state.speedScale);
  const showSafeZones = useTripStore((state) => state.showSafeZones);
  const exportFps = useTripStore((state) => state.exportFps);
  const addStop = useTripStore((state) => state.addStop);
  const removeStop = useTripStore((state) => state.removeStop);
  const reorderStops = useTripStore((state) => state.reorderStops);
  const updateStopTime = useTripStore((state) => state.updateStopTime);
  const setStopTransport = useTripStore((state) => state.setStopTransport);
  const setAllStopTransports = useTripStore((state) => state.setAllStopTransports);
  const replaceStopLocation = useTripStore((state) => state.replaceStopLocation);
  const setHome = useTripStore((state) => state.setHome);
  const setStopRoundTrip = useTripStore((state) => state.setStopRoundTrip);
  const setTheme = useTripStore((state) => state.setTheme);
  const setPace = useTripStore((state) => state.setPace);
  const setSpeedScale = useTripStore((state) => state.setSpeedScale);
  const setShowSafeZones = useTripStore((state) => state.setShowSafeZones);
  const setExportFps = useTripStore((state) => state.setExportFps);
  const loadSample = useTripStore((state) => state.loadSample);
  const clearStops = useTripStore((state) => state.clearStops);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [transportEditingId, setTransportEditingId] = useState<string | null>(null);
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; after: boolean } | null>(null);
  const [newStopId, setNewStopId] = useState<string | null>(null);
  const addInputElementRef = useRef<HTMLElement | null>(null);
  // Callback ref accepts either the manifest wrapper (A) or the filmstrip list (B).
  const addInputFocusRef = useCallback((element: HTMLElement | null) => {
    addInputElementRef.current = element;
  }, []);

  const handleAdd = useCallback(
    (location: Parameters<typeof addStop>[0]) => {
      const stop = addStop(location);
      setNewStopId(stop.id);
      setEditingId(null);
      setTransportEditingId(null);
      setReplacingId(null);
    },
    [addStop],
  );

  const handleToggleMonth = useCallback((id: string) => {
    setEditingId((current) => (current === id ? null : id));
    setTransportEditingId(null);
    setReplacingId(null);
  }, []);

  const handleCloseMonth = useCallback(() => {
    setEditingId(null);
  }, []);

  const handleChangeTime = useCallback(
    (id: string, time: { month?: number; year?: number }) => {
      updateStopTime(id, time);
    },
    [updateStopTime],
  );

  const handleToggleRoundTrip = useCallback(
    (id: string) => {
      const target = useTripStore.getState().stops.find((stop) => stop.id === id);
      if (!target) return;
      setStopRoundTrip(id, !stopReturnsHome(target));
    },
    [setStopRoundTrip],
  );

  const handleToggleTransport = useCallback((id: string) => {
    setTransportEditingId((current) => (current === id ? null : id));
    setEditingId(null);
    setReplacingId(null);
  }, []);

  const handleCloseTransport = useCallback(() => {
    setTransportEditingId(null);
  }, []);

  const handleChangeTransport = useCallback(
    (id: string, transport: Parameters<typeof setStopTransport>[1]) => {
      setStopTransport(id, transport);
    },
    [setStopTransport],
  );

  const handleSetAllTransports = useCallback(
    (transport: Parameters<typeof setAllStopTransports>[0]) => {
      setAllStopTransports(transport);
      setTransportEditingId(null);
    },
    [setAllStopTransports],
  );

  const handleStartReplace = useCallback((id: string) => {
    setReplacingId(id);
    setEditingId((current) => (current === id ? null : current));
    setTransportEditingId(null);
  }, []);

  const handleCancelReplace = useCallback(() => {
    setReplacingId(null);
  }, []);

  const handleReplaceLocation = useCallback(
    (id: string, location: Parameters<typeof replaceStopLocation>[1]) => {
      replaceStopLocation(id, location);
      const index = useTripStore.getState().stops.findIndex((stop) => stop.id === id);
      if (index >= 0) onSelectStop(index);
      setReplacingId(null);
    },
    [onSelectStop, replaceStopLocation],
  );

  const handleRemove = useCallback(
    (id: string) => {
      removeStop(id);
      setEditingId((current) => (current === id ? null : current));
      setTransportEditingId((current) => (current === id ? null : current));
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
      const stopCount = useTripStore.getState().stops.length;
      if (target < 0 || target >= stopCount) return;
      reorderStops(index, target);
    },
    [reorderStops],
  );

  const handleEnterEnd = useCallback((id: string) => {
    setNewStopId((current) => (current === id ? null : current));
  }, []);

  const handleExportClick = useCallback(() => {
    setEditingId(null);
    setTransportEditingId(null);
    setReplacingId(null);
    onExport();
  }, [onExport]);

  const handleLoadSample = useCallback(() => {
    loadSample();
    setEditingId(null);
    setTransportEditingId(null);
    setReplacingId(null);
    setNewStopId(null);
  }, [loadSample]);

  const handleClear = useCallback(() => {
    clearStops();
    setEditingId(null);
    setTransportEditingId(null);
    setReplacingId(null);
    setNewStopId(null);
    addInputElementRef.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, [clearStops]);

  return {
    stops,
    home,
    theme,
    speedScale,
    showSafeZones,
    exportFps,
    setHome,
    setStopRoundTrip,
    setTheme,
    setPace,
    setSpeedScale,
    setShowSafeZones,
    setExportFps,
    editingId,
    transportEditingId,
    replacingId,
    draggingId,
    dropTarget,
    newStopId,
    addInputFocusRef,
    handleAdd,
    handleToggleMonth,
    handleCloseMonth,
    handleChangeTime,
    handleToggleRoundTrip,
    handleToggleTransport,
    handleCloseTransport,
    handleChangeTransport,
    handleSetAllTransports,
    handleStartReplace,
    handleCancelReplace,
    handleReplaceLocation,
    handleRemove,
    handleDragStart,
    handleDragOverRow,
    handleDropRow,
    handleDragEnd,
    handleMoveKey,
    handleEnterEnd,
    handleExportClick,
    handleLoadSample,
    handleClear,
    timeline,
  };
}

export function focusTrigger(
  anchorRef: RefObject<HTMLDivElement | null>,
  selector = "[data-month-trigger]",
): void {
  anchorRef.current?.querySelector<HTMLButtonElement>(selector)?.focus();
}
