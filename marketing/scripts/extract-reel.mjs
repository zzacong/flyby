// Extracts the reel clip frame ranges and stop-card stills used by the stage.
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { ASSETS, CLIPS, MARKETING, STOP_FRAMES } from "./lib/targets.mjs";

const REELS = {
  night: "reel/world-tour-night.mp4",
  day: "reel/world-tour-day.mp4",
};

const CLIP_SOURCE = {
  night_flight: "night",
  night_west: "night",
  night_outro: "night",
  day_flight: "day",
};

const STOP_TIMES = {
  bangkok: [0.35, "night"],
  seoul: [3.65, "night"],
  hongkong: [6.75, "night"],
  newdelhi: [10.0, "night"],
  shanghai: [13.35, "night"],
};

function ffmpeg(args) {
  const result = spawnSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", ...args], {
    stdio: "inherit",
  });
  if (result.status !== 0) throw new Error(`ffmpeg exited with ${result.status}`);
}

async function main() {
  for (const [name, clip] of Object.entries(CLIPS)) {
    const dir = path.join(ASSETS, "reel_frames", name);
    await fs.rm(dir, { recursive: true, force: true });
    await fs.mkdir(dir, { recursive: true });
    const src = path.join(ASSETS, REELS[CLIP_SOURCE[name]]);
    const start = (clip.start - 0.0005).toFixed(4);
    ffmpeg([
      "-ss",
      start,
      "-i",
      src,
      "-t",
      ((clip.count + 1) / 30).toFixed(4),
      "-fps_mode",
      "passthrough",
      "-q:v",
      "2",
      path.join(dir, "f_%03d.jpg"),
    ]);
    const files = await fs.readdir(dir);
    if (files.length < clip.count) {
      throw new Error(`${name}: expected ${clip.count} frames, got ${files.length}`);
    }
    // Trim any rounding tail frames beyond the declared range.
    for (const extra of files.slice(clip.count)) {
      await fs.rm(path.join(dir, extra), { force: true });
    }
    console.log(`clip ${name}: ${clip.count} frames`);
  }

  for (const [key, rel] of Object.entries(STOP_FRAMES)) {
    const [time, theme] = STOP_TIMES[key];
    const out = path.join(ASSETS, rel);
    await fs.mkdir(path.dirname(out), { recursive: true });
    ffmpeg([
      "-ss",
      String(time),
      "-i",
      path.join(ASSETS, REELS[theme]),
      "-frames:v",
      "1",
      out,
    ]);
    console.log(`still ${key}`);
  }
  console.log(`reel frames ready in ${path.relative(MARKETING, path.join(ASSETS, "reel_frames"))}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
