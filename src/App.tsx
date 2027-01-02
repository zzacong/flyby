import { useCallback, useMemo, useRef, useState } from "react";

import { ExportResultSheet, type ExportedVideo } from "@/components/ExportResultSheet";
import { InAppBrowserBanner, InAppBrowserDialog } from "@/components/InAppBrowserNotice";
import type { PreviewControl, StudioModel } from "@/components/studio";
import { TripStudio } from "@/components/TripStudio";
import { TripTransferDialog } from "@/components/TripTransferDialog";
import { buildTimeline } from "@/engine/timeline";
import { downloadBlob, exportTripToMp4, type ExportProgress } from "@/engine/videoExporter";
import {
  browserLabelForPlatform,
  canShareVideoFile,
  copyTextToClipboard,
  detectDeviceInfo,
  shareVideoFile,
  type DeviceInfo,
} from "@/lib/exportDelivery";
import { useTripStore } from "@/store/useTripStore";
import { buildRoutePlan } from "@/trip/route";
import { parseTripInput } from "@/trip/spec";

import { EXPORT_RESOLUTIONS, type TripTimeline } from "./types";

const TRIP_URL_PARAMS = ["trip", "stops", "title", "theme", "speed"] as const;

interface TransferDraft {
  input: string;
  issues: readonly string[];
}

function clearTripUrlParams(url: URL): boolean {
  let changed = false;
  for (const key of TRIP_URL_PARAMS) {
    if (!url.searchParams.has(key)) continue;
    url.searchParams.delete(key);
    changed = true;
  }
  return changed;
}

