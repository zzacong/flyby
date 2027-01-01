// Captures real app UI states, deterministic playback frames, a real export run,
// and the exported reels used as footage for the marketing videos.
import { chromium } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ASSETS = path.join(ROOT, "assets");
const APP_URL = process.env.FLYBY_URL ?? "http://localhost:3000/";
const PLAY_SECONDS = 2.7;
const FPS = 30;

const DEMO_STOPS = [
  ["Bangkok", 5, 2026],
  ["Seoul", 6, 2026],
  ["Hong Kong", 7, 2026],
  ["New Delhi", 8, 2026],
  ["Shanghai", 9, 2026],
];

async function main() {
  for (const dir of ["", "land", "port", "reel", "export_land", "export_port"]) {
    await fs.mkdir(path.join(ASSETS, dir), { recursive: true });
  }
  const browser = await chromium.launch({
    headless: true,
    args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
  });
  const meta = { stops: DEMO_STOPS, fps: FPS, playFrames: Math.round(PLAY_SECONDS * FPS) };

  meta.land = await captureLandscape(browser);
  meta.port = await capturePortrait(browser);
  await fs.writeFile(path.join(ASSETS, "meta.json"), JSON.stringify(meta, null, 2));
  await browser.close();
  console.log("capture complete");
}

async function seed(page, count, theme) {
  await page.evaluate(
    async ({ stops, count, theme }) => {
      const { useTripStore } = await import("/src/store/useTripStore.ts");
      const { LOCATIONS } = await import("/src/data/locations.ts");
      const built = stops.slice(0, count).map(([name, month, year], i) => {
        const l = LOCATIONS.find((l) => l.name === name && l.isCity);
        if (!l) throw new Error(`missing location ${name}`);
        return {
          id: `stop-${i}`,
          name: l.name,
          country: l.country,
          countryCode: l.countryCode,
          isoNumeric: l.isoNumeric,
          flag: l.flag,
          lat: l.lat,
          lng: l.lng,
          isCity: l.isCity,
          month,
          year,
        };
      });
      useTripStore.setState({
        title: "Asia Tour",
        stops: built,
        theme,
        pace: "normal",
        speedScale: 1,
        exportResolution: "1080p",
        exportFps: 30,
      });
    },
    { stops: DEMO_STOPS, count, theme },
  );
}

async function measure(page) {
  return page.evaluate(() => {
    const box = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        x: +(r.x + scrollX).toFixed(2),
        y: +(r.y + scrollY).toFixed(2),
        w: +r.width.toFixed(2),
        h: +r.height.toFixed(2),
        cx: +(r.x + scrollX + r.width / 2).toFixed(2),
        cy: +(r.y + scrollY + r.height / 2).toFixed(2),
      };
    };
    const btn = (txt) =>
      [...document.querySelectorAll("button")].find((el) =>
        el.textContent.replace(/\s+/g, " ").trim().includes(txt),
      ) ?? null;
    const input = document.querySelector('input[aria-label="Add a destination"]');
    return {
      scrollH: document.documentElement.scrollHeight,
      viewportW: window.innerWidth,
      viewportH: window.innerHeight,
      input: box(input),
      inputPill: box(input?.parentElement),
      night: box(btn("Night")),
      day: box(btn("Daylight")),
      play: box(
        document.querySelector(
          'button[aria-label="Play reel preview"], button[aria-label="Pause reel preview"]',
        ),
      ),
      exportBtn: box(btn("Export 9:16 MP4")),
      preview: box(document.querySelector('[class*="aspect-9/16"]')),
      rows: [...document.querySelectorAll('ul[aria-label="Destination list"] > li')].map(box),
      panel: box(document.querySelector("[data-destination-panel]")),
      options: [...document.querySelectorAll('[role="option"]')].map(box),
      progress: box(document.querySelector('[role="progressbar"]')),
      title: box(document.querySelector("#trip-video-title")),
    };
  });
}

