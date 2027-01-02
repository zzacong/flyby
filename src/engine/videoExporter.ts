import { ArrayBufferTarget, Muxer } from "mp4-muxer";

import { buildRoutePlan } from "@/trip/route";
import type { PaceMode, ThemeMode, TripStop, TripTimeline } from "@/types";

import { GlobeRenderer } from "./globeRenderer";
import { renderHudOverlay } from "./hudRenderer";
import { buildTimeline, evaluateTimeline } from "./timeline";

export interface ExportProgress {
  stage: "preparing" | "rendering" | "finalizing";
  frame: number;
  totalFrames: number;
  /** 0..1 */
  progress: number;
}

export interface ExportOptions {
  title: string;
  stops: TripStop[];
  home?: TripStop | null;
  theme: ThemeMode;
  pace: PaceMode;
  /** Default 1. */
  speedScale?: number;
  /** Default 1080. */
  width?: number;
  /** Default 1920. */
  height?: number;
  /** Default 30. */
  fps?: number;
  onProgress?: (info: ExportProgress) => void;
  signal?: AbortSignal;
}

export interface ExportResult {
  blob: Blob;
  filename: string;
  mimeType: string;
  durationSec: number;
}

const H264_CODEC_CANDIDATES_1080P_30 = [
  "avc1.640028",
  "avc1.64002a",
  "avc1.4d002a",
  "avc1.420028",
  "avc1.42001f",
] as const;
const H264_CODEC_CANDIDATES_1080P_60 = [
  "avc1.64002a",
  "avc1.4d002a",
  "avc1.640032",
  "avc1.640033",
  "avc1.640028",
  "avc1.42002a",
] as const;
const H264_CODEC_CANDIDATES_1440P_30 = [
  "avc1.640033",
  "avc1.640034",
  "avc1.4d0033",
  "avc1.420033",
] as const;
const H264_CODEC_CANDIDATES_1440P_60 = [
  "avc1.640034",
  "avc1.640033",
  "avc1.4d0034",
  "avc1.4d0033",
  "avc1.420033",
] as const;
const MAX_ENCODE_QUEUE = 8;

function isHighRes(width: number, height: number): boolean {
  return height > 1920 || width > 1080;
}

function h264CodecCandidates(width: number, height: number, fps: number): readonly string[] {
  if (isHighRes(width, height)) {
    return fps >= 60 ? H264_CODEC_CANDIDATES_1440P_60 : H264_CODEC_CANDIDATES_1440P_30;
  }
  return fps >= 60 ? H264_CODEC_CANDIDATES_1080P_60 : H264_CODEC_CANDIDATES_1080P_30;
}

export function computeVideoBitrate(width: number, height: number, fps: number): number {
  if (isHighRes(width, height)) {
    return fps >= 60 ? 20_000_000 : 14_000_000;
  }
  return fps >= 60 ? 12_000_000 : 8_000_000;
}

interface RecorderFormat {
  mimeType: string;
  extension: "mp4" | "webm";
}

const RECORDER_FORMATS: readonly RecorderFormat[] = [
  { mimeType: "video/mp4", extension: "mp4" },
  { mimeType: "video/mp4;codecs=avc1.640028", extension: "mp4" },
  { mimeType: "video/mp4;codecs=avc1", extension: "mp4" },
  { mimeType: "video/webm;codecs=vp9", extension: "webm" },
  { mimeType: "video/webm;codecs=vp8", extension: "webm" },
  { mimeType: "video/webm", extension: "webm" },
];

type Stage = ExportProgress["stage"];
type EmitProgress = (stage: Stage, frame: number, progress: number) => void;

interface EncoderRunArgs {
  codec: string;
  width: number;
  height: number;
  fps: number;
  bitrate: number;
  totalFrames: number;
  baseFilename: string;
  durationSec: number;
  composite: HTMLCanvasElement;
  drawFrame: (frameIndex: number) => void;
  emitProgress: EmitProgress;
  signal?: AbortSignal;
}

interface RecorderRunArgs {
  fps: number;
  bitrate: number;
  totalFrames: number;
  baseFilename: string;
  durationSec: number;
  composite: HTMLCanvasElement;
  drawFrame: (frameIndex: number) => void;
  emitProgress: EmitProgress;
  signal?: AbortSignal;
}

