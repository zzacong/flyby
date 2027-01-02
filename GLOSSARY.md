# GLOSSARY.md

Domain vocabulary used across Flyby's engine, store, and UI.

- **Stop (`TripStop`)**: One ordered destination in the user's itinerary—either a city or a country—carrying coordinates, flag, ISO codes, and optional `month`/`year` display labels. Route playback always follows list order regardless of dates.
- **Home city**: Optional base location alongside the destination list. When set, playback starts at home and returns there after each destination whose per-stop round trip is enabled.
- **Per-stop round trip (`TripStop.roundTrip`)**: Toggle on each destination (default on) controlling whether the flight returns to the home city after that stop or continues straight to the next one.
- **Route plan**: The playback stop sequence produced from destinations + home city + per-stop round trip flags. Playback stop indices can include repeated home waypoints, so UI destination rows map through the route plan instead of assuming matching indices.
- **Leg**: A single flight between consecutive stops (`stops[i]` → `stops[i + 1]`), following the elevated great-circle (slerp) arc.
- **Timeline (`TripTimeline`)**: The deterministic sequence of segments computed by `buildTimeline(stops, pace)`. Total duration is dynamic and scales with stop count, leg distances, and pace.
- **Phase (`TimelinePhase`)**:
  - `stop` — Zoomed-in pause on a stop showing the city pill, country + flag, optional time, and arrival distance callout.
  - `flight` — Plane travels along a leg while the glowing trail draws behind it and the camera smoothly zooms out then back in.
  - `outro` — Orbital pull-back framing all visited countries and completed trails alongside trip summary stats.
  - `empty` — No stops in the itinerary.
- **Look (`ThemeMode`)**: Globe visual theme—`"daylight"` (NASA Blue Marble) or `"night"` (NASA Black Marble city lights).
- **Pace (`PaceMode`)**: Global playback speed multiplier—`"snappy"`, `"normal"`, or `"cinematic"`.
- **Highlight layer**: The concentric transparent sphere (`CanvasTexture`) in `GlobeRenderer` that paints visited country polygons from `world-atlas` 50m TopoJSON.
- **ISO numeric (`isoNumeric`)**: Zero-padded 3-digit ISO 3166-1 numeric code (e.g. `"392"` for Japan) linking a `LocationOption`/`TripStop` to its `world-atlas` polygon.
- **Safe zone**: Preview-only dashed guides marking Instagram Reels top (14%), bottom (24%), and right-side (16%) UI chrome. Never baked into exported video.
- **Deterministic export**: Offline frame-by-frame encoding (`1080×1920` or `1440×2560`, 30 or 60 fps) via WebCodecs + `mp4-muxer` that steps `t` explicitly rather than recording in real time.