async function scrub(page, t) {
  await page.evaluate((v) => {
    const el = document.querySelector('input[aria-label="Scrub reel timeline"]');
    if (!el) throw new Error("scrubber not found");
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(el, String(v));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, t);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await page.waitForTimeout(40);
}

async function typeQuery(page, text, delay = 110) {
  await page.keyboard.type(text, { delay });
}

async function hideDevtools(page) {
  await page.addStyleTag({
    content: 'button[data-tsd-control], #tanstack_devtools { display: none !important; }',
  });
}

async function runExportWithCapture(page, { outDir, prefix, finalPath, savePath }) {
  await fs.mkdir(outDir, { recursive: true });
  const downloadPromise = page.waitForEvent("download", { timeout: 180000 });
  let downloaded = false;
  let download = null;
  downloadPromise.then((d) => {
    download = d;
    downloaded = true;
  });

  await page.getByRole("button", { name: /Export 9:16 MP4/ }).click();
  const bar = page.locator('[role="progressbar"][aria-label="Export progress"]');
  await bar.waitFor({ state: "attached", timeout: 8000 });

  const states = [];
  let lastPct = -99;
  const started = Date.now();
  while (!downloaded && Date.now() - started < 170000) {
    const count = await bar.count().catch(() => 0);
    if (count > 0) {
      const raw = await bar.getAttribute("aria-valuenow").catch(() => null);
      const pct = raw === null ? NaN : Number(raw);
      if (Number.isFinite(pct) && (lastPct < 0 || pct - lastPct >= 5 || pct >= 99)) {
        const file = path.join(outDir, `${prefix}_${String(Math.round(pct)).padStart(3, "0")}.png`);
        await page.screenshot({ path: file });
        lastPct = pct;
        states.push({ pct: Math.round(pct), file: path.relative(ASSETS, file) });
      }
    }
    await page.waitForTimeout(25);
  }
  if (!download) download = await downloadPromise;
  await download.saveAs(savePath);
  await page.waitForTimeout(180);
  await page.screenshot({ path: finalPath });
  return states;
}

async function captureLandscape(browser) {
  console.log("landscape: start");
  const ctx = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    acceptDownloads: true,
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("pageerror:", e.message));
  await page.goto(APP_URL, { waitUntil: "networkidle" });
  await hideDevtools(page);
  await seed(page, 4, "daylight");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1600);

  const out = { boxes: {} };
  await page.screenshot({ path: path.join(ASSETS, "land/4_day.png") });
  out.measure4 = await measure(page);

  // Step 1: add Shanghai through the real UI.
  const input = page.locator('input[aria-label="Add a destination"]');
  await input.click();
  await typeQuery(page, "S");
  await page.waitForTimeout(180);
  await page.screenshot({ path: path.join(ASSETS, "land/q1.png") });
  await typeQuery(page, "ha");
  await page.waitForTimeout(180);
  await page.screenshot({ path: path.join(ASSETS, "land/q3.png") });
  await typeQuery(page, "ng");
  await page.waitForTimeout(180);
  await page.screenshot({ path: path.join(ASSETS, "land/q6.png") });
  await typeQuery(page, "hai");
  await page.waitForTimeout(280);
  await page.screenshot({ path: path.join(ASSETS, "land/q8.png") });
  out.search = await measure(page);

  await page.keyboard.press("Enter");
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(ASSETS, "land/5_day.png") });
  out.measure5 = await measure(page);

  // Step 2: night look.
  await page.getByRole("button", { name: "Night", exact: true }).click();
  await page.waitForTimeout(650);
  await page.screenshot({ path: path.join(ASSETS, "land/5_night.png") });
  out.measureNight = await measure(page);

  // Step 3: deterministic scrub sequence (full UI stays in sync; stage draws the pause glyph).
  console.log("landscape: playback frames");
  const playDir = path.join(ASSETS, "play_land");
  await fs.mkdir(playDir, { recursive: true });
  for (let i = 0; i < Math.round(PLAY_SECONDS * FPS); i++) {
    await scrub(page, i / FPS);
    await page.screenshot({ path: path.join(playDir, `f_${String(i).padStart(3, "0")}.png`) });
    if (i % 20 === 0) console.log(`  frame ${i}`);
  }

  // Step 4: export with real progress captures, and save the actual reel.
  await scrub(page, 2.4);
  console.log("landscape: exporting night reel");
  out.exportStates = await runExportWithCapture(page, {
    outDir: path.join(ASSETS, "export_land"),
    prefix: "pct",
    finalPath: path.join(ASSETS, "land/exported.png"),
    savePath: path.join(ASSETS, "reel/world-tour-night.mp4"),
  });
  console.log(`  captured ${out.exportStates.length} progress states`);

  // Also export the daylight variant for the hype montage.
  await page.getByRole("button", { name: "Daylight", exact: true }).click();
  await page.waitForTimeout(600);
  console.log("landscape: exporting day reel");
  const dayDownload = page.waitForEvent("download", { timeout: 180000 });
  await page.getByRole("button", { name: /Export 9:16 MP4/ }).click();
  const dayFile = await dayDownload;
  await dayFile.saveAs(path.join(ASSETS, "reel/world-tour-day.mp4"));

  await ctx.close();
  console.log("landscape: done");
  return out;
}