export function isWebCodecsSupported(): boolean {
  return (
    typeof VideoEncoder !== "undefined" &&
    typeof VideoFrame !== "undefined" &&
    typeof EncodedVideoChunk !== "undefined" &&
    typeof VideoEncoder.isConfigSupported === "function"
  );
}

function createAbortError(): DOMException {
  return new DOMException("Export cancelled", "AbortError");
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw createAbortError();
}

function isAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === "AbortError") return true;
  return error instanceof Error && error.name === "AbortError";
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function yieldToMain(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function slugifyTitle(title: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
  return slug.length > 0 ? slug : "trip";
}

async function pickH264Codec(width: number, height: number, fps: number): Promise<string | null> {
  if (!isWebCodecsSupported()) return null;
  for (const codec of h264CodecCandidates(width, height, fps)) {
    const config: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate: computeVideoBitrate(width, height, fps),
      framerate: fps,
    };
    try {
      const support = await VideoEncoder.isConfigSupported(config);
      if (support.supported) return codec;
    } catch {
      // Some browsers throw for codec strings they cannot parse; try the next.
    }
  }
  return null;
}

async function encodeWithWebCodecs(args: EncoderRunArgs): Promise<ExportResult> {
  const {
    codec,
    width,
    height,
    fps,
    bitrate,
    totalFrames,
    baseFilename,
    durationSec,
    composite,
    drawFrame,
    emitProgress,
    signal,
  } = args;

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: "avc", width, height },
    fastStart: "in-memory",
  });

  let encoderError: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      try {
        muxer.addVideoChunk(chunk, meta);
      } catch (error) {
        encoderError ??= toError(error);
      }
    },
    error: (error) => {
      encoderError ??= toError(error);
    },
  });

  const onAbort = (): void => {
    try {
      if (encoder.state !== "closed") encoder.close();
    } catch {
      // Closing an already errored encoder is harmless.
    }
  };
  signal?.addEventListener("abort", onAbort, { once: true });

  try {
    encoder.configure({
      codec,
      width,
      height,
      bitrate,
      framerate: fps,
    });
    throwIfAborted(signal);
    if (encoderError) throw encoderError;

    const keyFrameInterval = Math.max(1, Math.round(fps * 2));
    const frameDurationUs = Math.round(1_000_000 / fps);

    for (let i = 0; i < totalFrames; i++) {
      throwIfAborted(signal);
      if (encoderError) throw encoderError;

      while (encoder.encodeQueueSize > MAX_ENCODE_QUEUE) {
        await sleep(4);
        throwIfAborted(signal);
        if (encoderError) throw encoderError;
      }

      drawFrame(i);

      const timestamp = Math.round((i * 1_000_000) / fps);
      const videoFrame = new VideoFrame(composite, { timestamp, duration: frameDurationUs });
      try {
        encoder.encode(videoFrame, { keyFrame: i % keyFrameInterval === 0 });
      } finally {
        videoFrame.close();
      }
      if (encoderError) throw encoderError;

      emitProgress("rendering", i + 1, (i + 1) / totalFrames);

      if (i % 2 === 1) {
        await yieldToMain();
      }
    }

    throwIfAborted(signal);
    if (encoderError) throw encoderError;

    emitProgress("finalizing", totalFrames, 1);
    await encoder.flush();
    throwIfAborted(signal);
    if (encoderError) throw encoderError;

    encoder.close();
    muxer.finalize();

    const blob = new Blob([target.buffer], { type: "video/mp4" });
    return {
      blob,
      filename: `${baseFilename}.mp4`,
      mimeType: "video/mp4",
      durationSec,
    };
  } finally {
    signal?.removeEventListener("abort", onAbort);
    if (encoder.state !== "closed") {
      try {
        encoder.close();
      } catch {
        // Encoder may already be closed after an abort or error.
      }
    }
  }
}

function isRecorderAvailable(composite: HTMLCanvasElement): boolean {
  return (
    typeof MediaRecorder !== "undefined" &&
    typeof composite.captureStream === "function" &&
    typeof performance !== "undefined" &&
    typeof requestAnimationFrame === "function"
  );
}

function canRecordMimeType(mimeType: string): boolean {
  if (typeof MediaRecorder === "undefined") return false;
  try {
    return typeof MediaRecorder.isTypeSupported === "function"
      ? MediaRecorder.isTypeSupported(mimeType)
      : false;
  } catch {
    return false;
  }
}

