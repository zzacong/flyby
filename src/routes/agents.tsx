import { createFileRoute, Link } from "@tanstack/react-router";

import { AgentPromptBlock } from "@/components/AgentPrompt";
import { SiteFooter } from "@/components/SiteFooter";
import { buildAgentPrompt, FLYBY_SITE_URL } from "@/trip/agentPrompt";
import { encodeTripSpec, tripSpecToJson, type TripSpec } from "@/trip/spec";

const PAGE_TITLE = "Agents & AI trip links — Flyby";
const PAGE_DESCRIPTION =
  "Let ChatGPT, Claude, or any AI agent build a Flyby trip link. Copy the prompt, read the ?trip= spec, and open the example in the studio.";

const EXAMPLE_SPEC: TripSpec = {
  v: 1,
  title: "Iberian Summer",
  theme: "night",
  pace: "snappy",
  fps: 60,
  resolution: "1080p",
  stops: [
    { place: "Lisbon, Portugal", month: 3, year: 2026 },
    { place: "Seville, Spain", month: 4, year: 2026 },
    { place: "Tokyo, Japan" },
  ],
};

const EXAMPLE_JSON = tripSpecToJson(EXAMPLE_SPEC);
const EXAMPLE_PATH = `/?trip=${encodeTripSpec(EXAMPLE_SPEC)}`;
const EXAMPLE_LINK = `${FLYBY_SITE_URL}${EXAMPLE_PATH}`;

const SPEC_ROWS: readonly { field: string; type: string; notes: string }[] = [
  { field: "v", type: "number", notes: "Optional; if present must be 1 (current spec)." },
  { field: "title", type: "string", notes: 'Up to 80 characters. Defaults to "Flight Path".' },
  { field: "theme", type: '"daylight" | "night"', notes: "Defaults to daylight." },
  {
    field: "pace",
    type: '"snappy" | "normal" | "cinematic"',
    notes: "Defaults to normal. Presets fly at 1.4×, 1×, and 0.7× speed.",
  },
  {
    field: "speedScale",
    type: "number",
    notes: "Optional 0.5–4. Rounds to one decimal and overrides the pace preset.",
  },
  { field: "fps", type: "30 | 60", notes: "Defaults to 30." },
  { field: "resolution", type: '"1080p" | "1440p"', notes: "Defaults to 1080p." },
  {
    field: "home",
    type: "string",
    notes:
      "Optional home city (same place format as stops). The route starts there and returns after each stop with roundTrip enabled. If home is omitted, roundTrip has no effect and stops fly in list order.",
  },
  {
    field: "stops",
    type: "array",
    notes:
      'Required. Each item is a place string or {"place", "month"?, "year"?, "roundTrip"?}. month is 1–12, year is 1900–2100, roundTrip defaults to true (set false to continue straight to the next stop without returning home).',
  },
];

const STEPS: readonly { n: string; title: string; body: string }[] = [
  {
    n: "01",
    title: "Copy the prompt",
    body: "Paste it into ChatGPT, Claude, or any agent—in a new chat or at the end of a trip-planning thread.",
  },
  {
    n: "02",
    title: "Agent writes the link",
    body: "It resolves places with places.json, builds the JSON spec, and base64url-encodes it into ?trip=.",
  },
  {
    n: "03",
    title: "Open it in Flyby",
    body: "The studio loads the whole trip — stops, title, look, pace, and export settings — ready to preview and export.",
  },
];

export const Route = createFileRoute("/agents")({
  head: () => ({
    meta: [
      { title: PAGE_TITLE },
      { name: "description", content: PAGE_DESCRIPTION },
      { property: "og:title", content: PAGE_TITLE },
      { property: "og:description", content: PAGE_DESCRIPTION },
      { property: "og:url", content: `${FLYBY_SITE_URL}/agents` },
      { name: "twitter:title", content: PAGE_TITLE },
      { name: "twitter:description", content: PAGE_DESCRIPTION },
    ],
    links: [{ rel: "canonical", href: `${FLYBY_SITE_URL}/agents` }],
  }),
  component: AgentsPage,
});

