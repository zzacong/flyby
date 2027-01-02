import { cn } from "cn";
import { Check, Copy, X } from "lucide-react";
import { useState, type KeyboardEvent, type MouseEvent } from "react";

import { useTripStore } from "@/store/useTripStore";
import { buildShareUrl, parseTripInput, tripSpecFromState, tripSpecToJson } from "@/trip/spec";

interface TripTransferDialogProps {
  initialInput?: string;
  initialIssues?: readonly string[];
  onClose: () => void;
  onImported: (message: string) => void;
}

const KIT_LABEL =
  "text-[10px] leading-none font-extrabold tracking-[0.11em] text-ink-muted uppercase";

const SMALL_BUTTON =
  "inline-flex h-8 items-center gap-1.5 rounded-full border-2 border-ink bg-white px-2.5 text-[11px] leading-none font-extrabold whitespace-nowrap shadow-stamp-xs transition-all hover:-translate-y-px hover:bg-sun active:translate-y-0 active:shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral";

const PRIMARY_BUTTON =
  "inline-flex h-10 items-center justify-center gap-2 rounded-full border-2 border-ink bg-coral px-5 text-[13px] leading-none font-extrabold text-white shadow-stamp-sm transition-all hover:-translate-y-px hover:bg-coral-bright active:translate-y-0 active:shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral";

const SECONDARY_BUTTON =
  "inline-flex h-10 items-center justify-center gap-2 rounded-full border-2 border-ink bg-white px-4 text-[13px] leading-none font-extrabold text-ink shadow-stamp-xs transition-all hover:-translate-y-px hover:bg-sun active:translate-y-0 active:shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral";

