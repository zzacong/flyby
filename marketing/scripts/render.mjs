// Renders the deterministic stage frame-by-frame and encodes the final MP4s.
//   node scripts/render.mjs                 # all four cuts + README gif
//   node scripts/render.mjs howto-land      # one target
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { ASSETS, FPS, MARKETING, TARGETS } from "./lib/targets.mjs";
import { openStage, renderFrame, startServer, writeData } from "./lib/stage.mjs";

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const requested = args.filter((a) => !a.startsWith("--"));
const targetNames = requested.length > 0 ? requested : Object.keys(TARGETS);
const keepFrames = flags.has("--keep-frames");
const makeGif = !flags.has("--no-gif");

function run(cmd, cmdArgs, label) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, cmdArgs, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${label} failed (${code}):\n${stderr}`));
    });
  });
}

async function encodeTarget(targetName, target) {
  const framesDir = path.join(MARKETING, ".frames", targetName);
  await fs.rm(framesDir, { recursive: true, force: true });
  await fs.mkdir(framesDir, { recursive: true });

  const { server, url } = await startServer();
  const browser = await chromium.launch({
    headless: true,
    args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
  });
  const { ctx, page } = await openStage(browser, targetName, url);
  const totalFrames = target.duration * FPS;
  const started = Date.now();
  for (let f = 0; f < totalFrames; f++) {
    await renderFrame(page, f / FPS);
    await page.screenshot({
      path: path.join(framesDir, `f_${String(f).padStart(4, "0")}.png`),
      type: "png",
    });
    if (f % 60 === 0) {
      const elapsed = ((Date.now() - started) / 1000).toFixed(1);
      console.log(`[${targetName}] frame ${f}/${totalFrames} (${elapsed}s)`);
    }
  }
  await ctx.close();
  await browser.close();
  server.close();

  const outFile = path.join(MARKETING, "out", target.output);
  await fs.mkdir(path.dirname(outFile), { recursive: true });
  const ffmpegArgs = [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-framerate",
    String(FPS),
    "-i",
    path.join(framesDir, "f_%04d.png"),
  ];
  if (target.audio) {
    ffmpegArgs.push("-i", path.join(ASSETS, "audio/flyby-hype.wav"));
  }
  ffmpegArgs.push(
    "-c:v",
    "libx264",
    "-preset",
    "slow",
    "-crf",
    "16",
    "-pix_fmt",
    "yuv420p",
    "-profile:v",
    "high",
    "-level",
    "4.2",
    "-movflags",
    "+faststart",
  );
  if (target.audio) {
    ffmpegArgs.push("-c:a", "aac", "-b:a", "192k", "-ar", "44100", "-shortest");
  }
  ffmpegArgs.push("-t", String(target.duration), outFile);
  await run("ffmpeg", ffmpegArgs, `ffmpeg ${targetName}`);
  if (!keepFrames) await fs.rm(framesDir, { recursive: true, force: true });
  const stat = await fs.stat(outFile);
  console.log(
    `[${targetName}] wrote ${path.relative(MARKETING, outFile)} (${(stat.size / 1024 / 1024).toFixed(1)} MB) in ${((Date.now() - started) / 1000).toFixed(1)}s`,
  );
}

async function makeReadmeGif() {
  const source = path.join(MARKETING, "out", TARGETS["howto-land"].output);
  const out = path.join(MARKETING, "out", "flyby-howto-16x9.gif");
  const filter = [
    "fps=10",
    "scale=900:-1:flags=lanczos",
    "split[a][b]",
    "[a]palettegen=max_colors=160:stats_mode=diff[p]",
    "[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle",
  ].join(",");
  await run(
    "ffmpeg",
    ["-y", "-hide_banner", "-loglevel", "error", "-i", source, "-filter_complex", filter, "-loop", "0", out],
    "gif",
  );
  const stat = await fs.stat(out);
  console.log(`[gif] wrote ${path.relative(MARKETING, out)} (${(stat.size / 1024 / 1024).toFixed(1)} MB)`);
}

async function main() {
  for (const name of targetNames) {
    if (!TARGETS[name]) throw new Error(`unknown target ${name}`);
  }
  await writeData();
  if (flags.has("--gif-only")) {
    await makeReadmeGif();
    return;
  }
  for (const name of targetNames) {
    await encodeTarget(name, TARGETS[name]);
  }
  if (makeGif && targetNames.includes("howto-land")) {
    await makeReadmeGif();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
