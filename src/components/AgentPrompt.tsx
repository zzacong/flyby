import { Link } from "@tanstack/react-router";
import { Check, Copy, Sparkles, X } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { createPortal } from "react-dom";

import { copyTextToClipboard } from "@/lib/exportDelivery";
import { buildAgentPrompt, FLYBY_SITE_URL } from "@/trip/agentPrompt";

const SMALL_BUTTON =
  "inline-flex h-8 items-center gap-1.5 rounded-full border-2 border-ink bg-white px-2.5 text-[11px] leading-none font-extrabold whitespace-nowrap shadow-stamp-xs transition-all hover:-translate-y-px hover:bg-sun active:translate-y-0 active:shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral";

export function AgentPromptBlock({ prompt }: { prompt: string }) {
  const [state, setState] = useState<"idle" | "copied" | "error">("idle");
  const timerRef = useRef<number | null>(null);

  const handleCopy = async () => {
    const copied = await copyTextToClipboard(prompt);
    setState(copied ? "copied" : "error");
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setState("idle");
    }, 2000);
  };

  return (
    <div className="rounded-[20px] border-2 border-ink bg-white p-3.5 shadow-stamp-sm sm:p-4">
      <div className="flex items-center justify-between gap-3">
        <span className="font-dm-mono text-[10px] leading-none font-medium tracking-[0.1em] text-ink/50 uppercase">
          Prompt for your agent
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label="Copy agent prompt"
          className={SMALL_BUTTON}
        >
          {state === "copied" ? (
            <Check className="size-3.25 text-success" strokeWidth={2.6} aria-hidden />
          ) : (
            <Copy className="size-3.25" strokeWidth={2.3} aria-hidden />
          )}
          {state === "copied" ? "Copied!" : state === "error" ? "Copy failed" : "Copy prompt"}
        </button>
      </div>
      <pre className="mt-3 max-h-72 overflow-auto rounded-[14px] border-2 border-ink/12 bg-cream px-3.5 py-3 font-dm-mono text-[11px] leading-[1.65] whitespace-pre-wrap text-ink selection:bg-sun selection:text-ink">
        {prompt}
      </pre>
    </div>
  );
}

function AgentPromptDialog({ onClose }: { onClose: () => void }) {
  const prompt = buildAgentPrompt(
    typeof window === "undefined" ? FLYBY_SITE_URL : window.location.origin,
  );

  const handleBackdropMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) onClose();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-ink/55 p-4 backdrop-blur-[2px]"
      onMouseDown={handleBackdropMouseDown}
      onKeyDown={handleKeyDown}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="agent-prompt-title"
        className="relative my-auto max-h-[calc(100dvh-2rem)] w-full max-w-2xl overflow-y-auto rounded-[26px] border-2 border-ink bg-cream p-5 shadow-stamp-xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="font-dm-mono text-[10px] leading-none font-medium tracking-[0.1em] text-ink/45 uppercase">
              Build a trip with AI
            </p>
            <h2
              id="agent-prompt-title"
              className="mt-1.5 text-[26px] leading-none font-extrabold tracking-[-0.045em] sm:text-[30px]"
            >
              Copy this prompt for your agent
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close agent prompt"
            className="grid size-9 shrink-0 place-items-center rounded-full border-2 border-ink bg-white text-ink shadow-stamp-xs transition-colors hover:bg-sun focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
          >
            <X className="size-4" strokeWidth={2.4} aria-hidden />
          </button>
        </div>

        <p className="mt-3 max-w-lg text-[12.5px] leading-snug font-semibold text-ink/65">
          Paste it into ChatGPT, Claude, or any agent—in a new chat or after planning a trip—and
          open the link it builds in Flyby to watch and export your reel.
        </p>

        <div className="mt-4">
          <AgentPromptBlock prompt={prompt} />
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/agents"
            onClick={onClose}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-full border-2 border-ink bg-sun px-4 text-[12.5px] leading-none font-extrabold text-ink shadow-stamp-xs transition-all hover:-translate-y-px hover:bg-sun-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral active:translate-y-0 active:shadow-none"
          >
            Full agent guide, spec &amp; examples
            <span aria-hidden>→</span>
          </Link>
          <a
            href="/places.json"
            target="_blank"
            rel="noopener noreferrer"
            className="font-dm-mono text-[10px] leading-none font-medium tracking-[0.04em] text-ink/50 underline decoration-ink/25 underline-offset-4 transition-colors hover:text-ink"
          >
            /places.json
          </a>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function AgentPromptButton({ label = "Agent prompt" }: { label?: string }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Copy a prompt for ChatGPT, Claude, or another AI agent"
        className="inline-flex h-8.5 shrink-0 items-center gap-2 rounded-full border-2 border-ink bg-white pr-3.5 pl-3 text-[12px] leading-none font-extrabold whitespace-nowrap text-ink shadow-stamp-xs transition-all hover:-translate-y-px hover:bg-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral active:translate-y-0 active:shadow-none"
      >
        <Sparkles className="size-3.5 shrink-0" strokeWidth={2.3} aria-hidden />
        {label}
      </button>
      {open && <AgentPromptDialog onClose={() => setOpen(false)} />}
    </>
  );
}
