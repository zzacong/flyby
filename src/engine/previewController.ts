import type { Dispatch, RefObject, SetStateAction } from "react";

import type { ThemeMode, TripTimeline } from "@/types";

import type { GlobeRenderer } from "./globeRenderer";
import { renderHudOverlay } from "./hudRenderer";
import { evaluateTimeline } from "./timeline";

export interface PreviewSize {
  width: number;
  height: number;
}

export interface PreviewView {
  ready: boolean;
  size: PreviewSize;
  safeTime: number;
  timeline: TripTimeline;
  displayTitle: string;
  theme: ThemeMode;
  showSafeZones: boolean;
}

export interface PreviewPlayback {
  playing: boolean;
  total: number;
  onTimeChange: Dispatch<SetStateAction<number>>;
  onScrubberFrame?: (timeSec: number, total: number) => void;
}

const TIME_EPSILON_SEC = 0.001;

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

export function pixelRatio(): number {
  return Math.min(Math.max(window.devicePixelRatio || 1, 1), 2);
}

export class PreviewController {
  private readonly globeRef: RefObject<GlobeRenderer | null>;
  private readonly hudCanvasRef: RefObject<HTMLCanvasElement | null>;
  private view: PreviewView | null = null;
  private lastDpr: number | null = null;
  private lastSize: PreviewSize | null = null;
  private lastReady = false;
  private renderErrorLogged = false;
  private suspended = false;
  private drawScheduled = false;
  private lastTheme: ThemeMode | null = null;

  private playbackPlaying = false;
  private playbackTotal = 0;
  private playbackOnTimeChange: Dispatch<SetStateAction<number>> | null = null;
  private playbackOnScrubberFrame: ((timeSec: number, total: number) => void) | null = null;
  private playbackRaf: number | null = null;
  private liveTimeSec = 0;
  private lastEmittedTimeSec: number | null = null;
  private pendingSyncTimes: number[] = [];
  private lastActiveStopIndex = -1;

  constructor(
    globeRef: RefObject<GlobeRenderer | null>,
    hudCanvasRef: RefObject<HTMLCanvasElement | null>,
  ) {
    this.globeRef = globeRef;
    this.hudCanvasRef = hudCanvasRef;
  }

  update(view: PreviewView, playback: PreviewPlayback): void {
    const previousView = this.view;
    this.view = view;

    const globe = this.globeRef.current;
    if (globe && view.theme !== this.lastTheme) {
      this.lastTheme = view.theme;
      void globe.setTheme(view.theme);
    }

    const nextScrubberFrame = playback.onScrubberFrame ?? null;
    const playbackChanged =
      this.playbackPlaying !== playback.playing ||
      this.playbackTotal !== playback.total ||
      this.playbackOnTimeChange !== playback.onTimeChange ||
      this.playbackOnScrubberFrame !== nextScrubberFrame;

    if (playbackChanged) {
      const wasActive = this.isPlaybackActive();
      const previousOnTimeChange = this.playbackOnTimeChange;
      const previousScrubberFrame = this.playbackOnScrubberFrame;
      const previousLiveTime = this.liveTimeSec;
      this.playbackPlaying = playback.playing;
      this.playbackTotal = playback.total;
      this.playbackOnTimeChange = playback.onTimeChange;
      this.playbackOnScrubberFrame = nextScrubberFrame;
      this.stopPlayback();

      if (wasActive && !playback.playing) {
        const finalTime =
          playback.total > 0 ? Math.min(Math.max(previousLiveTime, 0), playback.total) : 0;
        this.liveTimeSec = finalTime;
        this.lastEmittedTimeSec = finalTime;
        this.pendingSyncTimes.length = 0;
        this.lastActiveStopIndex = activeStopIndexAt(view.timeline, finalTime);
        const scrubber = nextScrubberFrame ?? previousScrubberFrame;
        scrubber?.(finalTime, playback.total);
        const notify = playback.onTimeChange ?? previousOnTimeChange;
        if (notify && Math.abs(view.safeTime - finalTime) > TIME_EPSILON_SEC) {
          this.recordPendingSync(finalTime);
          notify(finalTime);
        }
        this.draw(finalTime);
        return;
      }

      this.syncClockFromView(view);
      this.reconcilePlayback();
      this.scheduleDraw();
      return;
    }

    if (this.isPlaybackActive()) {
      if (this.consumePendingSync(view.safeTime)) {
        if (this.viewContentChanged(previousView, view)) this.scheduleDraw();
        return;
      }

      const lastEmitted = this.lastEmittedTimeSec;
      const userChangedTime =
        lastEmitted === null || Math.abs(view.safeTime - lastEmitted) > TIME_EPSILON_SEC;
      if (userChangedTime) {
        this.liveTimeSec = view.safeTime;
        this.lastEmittedTimeSec = view.safeTime;
        this.pendingSyncTimes.length = 0;
        this.lastActiveStopIndex = activeStopIndexAt(view.timeline, view.safeTime);
        this.scheduleDraw();
        return;
      }

      if (this.viewContentChanged(previousView, view)) this.scheduleDraw();
      return;
    }

    this.syncClockFromView(view);
    this.scheduleDraw();
  }

  private syncClockFromView(view: PreviewView): void {
    this.liveTimeSec = view.safeTime;
    this.lastEmittedTimeSec = view.safeTime;
    this.pendingSyncTimes.length = 0;
    this.lastActiveStopIndex = activeStopIndexAt(view.timeline, view.safeTime);
  }

  private recordPendingSync(timeSec: number): void {
    this.pendingSyncTimes.push(timeSec);
    if (this.pendingSyncTimes.length > 8) this.pendingSyncTimes.shift();
  }

