# GLOSSARY.md

Domain vocabulary used across Flyby's engine, store, and UI.

- **Stop (`TripStop`)**: One ordered destination in the user's itinerary—either a city or a country—carrying coordinates, flag, ISO codes, and optional `month`/`year` display labels. Route playback always follows list order regardless of dates.
- **Home city**: Optional base location alongside the destination list. When set, playback starts at home and returns there after each destination whose per-stop round trip is enabled.
- **Per-stop round trip (`TripStop.roundTrip`)**: Toggle on each destination (default on) controlling whether the flight returns to the home city after that stop or continues straight to the next one.
- **Route plan**: The playback stop sequence produced from destinations + home city + per-stop round trip flags. Playback stop indices can include repeated home waypoints, so UI destination rows map through the route plan instead of assuming matching indices.
- **Travel mode / Stop transport (`StopTransport`)**: Per-stop vehicle used to arrive at the stop and parked there during its pause—`"plane"` (default, the 3D airliner travels the arc and parks at the stop), `"car"`, or `"train"` (a crisp camera-facing car/train icon replaces the moving airliner along the same arc and at the parked stop). The route-level **All stops** control applies one mode to every stop at once, the picker can also apply its selection to all stops, a new stop inherits the previous stop's mode, and each stop's circular badge overrides its own mode. Stop pins remain normal glow + core markers regardless of transport; stops missing or carrying an invalid value fall back to `"plane"`.
- **Leg**: A single journey between consecutive stops (`stops[i]` → `stops[i + 1]`), following the elevated great-circle (slerp) arc.
- **Timeline (`TripTimeline`)**: The deterministic sequence of segments computed by `buildTimeline(stops, pace)`. Total duration is dynamic and scales with stop count, leg distances, and pace.
- **Phase (`TimelinePhase`)**:
  - `stop` — Zoomed-in pause on a stop showing the city pill, country + flag, optional time, and arrival distance callout. Stops between two close legs hold the closer leg's zoomed-in camera distance instead of pulling back to standard stop framing.
  - `flight` — The active vehicle (airliner or travel-mode icon) travels along a leg while the glowing trail draws behind it and the camera zooms to a distance suited to the leg length, then returns to the stop framing. Short legs use a held close-up plateau; adjacent close legs share that zoom across the intervening stop.
  - `outro` — Orbital pull-back framing all visited countries and completed trails alongside trip summary stats.
  - `empty` — No stops in the itinerary.
- **Look (`ThemeMode`)**: Globe visual theme—`"daylight"` (NASA Blue Marble) or `"night"` (NASA Black Marble city lights).
- **Earth texture quality (`EarthTextureQuality`)**: `low` is the 2K map shown first in preview; `sharp` is the device-selected preview tier (4K or 8K for previews; 8K for 1080p exports, 12K daylight / 13K night for 1440p exports). Previews start low and upgrade in the background; exports load their target tier directly. Data-saver mode stays at 2K and very low-memory devices cap previews at 4K.
- **Close-up map detail**: Fade-in layer active when the camera zooms inside the standard stop distance. It blends object-space micro-detail, a locally rasterized `world-atlas` 10m land/border overlay (red = land, green = country border), and the current theme's border tint over the satellite map, while fading out the coarse global visited-country highlight overlay.
- **Pace (`PaceMode`)**: Global playback speed multiplier—`"snappy"`, `"normal"`, or `"cinematic"`.
- **Highlight layer**: The concentric transparent sphere (`CanvasTexture`) in `GlobeRenderer` that paints visited country polygons from `world-atlas` 50m TopoJSON.
- **ISO numeric (`isoNumeric`)**: Zero-padded 3-digit ISO 3166-1 numeric code (e.g. `"392"` for Japan) linking a `LocationOption`/`TripStop` to its `world-atlas` polygon.
- **Safe zone**: Preview-only dashed guides marking Instagram Reels top (14%), bottom (24%), and right-side (16%) UI chrome. Never baked into exported video.
- **Deterministic export**: Offline frame-by-frame encoding (`1080×1920` or `1440×2560`, 30 or 60 fps) via WebCodecs + `mp4-muxer` that steps `t` explicitly rather than recording in real time.
