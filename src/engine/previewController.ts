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

  private playbackPlaying = false;
  private playbackTotal = 0;
  private playbackOnTimeChange: Dispatch<SetStateAction<number>> | null = null;
  private playbackRaf: number | null = null;

  constructor(
    globeRef: RefObject<GlobeRenderer | null>,
    hudCanvasRef: RefObject<HTMLCanvasElement | null>,
  ) {
    this.globeRef = globeRef;
    this.hudCanvasRef = hudCanvasRef;
  }

  update(view: PreviewView, playback: PreviewPlayback): void {
    this.view = view;

    const playbackChanged =
      this.playbackPlaying !== playback.playing ||
      this.playbackTotal !== playback.total ||
      this.playbackOnTimeChange !== playback.onTimeChange;

    if (playbackChanged) {
      this.playbackPlaying = playback.playing;
      this.playbackTotal = playback.total;
      this.playbackOnTimeChange = playback.onTimeChange;
      this.stopPlayback();
      this.reconcilePlayback();
    }

    this.scheduleDraw();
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

  private draw(): void {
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

    const frame = evaluateTimeline(view.timeline, view.safeTime);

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

      const total = this.playbackTotal;
      const onTimeChange = this.playbackOnTimeChange;
      if (!onTimeChange) return;

      const delta = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      onTimeChange((previous) => {
        const next = (previous >= total ? 0 : previous) + delta;
        return next >= total ? 0 : next;
      });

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
