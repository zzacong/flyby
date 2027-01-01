import { Copy, ExternalLink, X } from "lucide-react";
import type { KeyboardEvent } from "react";
import { createPortal } from "react-dom";

import {
  browserLabelForPlatform,
  buildExternalBrowserUrl,
  libraryLabelForPlatform,
  type InAppBrowser,
} from "@/lib/exportDelivery";

function currentExternalHref(browser: InAppBrowser): string {
  return buildExternalBrowserUrl(window.location.href, browser);
}

interface InAppBrowserNoticeProps {
  browser: InAppBrowser;
  onCopyLink: () => void;
}

export function InAppBrowserBanner({ browser, onCopyLink }: InAppBrowserNoticeProps) {
  const browserLabel = browserLabelForPlatform(browser.platform);
  return (
    <div className="relative z-40 border-b-2 border-ink bg-sun px-4 py-2.5 text-ink sm:px-8">
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-center text-[12px] leading-snug font-bold">
        <span>
          You're in {browser.name}. Open in {browserLabel} to export and save reels to{" "}
          {libraryLabelForPlatform(browser.platform)}.
        </span>
        <span className="flex items-center gap-1.5">
          <a
            href={currentExternalHref(browser)}
            onClick={(event) => {
              event.currentTarget.setAttribute("href", currentExternalHref(browser));
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border-2 border-ink bg-coral px-3 text-[11.5px] leading-none font-extrabold text-white shadow-stamp-xs transition-transform hover:-translate-y-px active:translate-y-0 active:shadow-none"
          >
            <ExternalLink className="size-3.5" strokeWidth={2.4} aria-hidden />
            Open in {browserLabel}
          </a>
          <button
            type="button"
            onClick={onCopyLink}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border-2 border-ink bg-cream px-3 text-[11.5px] leading-none font-extrabold text-ink transition-colors hover:bg-white"
          >
            <Copy className="size-3.5" strokeWidth={2.2} aria-hidden />
            Copy link
          </button>
        </span>
      </div>
    </div>
  );
}

interface InAppBrowserDialogProps extends InAppBrowserNoticeProps {
  onClose: () => void;
}

export function InAppBrowserDialog({
  browser,
  onCopyLink,
  onClose,
}: InAppBrowserDialogProps) {
  const browserLabel = browserLabelForPlatform(browser.platform);
  const libraryLabel = libraryLabelForPlatform(browser.platform);
  const steps =
    browser.platform === "ios"
      ? [
          `Tap the menu (•••) in ${browser.name}'s browser.`,
          'Choose "Open in external browser" (or "Open in Safari").',
          `Your stops come along in the link — just export, then tap Save to ${libraryLabel}.`,
        ]
      : [
          `Tap the menu (⋮ or •••) in ${browser.name}'s browser.`,
          'Choose "Open in Chrome" or "Open in browser".',
          `Your stops come along in the link — just export, then tap Save to ${libraryLabel}.`,
        ];

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-97 flex items-end justify-center px-3 sm:items-center"
      style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}
      onKeyDown={handleKeyDown}
    >
      <div
        aria-hidden
        className="absolute inset-0 bg-ink/55 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="in-app-browser-title"
        className="popover-enter relative max-h-[92dvh] w-full max-w-sm overflow-y-auto rounded-3xl border-2 border-ink bg-cream p-5 text-ink shadow-stamp-lg"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-3 right-3 grid size-8 place-items-center rounded-full border-2 border-ink bg-white text-ink transition-colors hover:bg-sun focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
        >
          <X className="size-4" strokeWidth={2.4} aria-hidden />
        </button>

        <span className="inline-flex rounded-full border-2 border-ink bg-sun px-2.5 py-1 text-[10px] leading-none font-extrabold tracking-[0.06em] uppercase">
          {browser.name} browser
        </span>
        <h2
          id="in-app-browser-title"
          className="mt-3 pr-8 text-[26px] leading-[0.95] font-extrabold tracking-[-0.045em]"
        >
          Open in {browserLabel} to save your reel.
        </h2>
        <p className="mt-2.5 text-[13px] leading-relaxed font-semibold text-ink/70">
          {browser.name}'s in-app browser can't save videos to {libraryLabel}. Open this page in{" "}
          {browserLabel}; your stops come along in the link.
        </p>

        <ol className="mt-4 grid gap-2 rounded-2xl border-2 border-dashed border-ink/15 bg-white/70 p-3">
          {steps.map((step, index) => (
            <li
              key={step}
              className="flex items-start gap-2.5 text-[12.5px] leading-snug font-bold"
            >
              <span
                aria-hidden
                className="grid size-5 shrink-0 place-items-center rounded-full border-2 border-ink bg-sun font-dm-mono text-[9px] leading-none"
              >
                {index + 1}
              </span>
              {step}
            </li>
          ))}
        </ol>

        <div className="mt-4 grid gap-2">
          <a
            href={currentExternalHref(browser)}
            autoFocus
            onClick={(event) => {
              event.currentTarget.setAttribute("href", currentExternalHref(browser));
            }}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border-2 border-ink bg-coral px-4 text-[14px] leading-none font-extrabold text-white shadow-stamp-sm transition-all hover:-translate-y-px hover:bg-coral-bright focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral active:translate-y-0 active:shadow-none"
          >
            <ExternalLink className="size-4 shrink-0" strokeWidth={2.4} aria-hidden />
            Open in {browserLabel}
          </a>
          <button
            type="button"
            onClick={onCopyLink}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-full border-2 border-ink bg-white px-4 text-[12.5px] leading-none font-extrabold text-ink transition-colors hover:bg-sun/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
          >
            <Copy className="size-3.5 shrink-0" strokeWidth={2.2} aria-hidden />
            Copy link
          </button>
        </div>
        <p className="mt-3 text-center text-[11px] leading-snug font-semibold text-ink/50">
          If the button doesn't switch apps, tap ••• and choose Open in external browser — or paste
          the copied link.
        </p>
      </div>
    </div>,
    document.body,
  );
}
