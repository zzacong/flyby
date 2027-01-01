import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { ASSETS, CLIPS, FPS, MARKETING, REPO, STOP_FRAMES, TARGETS } from "./targets.mjs";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".mp4": "video/mp4",
  ".wav": "audio/wav",
};

export async function writeData() {
  const meta = JSON.parse(await fs.readFile(path.join(ASSETS, "meta.json"), "utf8"));
  const data = { meta, fps: FPS, clips: CLIPS, stops: STOP_FRAMES, siteUrl: "flyby.zzacong.com" };
  await fs.writeFile(
    path.join(MARKETING, "stage/data.js"),
    `window.__FLYBY_DATA__ = ${JSON.stringify(data)};\n`,
  );
  return data;
}

export async function startServer() {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const rel = decodeURIComponent(url.pathname);
      const filePath = path.resolve(REPO, `.${rel}`);
      if (!filePath.startsWith(REPO + path.sep)) {
        res.writeHead(403).end();
        return;
      }
      const body = await fs.readFile(filePath);
      res.writeHead(200, {
        "Content-Type": MIME[path.extname(filePath).toLowerCase()] ?? "application/octet-stream",
        "Cache-Control": "no-store",
      });
      res.end(body);
    } catch {
      res.writeHead(404).end("not found");
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return { server, port, url: `http://127.0.0.1:${port}` };
}

export async function openStage(browser, targetName, baseUrl) {
  const target = TARGETS[targetName];
  if (!target) throw new Error(`unknown target ${targetName}`);
  const ctx = await browser.newContext({
    viewport: { width: target.width, height: target.height },
    deviceScaleFactor: 1,
  });
  const page = await ctx.newPage();
  page.on("pageerror", (error) => console.error(`[${targetName}] pageerror:`, error.message));
  page.on("console", (message) => {
    if (message.type() === "error") console.error(`[${targetName}] console:`, message.text());
  });
  await page.goto(`${baseUrl}/marketing/stage/index.html?mode=${target.mode}&layout=${target.layout}`, {
    waitUntil: "load",
  });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  return { ctx, page, target };
}

export async function renderFrame(page, t) {
  await page.evaluate(async (time) => {
    await window.renderAt(time);
  }, t);
}