async function recordWithMediaRecorder(args: RecorderRunArgs): Promise<ExportResult> {
  const {
    fps,
    bitrate,
    totalFrames,
    baseFilename,
    durationSec,
    composite,
    drawFrame,
    emitProgress,
    signal,
  } = args;

  if (!isRecorderAvailable(composite)) {
    throw new Error("MediaRecorder canvas capture is not available in this browser.");
  }

  emitProgress("preparing", 0, 0);
  drawFrame(0);
  throwIfAborted(signal);

  const stream = composite.captureStream(fps);
  let mediaRecorder: MediaRecorder | null = null;
  let chosenFormat: RecorderFormat | null = null;

  try {
    for (const candidate of RECORDER_FORMATS) {
      if (!canRecordMimeType(candidate.mimeType)) continue;
      try {
        mediaRecorder = new MediaRecorder(stream, {
          mimeType: candidate.mimeType,
          videoBitsPerSecond: bitrate,
        });
        chosenFormat = candidate;
        break;
      } catch {
        // Try the next container/codec candidate.
      }
    }

    if (!mediaRecorder || !chosenFormat) {
      throw new Error("This browser cannot record MP4 or WebM video from a canvas.");
    }

    const recorder = mediaRecorder;
    const format = chosenFormat;

    const chunks: Blob[] = [];
    let settled = false;
    const stopped = new Promise<void>((resolve, reject) => {
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      recorder.onerror = () => {
        if (!settled) {
          settled = true;
          reject(new Error("MediaRecorder failed while recording the export."));
        }
      };
    });
    // The abort path may exit before awaiting `stopped`; avoid an unhandled rejection.
    void stopped.catch(() => {});

    throwIfAborted(signal);

    const totalDurationMs = durationSec * 1000;
    const startedAt = performance.now();
    recorder.start();
    emitProgress("rendering", 0, 0);

    await new Promise<void>((resolve, reject) => {
      let lastFrame = 0;
      let rafId = 0;

      const cleanup = (): void => {
        if (rafId !== 0) cancelAnimationFrame(rafId);
        rafId = 0;
        signal?.removeEventListener("abort", onAbort);
      };

      const onAbort = (): void => {
        cleanup();
        reject(createAbortError());
      };

      signal?.addEventListener("abort", onAbort, { once: true });

      const tick = (): void => {
        rafId = 0;
        if (signal?.aborted) {
          cleanup();
          reject(createAbortError());
          return;
        }

        const elapsedMs = performance.now() - startedAt;
        const clampedMs = Math.min(elapsedMs, totalDurationMs);
        const targetFrame = Math.min(totalFrames - 1, Math.floor((clampedMs / 1000) * fps + 1e-6));

        if (targetFrame > lastFrame) {
          drawFrame(targetFrame);
          lastFrame = targetFrame;
          emitProgress("rendering", targetFrame + 1, (targetFrame + 1) / totalFrames);
        }

        if (elapsedMs >= totalDurationMs) {
          if (lastFrame < totalFrames - 1) {
            drawFrame(totalFrames - 1);
            lastFrame = totalFrames - 1;
            emitProgress("rendering", totalFrames, 1);
          }
          cleanup();
          resolve();
          return;
        }

        rafId = requestAnimationFrame(tick);
      };

      if (signal?.aborted) {
        cleanup();
        reject(createAbortError());
        return;
      }
      rafId = requestAnimationFrame(tick);
    });

    // Hold the final frame briefly so captureStream delivers it before stopping.
    await sleep(Math.max(1000 / fps, 50));
    throwIfAborted(signal);

    emitProgress("finalizing", totalFrames, 1);
    if (recorder.state !== "inactive") {
      recorder.stop();
    }
    await stopped;

    const blob = new Blob(chunks, { type: format.mimeType });
    if (blob.size === 0) {
      throw new Error("The browser recorded an empty video.");
    }

    return {
      blob,
      filename: `${baseFilename}.${format.extension}`,
      mimeType: format.mimeType,
      durationSec,
    };
  } finally {
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      try {
        mediaRecorder.stop();
      } catch {
        // Recorder may already be stopping or inactive.
      }
    }
    for (const track of stream.getTracks()) {
      track.stop();
    }
  }
}