  private consumePendingSync(safeTime: number): boolean {
    for (let index = 0; index < this.pendingSyncTimes.length; index += 1) {
      if (Math.abs(this.pendingSyncTimes[index] - safeTime) <= TIME_EPSILON_SEC) {
        this.pendingSyncTimes.splice(0, index + 1);
        return true;
      }
    }
    return false;
  }

  private viewContentChanged(previous: PreviewView | null, next: PreviewView): boolean {
    if (!previous) return true;
    return (
      previous.ready !== next.ready ||
      previous.size.width !== next.size.width ||
      previous.size.height !== next.size.height ||
      previous.timeline !== next.timeline ||
      previous.displayTitle !== next.displayTitle ||
      previous.theme !== next.theme ||
      previous.showSafeZones !== next.showSafeZones
    );
  }

  suspend(): void {
    this.suspended = true;
    this.stopPlayback();
  }

  resume(): void {
    this.suspended = false;
    this.reconcilePlayback();
    this.scheduleDraw();
  }

  private scheduleDraw(): void {
    if (this.suspended || this.drawScheduled) return;
    this.drawScheduled = true;
    queueMicrotask(() => {
      this.drawScheduled = false;
      this.draw();
    });
  }

  private draw(timeSec?: number): void {
    if (this.suspended) return;
    const view = this.view;
    if (!view) return;

    const { size } = view;
    const dpr = pixelRatio();
    const globe = this.globeRef.current;
    const hudCanvas = this.hudCanvasRef.current;

    const sizeChanged =
      this.lastSize === null ||
      this.lastSize.width !== size.width ||
      this.lastSize.height !== size.height;
    const readyChanged = this.lastReady !== view.ready;

    // Mirror the old size/ready sync effect so both canvases stay in step.
    if (sizeChanged || readyChanged) {
      if (globe) {
        globe.resize(size.width, size.height, dpr);
        this.lastDpr = dpr;
      }
      if (hudCanvas) {
        const nextWidth = Math.max(1, Math.round(size.width * dpr));
        const nextHeight = Math.max(1, Math.round(size.height * dpr));
        if (hudCanvas.width !== nextWidth) hudCanvas.width = nextWidth;
        if (hudCanvas.height !== nextHeight) hudCanvas.height = nextHeight;
      }
      this.lastSize = size;
      this.lastReady = view.ready;
    }

    if (!view.ready) return;
    if (!globe || !hudCanvas) return;

    const ctx = hudCanvas.getContext("2d");
    if (!ctx) return;

    if (this.lastDpr !== dpr) {
      globe.resize(size.width, size.height, dpr);
      this.lastDpr = dpr;
    }
    const nextWidth = Math.max(1, Math.round(size.width * dpr));
    const nextHeight = Math.max(1, Math.round(size.height * dpr));
    if (hudCanvas.width !== nextWidth) hudCanvas.width = nextWidth;
    if (hudCanvas.height !== nextHeight) hudCanvas.height = nextHeight;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, hudCanvas.width, hudCanvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (view.timeline.stops.length === 0) return;

    const renderTimeSec = timeSec ?? (this.isPlaybackActive() ? this.liveTimeSec : view.safeTime);
    const frame = evaluateTimeline(view.timeline, renderTimeSec);

    try {
      globe.render({ stops: view.timeline.stops, frame, theme: view.theme });
      this.renderErrorLogged = false;
    } catch (error) {
      if (!this.renderErrorLogged) {
        this.renderErrorLogged = true;
        console.error("Flyby preview: globe render failed.", error);
      }
    }

    renderHudOverlay(ctx, size.width, size.height, {
      title: view.displayTitle,
      stops: view.timeline.stops,
      frame,
      theme: view.theme,
      projectToScreen: (lat, lng, altitude) => globe.projectToScreen(lat, lng, altitude),
      showSafeZones: view.showSafeZones,
    });
  }

  private isPlaybackActive(): boolean {
    return (
      !this.suspended &&
      this.playbackPlaying &&
      this.playbackTotal > 0 &&
      this.playbackOnTimeChange !== null
    );
  }

  private reconcilePlayback(): void {
    if (!this.isPlaybackActive()) {
      this.stopPlayback();
      return;
    }
    if (this.playbackRaf !== null) return;

    let last = performance.now();
    const tick = (now: number) => {
      this.playbackRaf = null;
      if (!this.isPlaybackActive()) return;

      const view = this.view;
      const total = this.playbackTotal;
      const onTimeChange = this.playbackOnTimeChange;
      if (!view || !onTimeChange) return;

      const delta = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      const advanced = (this.liveTimeSec >= total ? 0 : this.liveTimeSec) + delta;
      const wrapped = advanced >= total;
      const next = wrapped ? 0 : advanced;
      this.liveTimeSec = next;

      this.playbackOnScrubberFrame?.(next, total);
      this.draw(next);

      const activeStopIndex = activeStopIndexAt(view.timeline, next);
      const stopChanged = activeStopIndex !== this.lastActiveStopIndex;
      const wholeSecondChanged = Math.floor(next) !== Math.floor(this.lastEmittedTimeSec ?? -1);
      if (stopChanged || wholeSecondChanged || wrapped) {
        this.lastActiveStopIndex = activeStopIndex;
        this.lastEmittedTimeSec = next;
        this.recordPendingSync(next);
        onTimeChange(next);
      }

      if (!this.isPlaybackActive()) return;
      this.playbackRaf = requestAnimationFrame(tick);
    };

    this.playbackRaf = requestAnimationFrame(tick);
  }

  private stopPlayback(): void {
    if (this.playbackRaf !== null) {
      cancelAnimationFrame(this.playbackRaf);
      this.playbackRaf = null;
    }
  }
}