async function capturePortrait(browser) {
  console.log("portrait: start");
  const ctx = await browser.newContext({
    viewport: { width: 540, height: 960 },
    deviceScaleFactor: 2,
    acceptDownloads: true,
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("pageerror:", e.message));
  await page.goto(APP_URL, { waitUntil: "networkidle" });
  await hideDevtools(page);
  await seed(page, 4, "daylight");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1600);

  const out = { boxes: {} };
  await page.screenshot({ path: path.join(ASSETS, "port/4_day.png"), fullPage: true });
  out.measure4 = await measure(page);

  const input = page.locator('input[aria-label="Add a destination"]');
  await input.click();
  await typeQuery(page, "S");
  await page.waitForTimeout(180);
  await page.screenshot({ path: path.join(ASSETS, "port/q1.png"), fullPage: true });
  await typeQuery(page, "ha");
  await page.waitForTimeout(180);
  await page.screenshot({ path: path.join(ASSETS, "port/q3.png"), fullPage: true });
  await typeQuery(page, "ng");
  await page.waitForTimeout(180);
  await page.screenshot({ path: path.join(ASSETS, "port/q6.png"), fullPage: true });
  await typeQuery(page, "hai");
  await page.waitForTimeout(280);
  await page.screenshot({ path: path.join(ASSETS, "port/q8.png"), fullPage: true });
  out.search = await measure(page);

  await page.keyboard.press("Enter");
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(ASSETS, "port/5_day.png"), fullPage: true });
  out.measure5 = await measure(page);

  // Night look, scrolled to the kit so the button is clickable.
  const scrollToBottom = async () => {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(250);
  };
  await scrollToBottom();
  await page.getByRole("button", { name: "Night", exact: true }).click();
  await page.waitForTimeout(650);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(ASSETS, "port/5_night.png"), fullPage: true });
  out.measureNight = await measure(page);
  out.scrollMax = await page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight,
  );

  // Playback frames at the bottom scroll position (preview + controls + kit visible).
  console.log("portrait: playback frames");
  await scrollToBottom();
  out.scrollMax = await page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight,
  );
  out.measureBottom = await measure(page);
  const playDir = path.join(ASSETS, "play_port");
  await fs.mkdir(playDir, { recursive: true });
  for (let i = 0; i < Math.round(PLAY_SECONDS * FPS); i++) {
    await scrub(page, i / FPS);
    await page.screenshot({ path: path.join(playDir, `f_${String(i).padStart(3, "0")}.png`) });
    if (i % 20 === 0) console.log(`  frame ${i}`);
  }

  // Export progress captures at the bottom scroll.
  await scrub(page, 2.4);
  console.log("portrait: exporting night reel");
  out.exportStates = await runExportWithCapture(page, {
    outDir: path.join(ASSETS, "export_port"),
    prefix: "pct",
    finalPath: path.join(ASSETS, "port/exported.png"),
    savePath: path.join(ASSETS, "reel/portrait-duplicate.mp4"),
  });
  console.log(`  captured ${out.exportStates.length} progress states`);
  await fs.rm(path.join(ASSETS, "reel/portrait-duplicate.mp4"), { force: true });

  await ctx.close();
  console.log("portrait: done");
  return out;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
