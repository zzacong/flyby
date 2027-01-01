// Quick still renderer for checking stage layouts:
//   node scripts/preview.mjs howto-land 0.4,1.6,2.4,3.6,5.2,9.4
import { chromium } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import { MARKETING } from "./lib/targets.mjs";
import { openStage, renderFrame, startServer, writeData } from "./lib/stage.mjs";

const [targetName, timesArg] = process.argv.slice(2);
if (!targetName || !timesArg) {
  console.error("usage: node scripts/preview.mjs <target> <t1,t2,...>");
  process.exit(1);
}
const times = timesArg.split(",").map(Number);
const outDir = path.join(MARKETING, "out/previews");
await fs.mkdir(outDir, { recursive: true });
await writeData();
const { server, url } = await startServer();
const browser = await chromium.launch({
  headless: true,
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const { ctx, page } = await openStage(browser, targetName, url);
const started = Date.now();
for (const t of times) {
  await renderFrame(page, t);
  const file = path.join(outDir, `${targetName}_${t.toFixed(2).padStart(5, "0")}.png`);
  await page.screenshot({ path: file });
  console.log(path.relative(MARKETING, file));
}
console.log(`done in ${((Date.now() - started) / 1000).toFixed(1)}s`);
await ctx.close();
await browser.close();
server.close();
