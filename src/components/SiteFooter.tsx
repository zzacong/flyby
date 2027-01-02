import { AgentPromptButton } from "./AgentPrompt";

const REPO_URL = "https://github.com/zzacong/flyby";

function GitHubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}>
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
}

export function SiteFooter({ showAgentPrompt = true }: { showAgentPrompt?: boolean }) {
  return (
    <footer className="relative z-20 mt-auto border-t-[3px] border-ink bg-cream">
      <div aria-hidden className="airmail-band h-2.5 border-b-2 border-ink" />

      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 px-5 py-3.5 sm:px-8 xl:px-10">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <div className="flex items-center gap-2">
            <span className="grid size-7 shrink-0 -rotate-6 place-items-center rounded-full border-2 border-ink bg-sun shadow-stamp-xs">
              <svg viewBox="0 0 24 24" className="size-3.5" aria-hidden>
                <path d="M21 3 3 10.2l6.6 2.7L16 5.5l-4.4 8.3 6.5 2.8L21 3Z" className="fill-ink" />
              </svg>
            </span>
            <span className="text-[19px] leading-none font-extrabold tracking-[-0.06em] whitespace-nowrap">
              flyby<span className="text-coral">.</span>
            </span>
          </div>
          <span className="hidden text-[11.5px] leading-tight font-semibold text-ink/60 sm:inline">
            No accounts, no uploads — your trips stay in your browser.
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <span className="hidden font-dm-mono text-[9.5px] leading-none text-ink/45 uppercase sm:inline">
            MIT licensed
          </span>
          {showAgentPrompt && <AgentPromptButton />}
          <a
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-8.5 items-center gap-2 rounded-full border-2 border-ink bg-ink pr-3.5 pl-3 text-[12px] leading-none font-extrabold text-cream shadow-stamp-xs transition-all hover:-translate-y-px hover:bg-coral focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral active:translate-y-0 active:shadow-none"
          >
            <GitHubMark className="size-4 shrink-0" />
            View on GitHub
          </a>
        </div>
      </div>
    </footer>
  );
}
