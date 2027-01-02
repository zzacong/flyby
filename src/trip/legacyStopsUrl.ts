import { getLocationById } from "@/data/locations";
import {
  clampSpeedScale,
  DEFAULT_TRIP_TITLE,
  isStopTransport,
  type LocationOption,
  type StopTransport,
  type ThemeMode,
} from "@/types";

const STOPS_PARAM = "stops";
const MODES_PARAM = "modes";
const TITLE_PARAM = "title";
const THEME_PARAM = "theme";
const SPEED_PARAM = "speed";

export interface LegacyStopsTripStop {
  location: LocationOption;
  name: string;
  country: string;
  month?: number;
  year?: number;
  transport?: StopTransport;
}

export interface LegacyStopsTrip {
  title: string;
  theme: ThemeMode;
  speedScale: number;
  stops: LegacyStopsTripStop[];
}

type StopTime = Pick<LegacyStopsTripStop, "month" | "year">;

function parseStopTime(raw: string | undefined): StopTime {
  if (!raw) return {};

  const yearMonth = /^(\d{4})-(\d{1,2})$/.exec(raw);
  if (yearMonth) {
    const year = Number(yearMonth[1]);
    const month = Number(yearMonth[2]);
    const time: StopTime = {};
    if (year >= 1 && year <= 9999) time.year = year;
    if (month >= 1 && month <= 12) time.month = month;
    return time;
  }

  const yearOnly = /^(\d{4})$/.exec(raw);
  if (yearOnly) {
    const year = Number(yearOnly[1]);
    return year >= 1 && year <= 9999 ? { year } : {};
  }

  const monthOnly = /^(\d{1,2})$/.exec(raw);
  if (monthOnly) {
    const month = Number(monthOnly[1]);
    return month >= 1 && month <= 12 ? { month } : {};
  }

  return {};
}

function safeDecode(value: string): string | undefined {
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

function parseStopToken(token: string): LegacyStopsTripStop | null {
  if (token.length === 0) return null;

  const labelIndex = token.indexOf("~");
  const core = labelIndex >= 0 ? token.slice(0, labelIndex) : token;
  const labelPart = labelIndex >= 0 ? token.slice(labelIndex + 1) : undefined;

  const timeIndex = core.indexOf("@");
  const locationId = timeIndex >= 0 ? core.slice(0, timeIndex) : core;
  const timePart = timeIndex >= 0 ? core.slice(timeIndex + 1) : undefined;

  const location = getLocationById(locationId);
  if (!location) return null;

  let name = location.name;
  let country = location.country;
  if (labelPart !== undefined) {
    const separator = labelPart.indexOf("|");
    const rawName = separator >= 0 ? labelPart.slice(0, separator) : labelPart;
    const rawCountry = separator >= 0 ? labelPart.slice(separator + 1) : undefined;
    const decodedName = safeDecode(rawName);
    if (decodedName) name = decodedName;
    if (rawCountry !== undefined) {
      const decodedCountry = safeDecode(rawCountry);
      if (decodedCountry) country = decodedCountry;
    }
  }

  return {
    location,
    name,
    country,
    ...parseStopTime(timePart),
  };
}

// Read-only support for the retired `?stops=...` links.
export function parseLegacyStopsUrl(search: string): LegacyStopsTrip | null {
  const params = new URLSearchParams(search);
  if (!params.has(STOPS_PARAM)) return null;

  const rawStops = params.get(STOPS_PARAM) ?? "";
  const rawTokens = rawStops.length === 0 ? [] : rawStops.split(",");
  const rawModes = (params.get(MODES_PARAM) ?? "").split(",").map((mode) => mode.trim());

  const stops: LegacyStopsTripStop[] = [];
  rawTokens.forEach((token, index) => {
    const stop = parseStopToken(token);
    if (!stop) return;
    const mode = rawModes[index];
    if (mode && isStopTransport(mode) && mode !== "plane") stop.transport = mode;
    stops.push(stop);
  });

  const title = params.get(TITLE_PARAM) ?? DEFAULT_TRIP_TITLE;
  const theme: ThemeMode = params.get(THEME_PARAM) === "night" ? "night" : "daylight";

  const rawSpeed = params.get(SPEED_PARAM);
  const parsedSpeed = rawSpeed === null ? 1 : Number(rawSpeed);
  const speedScale = Number.isFinite(parsedSpeed)
    ? Math.round(clampSpeedScale(parsedSpeed) * 10) / 10
    : 1;

  return { title, stops, theme, speedScale };
}