function AgentsPage() {
  const prompt = buildAgentPrompt();

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="relative z-10 flex flex-wrap items-center justify-between gap-3 px-5 pt-5 sm:px-8 xl:px-10">
        <Link to="/" className="group flex min-w-0 items-center gap-2.5">
          <span className="grid size-9 shrink-0 -rotate-6 place-items-center rounded-full border-2 border-ink bg-sun shadow-stamp-xs transition-transform group-hover:rotate-0">
            <svg viewBox="0 0 24 24" className="size-4.5" aria-hidden>
              <path d="M21 3 3 10.2l6.6 2.7L16 5.5l-4.4 8.3 6.5 2.8L21 3Z" className="fill-ink" />
            </svg>
          </span>
          <span className="text-[25px] leading-none font-extrabold tracking-[-0.06em] whitespace-nowrap">
            flyby<span className="text-coral">.</span>
          </span>
          <span className="ml-1 hidden rounded-full bg-ink px-3 py-1.5 text-[10.5px] leading-none font-bold tracking-[-0.01em] whitespace-nowrap text-cream sm:inline">
            Agent guide
          </span>
        </Link>
        <Link
          to="/"
          className="inline-flex h-9 items-center gap-1.5 rounded-full border-2 border-ink bg-sun px-3.5 text-[11.5px] leading-none font-extrabold whitespace-nowrap shadow-stamp-xs transition-all hover:-translate-y-px hover:bg-sun-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral active:translate-y-0 active:shadow-none"
        >
          <span aria-hidden>←</span>
          Open the studio
        </Link>
      </header>

      <main className="relative z-10 mx-auto w-full max-w-5xl flex-1 px-5 py-8 sm:px-8 sm:py-10">
        <section className="max-w-3xl">
          <p className="inline-flex items-center gap-2 rounded-full border-2 border-ink bg-cream px-3 py-1.5 font-dm-mono text-[10px] leading-none font-medium tracking-[0.08em] text-ink uppercase shadow-stamp-xs">
            <span aria-hidden className="size-1.5 rounded-full bg-coral" />
            For AI agents &amp; the people who prompt them
          </p>
          <h1 className="mt-4 text-[40px] leading-[0.93] font-extrabold tracking-[-0.055em] text-ink sm:text-[56px] lg:text-[64px]">
            Let an agent build the trip.{" "}
            <span className="inline-block -rotate-1 rounded-[10px] bg-sun [box-decoration-break:clone] px-2 pb-1 shadow-stamp-sm">
              You export the reel.
            </span>
          </h1>
          <p className="mt-5 max-w-2xl text-[15px] leading-[1.5] font-semibold text-ink-soft sm:text-[16px]">
            Every Flyby trip fits in a single share link. Copy the prompt below into ChatGPT,
            Claude, or any agent; it writes a{" "}
            <code className="rounded-md border border-ink/15 bg-cream px-1.5 py-0.5 font-dm-mono text-[0.82em] text-ink">
              ?trip=
            </code>{" "}
            link you can open here to preview and export the 9:16 reel.
          </p>
        </section>

        <section aria-label="How it works" className="mt-8 grid gap-3 sm:grid-cols-3">
          {STEPS.map((step) => (
            <div
              key={step.n}
              className="rounded-[18px] border-2 border-ink bg-cream p-4 shadow-stamp-sm"
            >
              <span className="inline-flex rounded-full bg-ink px-2.5 py-1 font-dm-mono text-[10px] leading-none font-medium text-cream">
                {step.n}
              </span>
              <h2 className="mt-3 text-[18px] leading-none font-extrabold tracking-[-0.035em] text-ink">
                {step.title}
              </h2>
              <p className="mt-2 text-[12.5px] leading-snug font-semibold text-ink/65">
                {step.body}
              </p>
            </div>
          ))}
        </section>

        <section id="prompt" className="mt-8 scroll-mt-6">
          <div className="rounded-[26px] border-2 border-ink bg-cream p-5 shadow-stamp-md sm:p-6">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="font-dm-mono text-[10px] leading-none font-medium tracking-[0.1em] text-ink/45 uppercase">
                  Copy &amp; paste
                </p>
                <h2 className="mt-1.5 text-[26px] leading-none font-extrabold tracking-[-0.045em] text-ink sm:text-[30px]">
                  The agent prompt
                </h2>
              </div>
              <p className="font-dm-mono text-[10px] leading-none text-ink/45">
                Works without a browser or API key
              </p>
            </div>
            <p className="mt-3 max-w-2xl text-[12.5px] leading-snug font-semibold text-ink/65">
              Paste it as-is into a new chat (the agent will ask for your stops) or at the end of an
              existing trip-planning chat. The prompt is self-contained, so the agent can build a
              valid link or JSON even if it cannot browse the web. If it can fetch URLs, it can use{" "}
              <code className="font-dm-mono text-[0.92em] text-ink/80">/places.json</code> or{" "}
              <code className="font-dm-mono text-[0.92em] text-ink/80">/llms.txt</code> for the full
              place index and spec.
            </p>
            <div className="mt-4">
              <AgentPromptBlock prompt={prompt} />
            </div>
          </div>
        </section>

        <div className="mt-8 grid gap-5 lg:grid-cols-[1.05fr_0.95fr]">
          <section className="min-w-0 rounded-[26px] border-2 border-ink bg-cream p-5 shadow-stamp-md sm:p-6">
            <p className="font-dm-mono text-[10px] leading-none font-medium tracking-[0.1em] text-ink/45 uppercase">
              Spec v1
            </p>
            <h2 className="mt-1.5 text-[26px] leading-none font-extrabold tracking-[-0.045em] text-ink">
              Trip JSON fields
            </h2>
            <p className="mt-3 text-[12.5px] leading-snug font-semibold text-ink/65">
              Unknown fields are rejected. Share links encode exactly this JSON as base64url (UTF-8,
              no padding) in the{" "}
              <code className="font-dm-mono text-[0.92em] text-ink/80">trip</code> query parameter.
            </p>
            <dl className="mt-4 divide-y-2 divide-dashed divide-ink/12">
              {SPEC_ROWS.map((row) => (
                <div
                  key={row.field}
                  className="grid gap-1 py-2.5 sm:grid-cols-[110px_1fr] sm:gap-3"
                >
                  <dt className="font-dm-mono text-[11px] leading-[1.5] font-medium text-ink">
                    {row.field}
                  </dt>
                  <dd className="min-w-0">
                    <code className="block font-dm-mono text-[10.5px] leading-[1.5] text-coral-deep">
                      {row.type}
                    </code>
                    <span className="mt-0.5 block text-[12px] leading-snug font-semibold text-ink/65">
                      {row.notes}
                    </span>
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 rounded-[14px] border-2 border-ink/12 bg-sky-mid/35 px-3.5 py-3 text-[12px] leading-snug font-semibold text-ink/75">
              Places can be labels like{" "}
              <code className="font-dm-mono text-[0.92em] text-ink">"Lisbon, Portugal"</code>,
              unambiguous names, aliases, or ids like{" "}
              <code className="font-dm-mono text-[0.92em] text-ink">"city:pt:lisbon"</code> and{" "}
              <code className="font-dm-mono text-[0.92em] text-ink">"country:jp"</code>. Ambiguous
              city names must include the country; the parser error lists the candidates.
            </p>
          </section>

          <section className="flex min-w-0 flex-col rounded-[26px] border-2 border-ink bg-cream p-5 shadow-stamp-md sm:p-6">
            <p className="font-dm-mono text-[10px] leading-none font-medium tracking-[0.1em] text-ink/45 uppercase">
              Worked example
            </p>
            <h2 className="mt-1.5 text-[26px] leading-none font-extrabold tracking-[-0.045em] text-ink">
              Iberian Summer
            </h2>
            <p className="mt-3 text-[12.5px] leading-snug font-semibold text-ink/65">
              Three stops, dates on the first two, night theme, snappy pace, 60 fps.
            </p>
            <pre className="mt-4 overflow-x-auto rounded-[16px] border-2 border-ink bg-white px-3.5 py-3 font-dm-mono text-[10.5px] leading-[1.65] text-ink selection:bg-sun selection:text-ink">
              {EXAMPLE_JSON}
            </pre>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <a
                href={EXAMPLE_PATH}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-full border-2 border-ink bg-coral px-4 text-[12.5px] leading-none font-extrabold text-white shadow-stamp-sm transition-all hover:-translate-y-px hover:bg-coral-bright focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral active:translate-y-0 active:shadow-none"
              >
                Open this example in Flyby
                <span aria-hidden>→</span>
              </a>
              <a
                href={EXAMPLE_LINK}
                className="max-w-full min-w-0 truncate font-dm-mono text-[10px] leading-none text-ink/45 underline decoration-ink/20 underline-offset-4 hover:text-ink"
                title={EXAMPLE_LINK}
              >
                {EXAMPLE_LINK}
              </a>
            </div>
            <p className="mt-3 text-[11.5px] leading-snug font-semibold text-ink/50">
              Opening it loads the trip into the studio and clears the link params from the address
              bar.
            </p>
          </section>
        </div>

        <section className="mt-5 grid gap-5 md:grid-cols-2">
          <div className="min-w-0 rounded-[26px] border-2 border-ink bg-cream p-5 shadow-stamp-md sm:p-6">
            <p className="font-dm-mono text-[10px] leading-none font-medium tracking-[0.1em] text-ink/45 uppercase">
              Place index
            </p>
            <h2 className="mt-1.5 text-[22px] leading-none font-extrabold tracking-[-0.04em] text-ink">
              Bundled places.json
            </h2>
            <p className="mt-3 text-[12.5px] leading-snug font-semibold text-ink/65">
              The static index lists every supported city and country with{" "}
              <code className="font-dm-mono text-[0.92em] text-ink/80">id</code>,{" "}
              <code className="font-dm-mono text-[0.92em] text-ink/80">place</code>,{" "}
              <code className="font-dm-mono text-[0.92em] text-ink/80">name</code>,{" "}
              <code className="font-dm-mono text-[0.92em] text-ink/80">country</code>, coordinates,
              and optional aliases.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <a
                href="/places.json"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center gap-1.5 rounded-full border-2 border-ink bg-white px-3.5 text-[11.5px] leading-none font-extrabold text-ink shadow-stamp-xs transition-all hover:-translate-y-px hover:bg-sun focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral active:translate-y-0 active:shadow-none"
              >
                /places.json
              </a>
              <a
                href="/llms.txt"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center gap-1.5 rounded-full border-2 border-ink bg-white px-3.5 text-[11.5px] leading-none font-extrabold text-ink shadow-stamp-xs transition-all hover:-translate-y-px hover:bg-sun focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral active:translate-y-0 active:shadow-none"
              >
                /llms.txt
              </a>
            </div>
          </div>

          <aside className="min-w-0 rounded-[26px] border-2 border-ink bg-sun/65 p-5 shadow-stamp-md sm:p-6">
            <p className="font-dm-mono text-[10px] leading-none font-medium tracking-[0.1em] text-ink/55 uppercase">
              Backward compatibility
            </p>
            <h2 className="mt-1.5 text-[22px] leading-none font-extrabold tracking-[-0.04em] text-ink">
              Old ?stops= links
            </h2>
            <p className="mt-3 text-[12.5px] leading-snug font-semibold text-ink/75">
              Legacy{" "}
              <code className="rounded-md bg-cream/70 px-1 py-0.5 font-dm-mono text-[0.92em] text-ink">
                ?stops=...&amp;title=...&amp;theme=...&amp;speed=...
              </code>{" "}
              links are still accepted when opened directly or pasted into Share / import. They only
              stored stops, title, theme, and speed: pace is derived from speed, export settings
              default to 1080p / 30 fps, and custom labels/dates are preserved.
            </p>
            <p className="mt-3 text-[12px] leading-snug font-extrabold text-ink">
              New links should always use <code className="font-dm-mono text-[0.95em]">?trip=</code>
              .
            </p>
          </aside>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
