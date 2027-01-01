import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { MapPin, Scan, Sparkles } from "lucide-react";
import { GlobeRenderer } from "../engine/globeRenderer";
import { renderHudOverlay } from "../engine/hudRenderer";
import { evaluateTimeline } from "../engine/timeline";
import { useTripStore } from "../store/useTripStore";
import type { TripTimeline } from "../types";

interface PreviewStageProps {
  timeline: TripTimeline;
  timeSec: number;
  onTimeChange: Dispatch<SetStateAction<number>>;
  playing: boolean;
  onPlayingChange: Dispatch<SetStateAction<boolean>>;
  activeStopIndex: number;
}

interface FrameSize {
  width: number;
  height: number;
}

const FALLBACK_SIZE: FrameSize = { width: 360, height: 640 };

function pixelRatio(): number {
  return Math.min(Math.max(window.devicePixelRatio || 1, 1), 2);
}

function formatTime(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const minutes = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${minutes}:${secs.toString().padStart(2, "0")}`;
}

function PreviewStageComponent({
  timeline,
  timeSec,
  onTimeChange,
  playing,
  onPlayingChange,
  activeStopIndex,
}: PreviewStageProps) {
  const title = useTripStore((state) => state.title);
  const stops = useTripStore((state) => state.stops);
  const theme = useTripStore((state) => state.theme);
  const showSafeZones = useTripStore((state) => state.showSafeZones);
  const setShowSafeZones = useTripStore((state) => state.setShowSafeZones);
  const loadSample = useTripStore((state) => state.loadSample);

  const frameRef = useRef<HTMLDivElement>(null);
  const globeHostRef = useRef<HTMLDivElement>(null);
  const hudCanvasRef = useRef<HTMLCanvasElement>(null);
  const globeRef = useRef<GlobeRenderer | null>(null);
  const sizeRef = useRef<FrameSize>(FALLBACK_SIZE);
  const lastDprRef = useRef<number | null>(null);
  const renderErrorLoggedRef = useRef(false);
  const [size, setSize] = useState<FrameSize>(FALLBACK_SIZE);
  const [ready, setReady] = useState(false);

  const total = timeline.totalDurationSec;
  const safeTime = total > 0 ? Math.min(Math.max(timeSec, 0), total) : 0;
  const progressPct = total > 0 ? (safeTime / total) * 100 : 0;
  const hasStops = stops.length > 0;
  const themeLabel = theme === "daylight" ? "Daylight" : "Night";
  const displayTitle = title.trim() || "Untitled trip";

  const activeStop = activeStopIndex >= 0 ? stops[activeStopIndex] : undefined;
  const canvasLabel = activeStop
    ? `3D globe preview. ${themeLabel} look. Stop ${activeStopIndex + 1} of ${stops.length}: ${activeStop.name}.`
    : "Empty 9:16 globe preview";

  const stopCrumbs = useMemo(
    () =>
      timeline.stops.map((stop) => ({
        id: stop.id,
        name: stop.name,
        country: stop.country,
      })),
    [timeline],
  );

  // Measure the laid-out frame so the WebGL and HUD canvases follow its exact size.
  useEffect(() => {
    const element = frameRef.current;
    if (!element) return;

    const measure = () => {
      const rect = element.getBoundingClientRect();
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      const next = { width, height };
      if (sizeRef.current.width === width && sizeRef.current.height === height) return;
      sizeRef.current = next;
      setSize(next);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Own the WebGL canvas imperatively so StrictMode remounts always get a fresh context.
  useEffect(() => {
    const host = globeHostRef.current;
    if (!host) return;

    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    canvas.className = "block h-full w-full";
    host.replaceChildren(canvas);

    let renderer: GlobeRenderer;
    try {
      const initial = sizeRef.current;
      renderer = new GlobeRenderer({
        canvas,
        width: initial.width,
        height: initial.height,
        pixelRatio: pixelRatio(),
      });
    } catch (error) {
      console.error("Flyby preview: could not create the WebGL globe.", error);
      return;
    }
    globeRef.current = renderer;

    let cancelled = false;
    renderer
      .whenReady()
      .then(() => {
        if (!cancelled) setReady(true);
      })
      .catch((error: unknown) => {
        console.error("Flyby preview: globe renderer failed to initialise.", error);
      });

    return () => {
      cancelled = true;
      if (globeRef.current === renderer) globeRef.current = null;
      renderer.dispose();
      canvas.remove();
    };
  }, []);

  // Keep both canvases in step with the frame's CSS size.
  useEffect(() => {
    const dpr = pixelRatio();

    const globe = globeRef.current;
    if (globe) {
      globe.resize(size.width, size.height, dpr);
      lastDprRef.current = dpr;
    }

    const hudCanvas = hudCanvasRef.current;
    if (hudCanvas) {
      const nextWidth = Math.max(1, Math.round(size.width * dpr));
      const nextHeight = Math.max(1, Math.round(size.height * dpr));
      if (hudCanvas.width !== nextWidth) hudCanvas.width = nextWidth;
      if (hudCanvas.height !== nextHeight) hudCanvas.height = nextHeight;
    }
  }, [size, ready]);

  // Draw the current frame. HUD safe zones are preview-only; export never receives them.
  useEffect(() => {
    if (!ready) return;
    const globe = globeRef.current;
    const hudCanvas = hudCanvasRef.current;
    if (!globe || !hudCanvas) return;

    const ctx = hudCanvas.getContext("2d");
    if (!ctx) return;

    const dpr = pixelRatio();
    if (lastDprRef.current !== dpr) {
      globe.resize(size.width, size.height, dpr);
      lastDprRef.current = dpr;
    }
    const nextWidth = Math.max(1, Math.round(size.width * dpr));
    const nextHeight = Math.max(1, Math.round(size.height * dpr));
    if (hudCanvas.width !== nextWidth) hudCanvas.width = nextWidth;
    if (hudCanvas.height !== nextHeight) hudCanvas.height = nextHeight;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, hudCanvas.width, hudCanvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (timeline.stops.length === 0) return;

    const frame = evaluateTimeline(timeline, safeTime);

    try {
      globe.render({ stops: timeline.stops, frame, theme });
      renderErrorLoggedRef.current = false;
    } catch (error) {
      if (!renderErrorLoggedRef.current) {
        renderErrorLoggedRef.current = true;
        console.error("Flyby preview: globe render failed.", error);
      }
    }

    renderHudOverlay(ctx, size.width, size.height, {
      title: displayTitle,
      stops: timeline.stops,
      frame,
      theme,
      projectToScreen: (lat, lng, altitude) => globe.projectToScreen(lat, lng, altitude),
      showSafeZones,
    });
  }, [ready, size, safeTime, timeline, displayTitle, theme, showSafeZones]);

  // Smooth playback loop; wraps back to the start once the reel ends.
  useEffect(() => {
    if (!playing || total <= 0) return;

    let rafId = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const delta = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      onTimeChange((previous) => {
        const next = (previous >= total ? 0 : previous) + delta;
        return next >= total ? 0 : next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, total, onTimeChange]);

  const handleTogglePlay = () => {
    if (total <= 0) return;
    if (playing) {
      onPlayingChange(false);
      return;
    }
    if (safeTime >= total - 0.02) onTimeChange(0);
    onPlayingChange(true);
  };

  const jumpToStop = (index: number) => {
    const start = timeline.stopStartTimes[index];
    if (start === undefined) return;
    onTimeChange(start);
    onPlayingChange(false);
  };

  const handleScrub = (value: number) => {
    onTimeChange(value);
  };

  return (
    <aside
      aria-label="Live 9:16 preview"
      className="relative flex flex-col overflow-hidden border-t border-slate-900/6 bg-[radial-gradient(120%_88%_at_50%_0%,#F6F8FB_0%,#EEF2F7_46%,#E5EAF2_100%)] lg:sticky lg:top-0 lg:h-dvh lg:border-t-0 lg:border-l"
    >
      <div aria-hidden className="stage-dots pointer-events-none absolute inset-0" />

      <div className="pointer-events-none absolute top-6 right-5 left-5 z-[2] flex items-center justify-between gap-4 text-[10.5px] font-bold tracking-[0.14em] text-[#5C6E86] uppercase select-none lg:top-7 lg:right-[34px] lg:left-[34px]">
        <span className="inline-flex items-center gap-2 whitespace-nowrap">
          <span aria-hidden className="live-dot size-1.5 rounded-full bg-cobalt" />
          Live preview
        </span>
        <span className="whitespace-nowrap">9:16 · 1080×1920</span>
      </div>

      <div className="relative z-[1] flex w-full flex-1 flex-col items-center justify-center gap-[18px] px-5 pt-[70px] pb-20 lg:px-6 lg:pt-0 lg:pb-0">
        <div
          ref={frameRef}
          data-theme={theme}
          className="isolate relative aspect-[9/16] w-[min(max(calc((100dvh_-_190px)*0.5625),200px),82%,400px)] overflow-hidden rounded-[28px] bg-[#0F172A] shadow-[0_0_0_1px_rgba(15,23,42,0.07),0_2px_4px_rgba(15,23,42,0.05),0_18px_32px_-12px_rgba(15,23,42,0.18),0_52px_92px_-30px_rgba(15,23,42,0.4)] [transform:translateZ(0)] max-lg:w-[min(86vw,340px)]"
        >
          <div
            ref={globeHostRef}
            role="img"
            aria-label={canvasLabel}
            className="absolute inset-0"
          />
          <canvas
            ref={hudCanvasRef}
            aria-hidden
            className="pointer-events-none absolute inset-0 z-[2] block h-full w-full"
          />

          {!hasStops && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-[linear-gradient(180deg,#0B1426_0%,#111C33_55%,#0B1426_100%)] px-7 text-center text-white">
              <span
                aria-hidden
                className="grid size-12 place-items-center rounded-full bg-white/10 text-blue-200 ring-1 ring-white/15"
              >
                <MapPin className="size-[22px]" strokeWidth={1.8} />
              </span>
              <div>
                <p className="font-serif text-[26px] leading-tight font-medium tracking-[-0.02em] italic">
                  A blank atlas
                </p>
                <p className="mt-2 text-[13px] leading-relaxed text-slate-300">
                  Add a destination on the left, or load the sample trip to watch it fly.
                </p>
              </div>
              <button
                type="button"
                onClick={loadSample}
                className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-5 text-[13px] font-semibold text-ink transition-colors hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <Sparkles className="size-[15px]" aria-hidden />
                Load sample trip
              </button>
            </div>
          )}
        </div>

        <div
          role="group"
          aria-label="Reel playback controls"
          className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-white py-1.5 pr-2 pl-1.5 shadow-[0_0_0_1px_rgba(15,23,42,0.055),0_2px_4px_rgba(15,23,42,0.05),0_18px_36px_-14px_rgba(15,23,42,0.28)]"
        >
          <button
            type="button"
            onClick={handleTogglePlay}
            disabled={total <= 0}
            aria-label={playing ? "Pause reel preview" : "Play reel preview"}
            aria-pressed={playing}
            className={`grid size-[38px] shrink-0 place-items-center rounded-full text-white transition-all active:scale-95 disabled:cursor-default disabled:bg-[#CBD5E1] disabled:active:scale-100 ${
              playing ? "bg-cobalt hover:bg-cobalt-dark" : "bg-ink hover:bg-cobalt"
            }`}
          >
            {playing ? (
              <svg
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden
                className="block size-[17px]"
              >
                <rect x="6.5" y="5" width="3.8" height="14" rx="1.2" />
                <rect x="13.7" y="5" width="3.8" height="14" rx="1.2" />
              </svg>
            ) : (
              <svg
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden
                className="block size-[17px] translate-x-[1px]"
              >
                <path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l11-6.8a.8.8 0 0 0 0-1.4l-11-6.8A.8.8 0 0 0 8 5.2Z" />
              </svg>
            )}
          </button>

          <div className="flex min-w-0 flex-1 basis-[136px] flex-col justify-center gap-0.5 px-1">
            <div className="relative flex h-4 items-center rounded-full has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-cobalt/60 has-[:focus-visible]:ring-offset-2">
              <div
                aria-hidden
                className="pointer-events-none relative h-[3px] w-full rounded-full bg-[#E2E8F0]"
              >
                <div
                  className="absolute inset-y-0 left-0 rounded-full bg-ink"
                  style={{ width: `${progressPct}%` }}
                />
                <span
                  className="absolute top-1/2 size-[11px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-ink shadow-[0_1px_4px_rgba(15,23,42,0.35)]"
                  style={{ left: `${progressPct}%` }}
                />
              </div>
              <input
                type="range"
                min={0}
                max={total > 0 ? total : 1}
                step={0.01}
                value={safeTime}
                disabled={total <= 0}
                onChange={(event) => handleScrub(Number(event.target.value))}
                aria-label="Scrub reel timeline"
                aria-valuetext={`${formatTime(safeTime)} of ${formatTime(total)}`}
                className="absolute inset-0 z-10 h-full w-full cursor-pointer appearance-none bg-transparent opacity-0 disabled:cursor-default"
              />
            </div>

            <div
              role="group"
              aria-label="Jump to stop"
              className="no-scrollbar flex max-w-full items-center gap-0.5 overflow-x-auto"
            >
              {stopCrumbs.map((stop, index) => {
                const isCurrent = index === activeStopIndex;
                return (
                  <button
                    key={stop.id}
                    type="button"
                    title={`${index + 1}. ${stop.name}${stop.country ? `, ${stop.country}` : ""}`}
                    aria-label={`Jump to stop ${index + 1}: ${stop.name}`}
                    aria-current={isCurrent ? "true" : undefined}
                    onClick={() => jumpToStop(index)}
                    className="group/dot grid h-[18px] w-4 shrink-0 place-items-center rounded-[5px]"
                  >
                    <span
                      className={`block h-[7px] rounded-full transition-all duration-200 ${
                        isCurrent
                          ? "w-[18px] bg-cobalt"
                          : "w-[7px] bg-[#8494A8] group-hover/dot:bg-muted"
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          <span className="shrink-0 text-[11px] font-semibold whitespace-nowrap text-muted tabular-nums">
            <span className="text-ink">{formatTime(safeTime)}</span> / {formatTime(total)}
          </span>

          <span aria-hidden className="mx-0.5 h-5 w-px shrink-0 bg-[#E2E8F0]" />

          <button
            type="button"
            aria-pressed={showSafeZones}
            title="Preview Instagram Reels safe zones (never baked into export)"
            onClick={() => setShowSafeZones(!showSafeZones)}
            className={`inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-full pr-3 pl-2.5 text-xs font-semibold whitespace-nowrap transition-colors ${
              showSafeZones
                ? "bg-[#EAF1FF] text-cobalt-dark"
                : "text-muted hover:bg-[#F1F5F9] hover:text-ink"
            }`}
          >
            <Scan className="block size-[14px]" strokeWidth={2} aria-hidden />
            Safe zone
          </button>
        </div>
      </div>
    </aside>
  );
}

export const PreviewStage = memo(PreviewStageComponent);
