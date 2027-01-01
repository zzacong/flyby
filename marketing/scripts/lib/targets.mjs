import path from "node:path";
import { fileURLToPath } from "node:url";

export const MARKETING = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const REPO = path.resolve(MARKETING, "..");
export const ASSETS = path.join(MARKETING, "assets");

export const FPS = 30;

export const TARGETS = {
  "howto-land": {
    mode: "howto",
    layout: "land",
    width: 1920,
    height: 1080,
    duration: 14,
    output: "flyby-howto-16x9.mp4",
    audio: false,
  },
  "howto-port": {
    mode: "howto",
    layout: "port",
    width: 1080,
    height: 1920,
    duration: 14,
    output: "flyby-howto-9x16.mp4",
    audio: false,
  },
  "hype-land": {
    mode: "hype",
    layout: "land",
    width: 1920,
    height: 1080,
    duration: 10,
    output: "flyby-hype-16x9.mp4",
    audio: true,
  },
  "hype-port": {
    mode: "hype",
    layout: "port",
    width: 1080,
    height: 1920,
    duration: 10,
    output: "flyby-hype-9x16.mp4",
    audio: true,
  },
};

// Frame ranges extracted from the app's real exported reels (30 fps).
export const CLIPS = {
  night_flight: { start: 1.0, count: 78 },
  night_west: { start: 4.2, count: 69 },
  night_outro: { start: 14.2, count: 60 },
  day_flight: { start: 1.0, count: 36 },
};

export const STOP_FRAMES = {
  bangkok: "reel_frames/stop_bangkok.png",
  seoul: "reel_frames/stop_seoul.png",
  hongkong: "reel_frames/stop_hongkong.png",
  newdelhi: "reel_frames/stop_newdelhi.png",
  shanghai: "reel_frames/stop_shanghai.png",
};
