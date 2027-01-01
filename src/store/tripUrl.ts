import { getLocationById, locationIdForStop } from "@/data/locations";
import {
  clampSpeedScale,
  createStopId,
  DEFAULT_TRIP_TITLE,
  type ThemeMode,
  type TripStop,
} from "@/types";

const STOPS_PARAM = "stops";
const TITLE_PARAM = "title";
const THEME_PARAM = "theme";
const SPEED_PARAM = "speed";

const TRIP_URL_PARAMS = [STOPS_PARAM, TITLE_PARAM, THEME_PARAM, SPEED_PARAM] as const;

export interface TripUrlState {
  title: string;
  stops: TripStop[];
  theme: ThemeMode;
  speedScale: number;
}

type StopTime = Pick<TripStop, "month" | "year">;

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

function formatStopTime(stop: TripStop): string {
  const month =
    typeof stop.month === "number" &&
    Number.isInteger(stop.month) &&
    stop.month >= 1 &&
    stop.month <= 12
      ? stop.month
      : undefined;
  const year =
    typeof stop.year === "number" &&
    Number.isInteger(stop.year) &&
    stop.year >= 1 &&
    stop.year <= 9999
      ? stop.year
      : undefined;

  if (year !== undefined) {
    return month !== undefined ? `@${year}-${month.toString().padStart(2, "0")}` : `@${year}`;
  }
  return month !== undefined ? `@${month.toString().padStart(2, "0")}` : "";
}

function safeDecode(value: string): string | undefined {
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

// Escape only our stop-token delimiters so URLSearchParams can encode the rest once.
function encodeLabelPart(value: string): string {
  return value.replace(/[%,|@~]/g, (char) => {
    const code = char.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0");
    return `%${code}`;
  });
}

function serializeStop(stop: TripStop): string | null {
  const locationId = locationIdForStop(stop);
  if (!locationId) return null;

  const location = getLocationById(locationId);
  let token = locationId + formatStopTime(stop);
  if (location && (stop.name !== location.name || stop.country !== location.country)) {
    token += `~${encodeLabelPart(stop.name)}|${encodeLabelPart(stop.country)}`;
  }
  return token;
}

function parseStopToken(token: string): TripStop | null {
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
    id: createStopId(),
    locationId: location.id,
    name,
    country,
    countryCode: location.countryCode,
    isoNumeric: location.isoNumeric,
    flag: location.flag,
    lat: location.lat,
    lng: location.lng,
    isCity: location.isCity,
    ...parseStopTime(timePart),
  };
}

export function parseTripUrl(search: string): TripUrlState | null {
  const params = new URLSearchParams(search);
  if (!params.has(STOPS_PARAM)) return null;

  const rawStops = params.get(STOPS_PARAM) ?? "";
  const stops =
    rawStops.length === 0
      ? []
      : rawStops
          .split(",")
          .map(parseStopToken)
          .filter((stop): stop is TripStop => stop !== null);

  const title = params.get(TITLE_PARAM) ?? DEFAULT_TRIP_TITLE;
  const theme: ThemeMode = params.get(THEME_PARAM) === "night" ? "night" : "daylight";

  const rawSpeed = params.get(SPEED_PARAM);
  const parsedSpeed = rawSpeed === null ? 1 : Number(rawSpeed);
  const speedScale = Number.isFinite(parsedSpeed)
    ? Math.round(clampSpeedScale(parsedSpeed) * 10) / 10
    : 1;

  return { title, stops, theme, speedScale };
}

function prettifyQuery(query: string): string {
  return query
    .replace(/%2C/gi, ",")
    .replace(/%3A/gi, ":")
    .replace(/%40/gi, "@")
    .replace(/%7C/gi, "|")
    .replace(/%7E/gi, "~");
}

export function buildTripSearch(state: TripUrlState, baseSearch = ""): string {
  const params = new URLSearchParams(baseSearch);
  for (const key of TRIP_URL_PARAMS) params.delete(key);

  const stops = state.stops
    .map(serializeStop)
    .filter((token): token is string => token !== null)
    .join(",");
  params.set(STOPS_PARAM, stops);

  if (state.title !== DEFAULT_TRIP_TITLE) params.set(TITLE_PARAM, state.title);
  if (state.theme !== "daylight") params.set(THEME_PARAM, state.theme);
  if (Number.isFinite(state.speedScale) && state.speedScale !== 1) {
    params.set(SPEED_PARAM, String(state.speedScale));
  }

  const query = params.toString();
  return query ? `?${prettifyQuery(query)}` : "";
}