function revealBootContent() {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      document.documentElement.classList.remove("trip-link-booting");
    });
  });
}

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
  const stops = useTripStore((state) => state.stops);
  const home = useTripStore((state) => state.home);
  const pace = useTripStore((state) => state.pace);
  const speedScale = useTripStore((state) => state.speedScale);

  const routePlan = useMemo(() => buildRoutePlan(stops, home), [stops, home]);
  const routePlanRef = useRef(routePlan);
  const timelineRef = useRef<TripTimeline | null>(null);
  const timeline = useMemo(
    () => buildTimeline(routePlan.stops, pace, speedScale),
    [routePlan.stops, pace, speedScale],
  );
  // Latest-ref pattern keeps handlers stable; effect hooks are disallowed by lint.
  // oxlint-disable-next-line react/refs
  routePlanRef.current = routePlan;
  // oxlint-disable-next-line react/refs
  timelineRef.current = timeline;
  const total = timeline.totalDurationSec;

  const [timeSec, setTimeSec] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [previewEnabled, setPreviewEnabled] = useState(false);
  const [exportPercent, setExportPercent] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [device, setDevice] = useState<DeviceInfo>({ platform: null, inAppBrowser: null });
  const [exportedVideo, setExportedVideo] = useState<ExportedVideo | null>(null);
  const [inAppDialogOpen, setInAppDialogOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferDraft, setTransferDraft] = useState<TransferDraft>({ input: "", issues: [] });

  const previewControlRef = useRef<PreviewControl | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const exportedUrlRef = useRef<string | null>(null);
  const initialTripHandledRef = useRef(false);

  // An empty itinerary has nothing to play; reset during render instead of in an effect.
  if (total <= 0) {
    if (playing) setPlaying(false);
    if (timeSec !== 0) setTimeSec(0);
  }

  const safeTime = total > 0 ? Math.min(Math.max(timeSec, 0), total) : 0;
  const activeStopIndex = useMemo(() => {
    const playbackStopIndex = activeStopIndexAt(timeline, safeTime);
    return routePlan.destinationIndexByStopIndex[playbackStopIndex] ?? -1;
  }, [routePlan, timeline, safeTime]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, 3600);
  }, []);

  const dismissExportedVideo = useCallback(() => {
    if (exportedUrlRef.current) {
      URL.revokeObjectURL(exportedUrlRef.current);
      exportedUrlRef.current = null;
    }
    setExportedVideo(null);
    previewControlRef.current?.restore();
  }, []);

  const handleRootRef = useCallback(
    (element: HTMLDivElement | null) => {
      if (!element) return;
      const info = detectDeviceInfo();
      setDevice((current) =>
        current.platform === info.platform && current.inAppBrowser?.name === info.inAppBrowser?.name
          ? current
          : info,
      );
      let cancelled = false;

      void (async () => {
        try {
          if (!useTripStore.persist.hasHydrated()) {
            await useTripStore.persist.rehydrate();
          }
        } catch {
          // A broken localStorage draft must not stop a shared link from loading.
        }
        if (cancelled) return;

        if (!initialTripHandledRef.current) {
          const url = new URL(window.location.href);
          const hasTripLink = url.searchParams.has("trip") || url.searchParams.has("stops");
          if (hasTripLink) {
            initialTripHandledRef.current = true;
            const result = parseTripInput(url.toString());
            if (!result.ok) {
              setTransferDraft({ input: url.toString(), issues: result.errors });
              setTransferOpen(true);
            } else {
              useTripStore.getState().applyTrip(result.trip);
              if (clearTripUrlParams(url)) {
                window.history.replaceState(null, "", url.toString());
              }
              const tripTitle = result.trip.title || "Untitled trip";
              const warning = result.warnings[0];
              const warningText =
                result.warnings.length > 0 && warning
                  ? ` (${result.warnings.length} adjustment${result.warnings.length === 1 ? "" : "s"}: ${warning})`
                  : "";
              showToast(`Loaded shared trip “${tripTitle}”.${warningText}`);
            }
          }
        }
        if (cancelled) return;
        setPreviewEnabled(true);
        revealBootContent();
      })();

      return () => {
        cancelled = true;
        abortRef.current?.abort();
        if (toastTimerRef.current !== null) {
          window.clearTimeout(toastTimerRef.current);
          toastTimerRef.current = null;
        }
        if (exportedUrlRef.current) {
          URL.revokeObjectURL(exportedUrlRef.current);
          exportedUrlRef.current = null;
        }
      };
    },
    [showToast],
  );

  const handleOpenTransfer = useCallback(() => {
    setTransferDraft({ input: "", issues: [] });
    setTransferOpen(true);
  }, []);

  const handleCloseTransfer = useCallback(() => {
    setTransferOpen(false);
  }, []);

  const handleTripImported = useCallback(
    (message: string) => {
      const url = new URL(window.location.href);
      if (clearTripUrlParams(url)) {
        window.history.replaceState(null, "", url.toString());
      }
      setPlaying(false);
      setTimeSec(0);
      setTransferOpen(false);
      showToast(message);
    },
    [showToast],
  );

  const handleSelectStop = useCallback((destinationIndex: number) => {
    const playbackIndex = routePlanRef.current.stopIndexByDestinationIndex[destinationIndex];
    if (playbackIndex === undefined) return;
    const start = timelineRef.current?.stopStartTimes[playbackIndex];
    if (start === undefined) return;
    setPlaying(false);
    setTimeSec(start);
  }, []);

  const handleExport = useCallback(async () => {
    if (device.inAppBrowser) {
      setInAppDialogOpen(true);
      return;
    }
    const {
      title,
      stops: latestStops,
      home: latestHome,
      theme,
      pace: latestPace,
      speedScale: latestSpeedScale,
      exportFps,
    } = useTripStore.getState();
    if (abortRef.current || latestStops.length === 0) return;

    const controller = new AbortController();
    abortRef.current = controller;
    setPlaying(false);
    setExportPercent(0);

    const handleProgress = (info: ExportProgress) => {
      if (controller.signal.aborted) return;
      setExportPercent(Math.min(100, Math.max(0, Math.round(info.progress * 100))));
    };

    let deferPreviewRestore = false;
    try {
      // Free the preview's WebGL context and Earth texture before allocating the
      // export renderer; keeping both alive exhausts iOS Safari's memory budget.
      previewControlRef.current?.release();
      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        requestAnimationFrame(() => requestAnimationFrame(finish));
        window.setTimeout(finish, 200);
      });
      const { width, height } = EXPORT_RESOLUTIONS["1080p"];
      const result = await exportTripToMp4({
        title: title.trim() || "Untitled trip",
        stops: latestStops,
        home: latestHome,
        theme,
        pace: latestPace,
        speedScale: latestSpeedScale,
        width,
        height,
        fps: exportFps,
        onProgress: handleProgress,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (device.platform) {
        // Keep the preview GPU-memory-free while the mobile result sheet is open;
        // sharing or saving can briefly hold both the video blob and a loaded globe.
        deferPreviewRestore = true;
        const url = URL.createObjectURL(result.blob);
        if (exportedUrlRef.current) URL.revokeObjectURL(exportedUrlRef.current);
        exportedUrlRef.current = url;
        const mimeType = (result.mimeType || result.blob.type || "video/mp4").split(";")[0];
        const file = new File([result.blob], result.filename, {
          type: mimeType || "video/mp4",
        });
        setExportedVideo({
          blob: result.blob,
          file,
          filename: result.filename,
          url,
          shareSupported: canShareVideoFile(file),
        });
        return;
      }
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
      if (!deferPreviewRestore) previewControlRef.current?.restore();
      setExportPercent(null);
    }
  }, [device.inAppBrowser, device.platform, showToast]);

  const handleExportClick = useCallback(() => {
    void handleExport();
  }, [handleExport]);

  const handleCancelExport = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const handleShareExport = useCallback(async () => {
    if (!exportedVideo) return;
    try {
      const outcome = await shareVideoFile(exportedVideo.file, exportedVideo.filename);
      if (outcome === "shared") {
        dismissExportedVideo();
        showToast("Reel saved.");
      } else if (outcome === "unsupported") {
        showToast("This browser can't open the share sheet. Use Download instead.");
      }
    } catch (error) {
      console.error("Flyby: could not open the share sheet for the exported reel.", error);
      showToast("Couldn't open the share sheet. Try Download instead.");
    }
  }, [dismissExportedVideo, exportedVideo, showToast]);

  const handleDownloadExport = useCallback(() => {
    if (!exportedVideo) return;
    downloadBlob(exportedVideo.blob, exportedVideo.filename);
    dismissExportedVideo();
    const destination =
      device.platform === "ios"
        ? "Files"
        : device.platform === "android"
          ? "Downloads"
          : "your downloads folder";
    showToast(`Downloaded your reel to ${destination}.`);
  }, [device.platform, dismissExportedVideo, exportedVideo, showToast]);

  const handleCopyLink = useCallback(async () => {
    const copied = await copyTextToClipboard(window.location.href);
    if (!copied) {
      showToast("Couldn't copy the link. Copy it from the address bar.");
      return;
    }
    const browserLabel = device.inAppBrowser
      ? browserLabelForPlatform(device.inAppBrowser.platform)
      : "your browser";
    showToast(`Link copied. Paste it into ${browserLabel}.`);
  }, [device.inAppBrowser, showToast]);

  const studio: StudioModel = {
    timeline,
    timeSec: safeTime,
    setTimeSec,
    playing,
    setPlaying,
    activeStopIndex,
    exporting: exportPercent !== null,
    exportPercent: exportPercent ?? 0,
    previewEnabled,
    onExport: handleExportClick,
    onCancelExport: handleCancelExport,
    previewControlRef,
    onSelectStop: handleSelectStop,
    onOpenTransfer: handleOpenTransfer,
  };

  return (
    <div ref={handleRootRef} className="min-h-dvh">
      {device.inAppBrowser && (
        <InAppBrowserBanner browser={device.inAppBrowser} onCopyLink={handleCopyLink} />
      )}
      <TripStudio model={studio} />
      {exportedVideo && device.platform && (
        <ExportResultSheet
          video={exportedVideo}
          platform={device.platform}
          onShare={handleShareExport}
          onDownload={handleDownloadExport}
          onClose={dismissExportedVideo}
        />
      )}
      {transferOpen && (
        <TripTransferDialog
          initialInput={transferDraft.input}
          initialIssues={transferDraft.issues}
          onClose={handleCloseTransfer}
          onImported={handleTripImported}
        />
      )}
      {inAppDialogOpen && device.inAppBrowser && (
        <InAppBrowserDialog
          browser={device.inAppBrowser}
          onCopyLink={handleCopyLink}
          onClose={() => setInAppDialogOpen(false)}
        />
      )}
      <div
        role="status"
        aria-live="polite"
        className={`pointer-events-none fixed bottom-6 left-1/2 z-120 max-w-[min(440px,calc(100vw-40px))] -translate-x-1/2 rounded-full bg-ink px-4.5 py-2.5 text-center text-[12.5px] leading-snug font-semibold text-white shadow-toast transition-all duration-300 ${
          toast ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"
        }`}
      >
        {toast ?? ""}
      </div>
    </div>
  );
}