export function TripTransferDialog({
  initialInput,
  initialIssues = [],
  onClose,
  onImported,
}: TripTransferDialogProps) {
  const title = useTripStore((state) => state.title);
  const stops = useTripStore((state) => state.stops);
  const home = useTripStore((state) => state.home);
  const theme = useTripStore((state) => state.theme);
  const pace = useTripStore((state) => state.pace);
  const speedScale = useTripStore((state) => state.speedScale);
  const exportResolution = useTripStore((state) => state.exportResolution);
  const exportFps = useTripStore((state) => state.exportFps);

  const spec = tripSpecFromState({
    title,
    stops,
    home,
    theme,
    pace,
    speedScale,
    exportResolution,
    exportFps,
  });
  const json = tripSpecToJson(spec);
  const shareUrl = typeof window === "undefined" ? "" : buildShareUrl(spec, window.location.href);

  const [draftInput, setDraftInput] = useState(() => (initialInput ? initialInput : json));
  const [issues, setIssues] = useState<readonly string[]>(initialIssues);
  const [copied, setCopied] = useState<"link" | "json" | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);

  const copyText = async (value: string, which: "link" | "json") => {
    setCopyError(null);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(value);
      setCopied(which);
    } catch {
      setCopyError("Couldn’t copy automatically. Select the text and copy it manually.");
    }
  };

  const handleLoad = () => {
    const result = parseTripInput(draftInput);
    if (!result.ok) {
      setIssues(result.errors);
      setCopied(null);
      return;
    }
    useTripStore.getState().applyTrip(result.trip);
    const tripTitle = result.trip.title || "Untitled trip";
    const stopCount = result.trip.stops.length;
    const stopLabel = `${stopCount} ${stopCount === 1 ? "stop" : "stops"}`;
    const warning = result.warnings[0];
    const warningText = result.warnings.length > 0 && warning ? ` Adjusted: ${warning}` : "";
    onImported(`Loaded “${tripTitle}” with ${stopLabel}.${warningText}`);
  };

  const handleBackdropMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) onClose();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-ink/55 p-4 backdrop-blur-[2px]"
      onMouseDown={handleBackdropMouseDown}
      onKeyDown={handleKeyDown}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="trip-transfer-title"
        className="relative my-auto max-h-[calc(100dvh-2rem)] w-full max-w-2xl overflow-y-auto rounded-[26px] border-2 border-ink bg-cream p-5 shadow-stamp-xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="font-dm-mono text-[10px] leading-none font-medium tracking-[0.1em] text-ink/45 uppercase">
              Portable trip
            </p>
            <h2
              id="trip-transfer-title"
              className="mt-1.5 text-[26px] leading-none font-extrabold tracking-[-0.045em] sm:text-[30px]"
            >
              Share or import a trip
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share and import"
            className="grid size-9 shrink-0 place-items-center rounded-full border-2 border-ink bg-white text-ink shadow-stamp-xs transition-colors hover:bg-sun focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
          >
            <X className="size-4" strokeWidth={2.4} aria-hidden />
          </button>
        </div>

        <div className="mt-5">
          <label htmlFor="trip-share-url" className={KIT_LABEL}>
            Share link
          </label>
          <div className="mt-2 flex items-center gap-2">
            <input
              id="trip-share-url"
              type="text"
              readOnly
              value={shareUrl}
              onFocus={(event) => event.currentTarget.select()}
              className="h-10 min-w-0 flex-1 rounded-full border-2 border-ink bg-white px-3.5 font-dm-mono text-[11px] leading-none text-ink outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
            />
            <button
              type="button"
              onClick={() => void copyText(shareUrl, "link")}
              aria-label="Copy share link"
              className={SMALL_BUTTON}
            >
              {copied === "link" ? (
                <Check className="size-3.25 text-success" strokeWidth={2.6} aria-hidden />
              ) : (
                <Copy className="size-3.25" strokeWidth={2.3} aria-hidden />
              )}
              {copied === "link" ? "Copied!" : "Copy link"}
            </button>
          </div>
          <p className="mt-2 text-[12px] leading-snug font-semibold text-ink/60">
            Opening this link loads this exact trip — home city, stops, travel modes, title, look,
            pace, and export settings — ready to export.
          </p>
        </div>

        <div className="mt-5 border-t-2 border-dashed border-ink/14 pt-4">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="trip-json-input" className={KIT_LABEL}>
              Trip JSON
            </label>
            <button
              type="button"
              onClick={() => void copyText(json, "json")}
              aria-label="Copy trip JSON"
              className={SMALL_BUTTON}
            >
              {copied === "json" ? (
                <Check className="size-3.25 text-success" strokeWidth={2.6} aria-hidden />
              ) : (
                <Copy className="size-3.25" strokeWidth={2.3} aria-hidden />
              )}
              {copied === "json" ? "Copied!" : "Copy JSON"}
            </button>
          </div>
          <textarea
            id="trip-json-input"
            value={draftInput}
            onChange={(event) => {
              setDraftInput(event.target.value);
              setIssues([]);
              setCopied(null);
            }}
            rows={9}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            autoFocus
            className="mt-2 block max-h-64 min-h-40 w-full resize-y rounded-[16px] border-2 border-ink bg-white px-3.5 py-3 font-dm-mono text-[11px] leading-[1.6] text-ink outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
          />
          <p className="mt-2 text-[12px] leading-snug font-semibold text-ink/60">
            Edit this JSON, or paste a Flyby link, then load it. Places accept city names like{" "}
            <span className="font-dm-mono text-[10.5px] text-ink/80">Lisbon, Portugal</span> or ids
            like <span className="font-dm-mono text-[10.5px] text-ink/80">city:pt:lisbon</span>.
          </p>

          {issues.length > 0 && (
            <div
              role="alert"
              className="mt-3 max-h-40 overflow-y-auto rounded-[16px] border-2 border-ink bg-coral/12 px-3.5 py-3 text-[12px] leading-snug font-semibold text-ink"
            >
              <p className="font-extrabold">Couldn’t load that trip:</p>
              <ul className="mt-1 list-disc space-y-1 pl-4 font-dm-mono text-[10.5px] leading-normal">
                {issues.map((issue, index) => (
                  <li key={index}>{issue}</li>
                ))}
              </ul>
            </div>
          )}

          {copyError && (
            <p role="status" className="mt-2 text-[11.5px] font-bold text-coral-deep">
              {copyError}
            </p>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5 border-t-2 border-dashed border-ink/14 pt-4">
          <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
            Close
          </button>
          <button type="button" onClick={handleLoad} className={cn(PRIMARY_BUTTON, "min-w-36")}>
            Load trip
          </button>
        </div>
      </div>
    </div>
  );
}
