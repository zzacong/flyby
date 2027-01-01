import { cn } from "cn";
import { useCallback, useMemo, useRef, useState } from "react";

import { ItineraryPanel } from "@/components/ItineraryPanel";
import { PreviewStage } from "@/components/PreviewStage";
import { buildTimeline } from "@/engine/timeline";
import { downloadBlob, exportTripToMp4, type ExportProgress } from "@/engine/videoExporter";
import { useTripStore } from "@/store/useTripStore";

import { EXPORT_RESOLUTIONS, type TripTimeline } from "./types";

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function activeStopIndexAt(timeline: TripTimeline, timeSec: number): number {
  const { stops, segments } = timeline;
  if (stops.length === 0) return -1;
  for (const segment of segments) {
    if (timeSec >= segment.startSec + segment.durationSec) continue;
    if (segment.kind === "stop") return segment.stopIndex;
    if (segment.kind === "flight") return segment.toStopIndex;
    return stops.length - 1;
  }
  return stops.length - 1;
}

export default function App() {
  const title = useTripStore((state) => state.title);
  const stops = useTripStore((state) => state.stops);
  const theme = useTripStore((state) => state.theme);
  const pace = useTripStore((state) => state.pace);
  const speedScale = useTripStore((state) => state.speedScale);
  const exportResolution = useTripStore((state) => state.exportResolution);
  const exportFps = useTripStore((state) => state.exportFps);

  const timeline = useMemo(() => buildTimeline(stops, pace, speedScale), [stops, pace, speedScale]);
  const total = timeline.totalDurationSec;

  const [timeSec, setTimeSec] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [exportPercent, setExportPercent] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // An empty itinerary has nothing to play; reset during render instead of in an effect.
  if (total <= 0) {
    if (playing) setPlaying(false);
    if (timeSec !== 0) setTimeSec(0);
  }

  const safeTime = total > 0 ? Math.min(Math.max(timeSec, 0), total) : 0;
  const activeStopIndex = useMemo(
    () => activeStopIndexAt(timeline, safeTime),
    [timeline, safeTime],
  );

  const handleRootRef = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    if (!useTripStore.persist.hasHydrated()) {
      void useTripStore.persist.rehydrate();
    }
    return () => {
      abortRef.current?.abort();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, []);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, 3600);
  }, []);

  const handleSelectStop = useCallback(
    (index: number) => {
      const start = timeline.stopStartTimes[index];
      if (start === undefined) return;
      setPlaying(false);
      setTimeSec(start);
    },
    [timeline],
  );

  const handleExport = useCallback(async () => {
    if (abortRef.current || stops.length === 0) return;

    const controller = new AbortController();
    abortRef.current = controller;
    setPlaying(false);
    setExportPercent(0);

    const handleProgress = (info: ExportProgress) => {
      if (controller.signal.aborted) return;
      setExportPercent(Math.min(100, Math.max(0, Math.round(info.progress * 100))));
    };

    try {
      const { width, height } = EXPORT_RESOLUTIONS[exportResolution];
      const result = await exportTripToMp4({
        title: title.trim() || "Untitled trip",
        stops,
        theme,
        pace,
        speedScale,
        width,
        height,
        fps: exportFps,
        onProgress: handleProgress,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      downloadBlob(result.blob, result.filename);
      showToast(`Saved your reel as ${result.filename}.`);
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) {
        showToast("Export cancelled.");
      } else {
        console.error("Flyby export failed.", error);
        const detail = error instanceof Error && error.message ? ` ${error.message}` : "";
        showToast(`Export failed.${detail}`);
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setExportPercent(null);
    }
  }, [exportFps, exportResolution, pace, showToast, speedScale, stops, theme, title]);

  const handleExportClick = useCallback(() => {
    void handleExport();
  }, [handleExport]);

  const handleCancelExport = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  return (
    <div
      ref={handleRootRef}
      className="min-h-dvh bg-paper font-sans text-ink lg:grid lg:grid-cols-[minmax(0,55fr)_minmax(0,45fr)] lg:items-start"
    >
      <ItineraryPanel
        timeline={timeline}
        activeStopIndex={activeStopIndex}
        onSelectStop={handleSelectStop}
        exporting={exportPercent !== null}
        exportPercent={exportPercent ?? 0}
        onExport={handleExportClick}
        onCancelExport={handleCancelExport}
      />

      <PreviewStage
        timeline={timeline}
        timeSec={safeTime}
        onTimeChange={setTimeSec}
        playing={playing}
        onPlayingChange={setPlaying}
        activeStopIndex={activeStopIndex}
      />

      <div
        role="status"
        aria-live="polite"
        className={cn(
          "pointer-events-none fixed bottom-6 left-1/2 z-50 max-w-[min(440px,calc(100vw-40px))] -translate-x-1/2 rounded-full bg-ink px-4.5 py-2.5 text-center text-[12.5px] leading-snug font-semibold text-white shadow-[0_18px_40px_-14px_rgba(15,23,42,0.55)] transition-all duration-300",
          toast ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0",
        )}
      >
        {toast ?? ""}
      </div>
    </div>
  );
}
