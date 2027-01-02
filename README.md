# Flyby

A free, browser-based **travel reel maker** that turns your trip into an **Instagram Reel-ready 9:16 travel video** on a 3D satellite Earth globe.

Add your ordered list of countries and cities (with optional month/year labels), edit the ending title card, preview the animated travel reel live, and export a smooth `1080×1920` H.264 `.mp4` directly in your browser—no account, no backend, and no server rendering fees.

## See it in action

<img src="marketing/out/flyby-howto-16x9.gif" alt="Flyby how-to: add your stops, pick a look, watch your trip fly, and export a 9:16 MP4" width="100%" />

The 14-second silent how-to above and a 10-second hype montage — in both 16:9 and 9:16 — are rendered from the live app with the scripts in [`marketing/`](marketing/README.md). Run `pnpm render` there to generate the MP4s.

## Features

- **Realistic 3D Satellite Globe (Daylight & Night)**: Locally bundled NASA Blue Marble and Black Marble textures served in device-aware tiers—previews show a 2K map immediately while a 4K/8K map sharpens in the background; 1080p exports use the 8K map and 1440p exports load a 12K daylight or 13K night tier. Crisp close-up vector coastlines and borders come from locally bundled `world-atlas` 10m data loaded on demand, plus Fresnel atmospheric glow.
- **Visited Country Highlighting**: Highlights each visited country as a glowing filled polygon using `world-atlas` 50m TopoJSON.
- **Dynamic Camera & Route Choreography**: Zooms in closely on each stop pause (displaying the city pill, leg distance, country flag, and optional month/year), holds a tight close-up across nearby car/train hops, zooms out to orbital altitude while tracking the selected vehicle along a progressively drawn great-circle trail, and pulls back for an outro summary.
- **Per-Stop Travel Modes**: Planes, cars, or trains per stop, with an **All stops** switch and an apply-to-all option inside the picker; new stops inherit the previous stop's mode.
- **Dynamic Video Duration**: Video length automatically scales to your route length and selected pace (**Snappy**, **Normal**, or **Cinematic**).
- **Home City & Per-Stop Round Trips**: Set a home city to fly out from, then toggle round-trip back home on or off for each destination (for example Penang → Melbourne → Penang → Tokyo → Penang). Turn a stop's toggle off to continue straight from it to the next stop.
- **Offline Location Autocomplete**: Bundled index of 224 countries and 1,649 major world cities—instant search with zero geocoding API keys.
- **Client-Side 9:16 MP4 Export**: Deterministic frame-by-frame `1080×1920` or `1440×2560` H.264 `.mp4` encoding at 30 or 60 fps via WebCodecs (`VideoEncoder`) + `mp4-muxer`, with an automatic `MediaRecorder` fallback.
- **Editable Ending Title**: The trip heading is an inline-editable field; whatever you type becomes the title card on your reel's ending scene and the trip label on each stop.
- **Local Persistence & Shareable Links**: Trip title, stops, travel modes, look, and pace auto-save to `localStorage` (`flyby-trip-v1`) and sync to the URL query string, so sharing the link prefills the same itinerary and vehicles.

## Getting Started

Requires Node.js and [pnpm](https://pnpm.io/).

```sh
pnpm install
pnpm dev
```

### Scripts

```sh
pnpm dev      # Start local Vite dev server
pnpm build    # Type-check and build production static bundle
pnpm preview  # Preview the production build locally
pnpm lint     # Lint with Oxlint
pnpm fmt      # Format with Oxfmt
```

## Architecture

Flyby is a client-side React + TypeScript + Three.js app built around a **deterministic timeline**:

1. **Timeline Engine (`src/engine/timeline.ts`)** — Pure functions (`buildTimeline`, `evaluateTimeline`) compute great-circle paths, dynamic segment durations, camera zoom-in/zoom-out poses, and vehicle transforms for any timestamp `t`.
2. **3D Globe & 2D HUD (`src/engine/globeRenderer.ts`, `src/engine/hudRenderer.ts`)** — Three.js renders the Earth, visited-country highlight texture, progressive route tubes, and travel-mode vehicle; a proportional 2D Canvas layer composites crisp titles, stop pills, flags, and outro stats on top.
3. **Offline MP4 Exporter (`src/engine/videoExporter.ts`)** — Steps the exact same renderer frame-by-frame at `1080×1920` or `1440×2560`, at a selectable 30 or 60 fps (default 30 fps), so exported videos never drop frames, regardless of device speed.
4. **Studio UI (`src/components/*`, `src/store/useTripStore.ts`)** — Poster-style workspace with a compact route editor, live reel preview, and export controls, backed by Zustand with `localStorage` persistence.

## Sharing & agent links

A trip can be shared as a URL (`/?trip=<base64url(JSON)>`) or as raw JSON. Opening a share link loads the full trip — title, stops, look, pace, and export settings — into the studio.

```json
{
  "v": 1,
  "title": "Iberian Summer",
  "theme": "night",
  "pace": "snappy",
  "fps": 60,
  "resolution": "1080p",
  "stops": [
    { "place": "Lisbon, Portugal", "month": 3, "year": 2026 },
    { "place": "Seville, Spain" },
    "country:jp"
  ]
}
```

- `place` accepts a label (`"Lisbon, Portugal"`), a name or alias when unambiguous, or an id (`"city:pt:lisbon"`, `"country:jp"`). Ambiguous names must include the country (for example `"Granada, Spain"` instead of `"Granada"`).
- Stops can be plain place strings or objects with optional `month` (1–12), `year`, and `roundTrip`.
- `title`, `theme`, `pace`, `fps`, `resolution`, and `home` are optional. `speedScale` overrides the pace preset (0.5–4). `home` is a place string for the home city. Each stop's `roundTrip` defaults to `true` and flies back to `home` after that stop; set `"roundTrip": false` on a stop to continue straight from it to the next stop.
- `public/places.json` is the bundled place index (id, label, country, coordinates, aliases). Run `pnpm places` after changing `src/data/locations.ts`; the production build fails if the index is stale.
- Opening a share link loads the trip into the studio and clears the link params from the address bar. Later edits stay in this browser's `localStorage`; use **Copy link** or **Share / import** to get a fresh `?trip=` link for the current trip.
- Older `?stops=...&title=...&theme=...&speed=...` links still open and can be pasted into the import box. That format did not store pace, FPS, or resolution, so those settings use defaults.
- In the app, **Share / import** copies the share link or JSON, or loads pasted JSON and links.
- The **Copy the prompt** banner in the studio copies a self-contained prompt for ChatGPT, Claude, or other agents. Full docs, the spec table, and a worked example live at `/agents`; `public/llms.txt` is the plain-text entry point for AI clients, and `public/places.json` is the bundled place index.

## Browser Support

- **MP4 Export (WebCodecs H.264)**: Chrome, Edge, Brave, Arc, and Safari 16.4+ (including iOS Safari).
- **Fallback**: Browsers without WebCodecs H.264 automatically fall back to `MediaRecorder`.

## Deployment

All textures, map polygons, location data, and video encoding run locally in the browser. `pnpm build` builds the TanStack Start app with Nitro into `.output/`, and the included `vercel.json` pins framework detection to TanStack Start. Import the repo into Vercel to deploy it, or deploy the built `.output/` directory to another Nitro-compatible host.

## License

[MIT](LICENSE) © zzacong
