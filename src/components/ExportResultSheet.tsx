import { Download, ImageDown, X } from "lucide-react";
import type { KeyboardEvent } from "react";
import { createPortal } from "react-dom";

import type { MobilePlatform } from "@/lib/exportDelivery";

export interface ExportedVideo {
  blob: Blob;
  file: File;
  filename: string;
  url: string;
  shareSupported: boolean;
}

interface ExportResultSheetProps {
  video: ExportedVideo;
  platform: MobilePlatform;
  onShare: () => void;
  onDownload: () => void;
  onClose: () => void;
}

export function ExportResultSheet({
  video,
  platform,
  onShare,
  onDownload,
  onClose,
}: ExportResultSheetProps) {
  const isIos = platform === "ios";
  const primaryLabel = isIos ? "Save to Photos" : "Save to Gallery";
  const shareHint = isIos
    ? 'Opens the share sheet — tap "Save Video" to add it to Photos.'
    : "Opens the share sheet — choose Gallery, Photos or Files.";
  const fallbackHint = isIos
    ? "This browser can't open the share sheet. Download the file, then add it to Photos from Files — or open this page in Safari."
    : "This browser can't open the share sheet. Download the video, then add it to your gallery from Downloads.";

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-97 flex items-end justify-center px-3 sm:items-center"
      style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}
      onKeyDown={handleKeyDown}
    >
      <div aria-hidden className="absolute inset-0 bg-ink/55 backdrop-blur-[2px]" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-result-title"
        className="popover-enter relative max-h-[92dvh] w-full max-w-sm overflow-y-auto rounded-3xl border-2 border-ink bg-cream p-4 text-ink shadow-stamp-lg sm:p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] leading-none font-extrabold tracking-[0.11em] text-ink-muted uppercase">
              Export complete
            </p>
            <h2
              id="export-result-title"
              className="mt-1.5 text-[24px] leading-[0.95] font-extrabold tracking-[-0.045em]"
            >
              Your reel is ready.
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export result"
            className="grid size-8 shrink-0 place-items-center rounded-full border-2 border-ink bg-white text-ink transition-colors hover:bg-sun focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
          >
            <X className="size-4" strokeWidth={2.4} aria-hidden />
          </button>
        </div>

        <video
          src={video.url}
          controls
          playsInline
          preload="metadata"
          aria-label={`Preview of ${video.filename}`}
          className="mx-auto mt-3 aspect-9/16 w-32 rounded-2xl border-2 border-ink bg-night shadow-stamp-sm"
        />
        <p className="mt-2 truncate text-center font-dm-mono text-[10px] leading-none text-ink/50">
          {video.filename}
        </p>

        {video.shareSupported ? (
          <div className="mt-4 grid gap-2">
            <button
              type="button"
              autoFocus
              onClick={onShare}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border-2 border-ink bg-coral px-4 text-[14px] leading-none font-extrabold text-white shadow-stamp-sm transition-all hover:-translate-y-px hover:bg-coral-bright focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral active:translate-y-0 active:shadow-none"
            >
              <ImageDown className="size-4 shrink-0" strokeWidth={2.4} aria-hidden />
              {primaryLabel}
            </button>
            <p className="px-1 text-center text-[11.5px] leading-snug font-semibold text-ink/65">
              {shareHint}
            </p>
            <button
              type="button"
              onClick={onDownload}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-full border-2 border-ink bg-white px-4 text-[12.5px] leading-none font-extrabold text-ink transition-colors hover:bg-sun/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
            >
              <Download className="size-3.5 shrink-0" strokeWidth={2.2} aria-hidden />
              Download file instead
            </button>
          </div>
        ) : (
          <div className="mt-4 grid gap-2">
            <button
              type="button"
              autoFocus
              onClick={onDownload}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border-2 border-ink bg-coral px-4 text-[14px] leading-none font-extrabold text-white shadow-stamp-sm transition-all hover:-translate-y-px hover:bg-coral-bright focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral active:translate-y-0 active:shadow-none"
            >
              <Download className="size-4 shrink-0" strokeWidth={2.4} aria-hidden />
              Download video
            </button>
            <p className="px-1 text-center text-[11.5px] leading-snug font-semibold text-ink/65">
              {fallbackHint}
            </p>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
