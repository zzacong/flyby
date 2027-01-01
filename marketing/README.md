# Flyby marketing videos

Four cuts, rendered frame-by-frame from the real Flyby app — 14-second how-to explainers and 10-second hype montages. Only the README GIF is committed; the MP4s are generated locally into `out/` and gitignored:

| Cut | 16:9 · 1920×1080 | 9:16 · 1080×1920 | Audio |
| --- | --- | --- | --- |
| **How-to** | `out/flyby-howto-16x9.mp4` | `out/flyby-howto-9x16.mp4` | Silent, burned-in captions |
| **Hype** | `out/flyby-hype-16x9.mp4` | `out/flyby-hype-9x16.mp4` | Original 120 BPM music bed |
| **README GIF** | [`out/flyby-howto-16x9.gif`](out/flyby-howto-16x9.gif) | — | Silent |

## How it's made

- **`scripts/capture.mjs`** drives the running app with Playwright: it seeds a 5-stop "Asia Tour" trip (Bangkok → Seoul → Hong Kong → New Delhi → Shanghai), adds Shanghai through the real search UI, switches to Night, captures a paused, scrubbed playback sequence from the real studio, exports the reel through the real export button (capturing progress states and the saved toast), and saves the exported MP4s. The exported night reel (and daylight variant) is real app output, not a mockup.
- **`scripts/extract-reel.mjs`** slices the exported reels into JPEG frame ranges and stop-card stills used as footage on the compositing stage.
- **`scripts/make-music.mjs`** synthesises the 10s music bed from oscillators and noise in Node — no samples and no third-party audio, so there are no licences to track.
- **`stage/`** is a deterministic HTML/CSS/JS compositor. `renderAt(t)` is a pure function of time: camera moves, cursor paths, kinetic type, captions and exact reel frames are all derived from `t`. Playwright screenshots every 1/30s frame at the target resolution, then ffmpeg encodes H.264 (and AAC for the hype cuts).
- **`scripts/render.mjs`** renders all four cuts plus the README GIF.

The how-to cuts are silent by design (autoplay-safe, captions burned in) and run 14s; each target declares its own duration in `scripts/lib/targets.mjs`. The hype cuts run 10s and are beat-cut at 120 BPM — cuts land on the half-second grid and the music's drop, whooshes and final hit line up with the edit.

## Regenerate

From the repo root, start the app first:

```sh
pnpm dev
```

Then in another terminal:

```sh
cd marketing
pnpm install
pnpm all
```

Individual steps:

```sh
pnpm capture     # real app states, playback frames, real export + reels -> assets/
pnpm extract     # reel frames + stop stills -> assets/reel_frames/
pnpm music       # synthesised music bed -> assets/audio/flyby-hype.wav
pnpm render      # all four cuts + README gif -> out/
pnpm render hype-port            # just one cut
pnpm render --gif-only           # rebuild only the README gif
pnpm preview howto-land 0.5,2.2,5.4,9.4   # quick still checks -> out/previews/
```

`FLYBY_URL` overrides the app URL (default `http://localhost:3000/`).

## Notes

- The app is captured at 2× device pixel ratio for UI stills so the 16:9 camera pushes stay sharp at 1080p. Portrait capture is 540×960 CSS at 2× = 1080×1920.
- The how-to playback uses real scrubbed studio frames; the pause glyph is drawn over the baked paused play icon so the control reads as "playing" while the globe, timer, scrubber and active stop row animate.
- The music bed is original synthesis (D major, 120 BPM, 10.0s). Hype cuts carry an AAC stereo track; how-to cuts have no audio stream.
- `scripts/capture.mjs` injects CSS to hide the TanStack Devtools floating button and panel while capturing, so devtools chrome never appears in the videos.
- Only `out/flyby-howto-16x9.gif` is committed. `out/*.mp4` is gitignored so the video binaries don't bloat git history.
- Stills use the app's own bundled Bricolage Grotesque and DM Mono fonts from the repo's `node_modules`.
- The 9:16 cuts keep captions and key copy inside the central safe area, but social apps' UI chrome varies — check placement in the target app before posting.