export async function exportTripToMp4(options: ExportOptions): Promise<ExportResult> {
  const { title, stops, theme, pace, onProgress, signal } = options;

  if (stops.length === 0) {
    throw new Error("Add at least one stop before exporting.");
  }

  const rawWidth = options.width ?? 1080;
  const rawHeight = options.height ?? 1920;
  const fps = options.fps ?? 30;
  if (!Number.isFinite(rawWidth) || rawWidth < 1 || !Number.isFinite(rawHeight) || rawHeight < 1) {
    throw new RangeError("Export width and height must be positive numbers.");
  }
  if (!Number.isFinite(fps) || fps <= 0) {
    throw new RangeError("Export fps must be a positive number.");
  }
  const width = Math.round(rawWidth);
  const height = Math.round(rawHeight);
  if (width < 1 || height < 1) {
    throw new RangeError("Export width and height must be at least 1 pixel.");
  }

  const routePlan = buildRoutePlan(stops, options.home);
  const routeStops = routePlan.stops;
  const timeline: TripTimeline = buildTimeline(routeStops, pace, options.speedScale ?? 1);
  if (!Number.isFinite(timeline.totalDurationSec) || timeline.totalDurationSec <= 0) {
    throw new Error("Cannot export a trip with zero duration.");
  }

  const durationSec = timeline.totalDurationSec;
  const totalFrames = Math.max(1, Math.ceil(durationSec * fps - 1e-6));
  const baseFilename = `flyby-${slugifyTitle(title)}`;

  const emitProgress: EmitProgress = (stage, frame, progress) => {
    onProgress?.({
      stage,
      frame,
      totalFrames,
      progress: Math.min(1, Math.max(0, progress)),
    });
  };

  emitProgress("preparing", 0, 0);
  throwIfAborted(signal);

  let globe: GlobeRenderer | null = null;
  try {
    const globeRenderer = new GlobeRenderer({ width, height, pixelRatio: 1, exportWidth: width });
    globe = globeRenderer;
    // Load only the exported theme and the sharpest tier matching the output size.
    await globeRenderer.whenReady(theme);
    throwIfAborted(signal);

    const composite = document.createElement("canvas");
    composite.width = width;
    composite.height = height;
    const ctx = composite.getContext("2d");
    if (!ctx) throw new Error("Could not create a 2D canvas context for export.");

    const hudCanvas = document.createElement("canvas");
    hudCanvas.width = width;
    hudCanvas.height = height;
    const hudCtx = hudCanvas.getContext("2d");
    if (!hudCtx) throw new Error("Could not create a 2D canvas context for the HUD overlay.");

    const drawFrame = (frameIndex: number): void => {
      const frame = evaluateTimeline(timeline, frameIndex / fps);
      globeRenderer.render({ stops: timeline.stops, frame, theme });
      renderHudOverlay(hudCtx, width, height, {
        title,
        stops: timeline.stops,
        frame,
        theme,
        projectToScreen: (lat, lng, altitude) => globeRenderer.projectToScreen(lat, lng, altitude),
        showSafeZones: false,
      });
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(globeRenderer.canvas, 0, 0, width, height);
      ctx.drawImage(hudCanvas, 0, 0, width, height);
    };

    const codec = await pickH264Codec(width, height, fps);
    throwIfAborted(signal);
    const bitrate = computeVideoBitrate(width, height, fps);

    let webCodecsError: unknown = null;

    if (codec) {
      try {
        return await encodeWithWebCodecs({
          codec,
          width,
          height,
          fps,
          bitrate,
          totalFrames,
          baseFilename,
          durationSec,
          composite,
          drawFrame,
          emitProgress,
          signal,
        });
      } catch (error) {
        if (signal?.aborted || isAbortError(error)) {
          throw createAbortError();
        }
        webCodecsError = error;
        // Fall through to MediaRecorder when H.264 encoding fails mid-flight.
      }
    }

    if (!isRecorderAvailable(composite)) {
      if (webCodecsError instanceof Error) throw webCodecsError;
      throw new Error("This browser does not support video export.");
    }

    try {
      return await recordWithMediaRecorder({
        fps,
        bitrate,
        totalFrames,
        baseFilename,
        durationSec,
        composite,
        drawFrame,
        emitProgress,
        signal,
      });
    } catch (error) {
      if (signal?.aborted || isAbortError(error)) {
        throw createAbortError();
      }
      throw error instanceof Error ? error : toError(error);
    }
  } finally {
    globe?.dispose();
  }
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Browsers need the object URL to stay alive long enough to start the download.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
