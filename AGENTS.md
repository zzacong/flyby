# AGENTS.md

Project-specific invariants for Flyby. Consult [GLOSSARY.md](GLOSSARY.md) when naming timeline phases, globe layers, or trip domain terms.

## Core Invariants

- **Single deterministic renderer**: Live preview (`PreviewStage.tsx`) and offline export (`videoExporter.ts`) both drive `evaluateTimeline(timeline, t)` → `GlobeRenderer.render()` + `renderHudOverlay()`. Keep all animation state pure functions of `t` so preview and exported MP4 frames stay pixel-aligned.
- **Zero-backend, zero-CORS assets**: Bundle all Earth textures (`public/textures/*`), TopoJSON borders (`world-atlas`), and location data (`src/data/locations.ts`) locally. Remote runtime textures taint the canvas and break WebCodecs export.
- **Sphere UV & ISO alignment**: `latLngToVec3` in `src/engine/timeline.ts` matches Three.js `SphereGeometry` equirectangular UVs, and every `LocationOption.isoNumeric` is a zero-padded 3-digit string matching `world-atlas/countries-50m.json` feature IDs. Preserve both when editing coordinates or locations.
- **Preview-only safe zones**: `showSafeZones` is ephemeral UI state. Always pass `showSafeZones: false` in `videoExporter.ts`.
- **Two looks only**: `ThemeMode` is strictly `"daylight" | "night"`.
- **DPR sync**: Whenever rendering the preview HUD canvas, keep `hudCanvas.width/height` synchronized with `size * pixelRatio()` before `ctx.setTransform(dpr, 0, 0, dpr, 0, 0)` so display/zoom DPR changes never scale-shift the overlay.
