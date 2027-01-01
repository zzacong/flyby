import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { LOCATIONS, displayPlace } from "../src/data/locations.ts";

const outputPath = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "places.json");

const entries = LOCATIONS.map((location) => ({
  id: location.id,
  place: displayPlace(location),
  name: location.name,
  country: location.country,
  countryCode: location.countryCode,
  isCity: location.isCity,
  lat: location.lat,
  lng: location.lng,
  ...(location.aliases && location.aliases.length > 0 ? { aliases: location.aliases } : {}),
}));

const next = `[\n${entries.map((entry) => JSON.stringify(entry)).join(",\n")}\n]\n`;
const check = process.argv.includes("--check");

if (check) {
  let current = "";
  try {
    current = readFileSync(outputPath, "utf8");
  } catch {
    // Missing generated file is stale by definition.
  }
  if (current !== next) {
    console.error("public/places.json is stale. Run `pnpm places` to regenerate it.");
    process.exitCode = 1;
  } else {
    console.log(`public/places.json is up to date (${entries.length} places).`);
  }
} else {
  writeFileSync(outputPath, next);
  console.log(
    `Wrote public/places.json (${entries.length} places, ${(next.length / 1024).toFixed(0)} KB).`,
  );
}
